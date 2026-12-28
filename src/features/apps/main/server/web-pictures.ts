import dns from 'node:dns'
import { isIP, type LookupFunction } from 'node:net'
// undici's own fetch, never the global one: Node's bundled undici (7 in Electron 45's Node 24) refuses an undici 8 Agent.
import { Agent, buildConnector, fetch, type Response } from 'undici'
import type { WebPictureResult } from '../../shared/frame'
import { isLocalAddress, isPrivateAddress } from './guards'

/*
 * SDK 1.6 (`RichTextPictures.web`): the pictures of the web a paste brought into a page's RichTextEditor, fetched once by
 * main on the user's paste (op `webPictures`, `docs/architecture/mail-signatures-plan.md`). Nothing of the app goes with
 * them (no key, cookie or Referer), and nothing of this computer or its network is reached: the address given as an IP,
 * a name resolving there (checked in the lookup the socket connects with, so no second answer), any redirect.
 */

/** The four types a picture may be, by what its `content-type` says. */
export const WEB_PICTURE_TYPES = ['image/png', 'image/jpeg', 'image/gif', 'image/webp'] as const

export const WEB_PICTURE_MAX_BYTES = 10 * 1024 * 1024
const TIMEOUT_MS = 15_000
const AT_ONCE = 4
const MAX_HOPS = 5

/** The words the user reads (the plan's list). */
export const NOT_NEAR = 'Pictures on this computer or its network are not fetched.'
export const NOT_A_PICTURE = 'Not a PNG, JPEG, GIF or WebP picture.'
export const TOO_LARGE = 'This picture is larger than 10 MB.'
export const NOT_ON_THE_WEB = 'Only pictures on the web (http or https) are fetched.'
export const NOT_AN_ADDRESS = 'This picture’s address cannot be fetched.'
const noAnswer = (host: string) => `${host} did not answer.`
const answered = (host: string, status: number) => `${host} answered ${status}.`
const redirected = (host: string) => `${host} sent the picture somewhere it cannot be fetched from.`

/** What a test (or a stricter caller) may change; the defaults are the plan's. */
export interface WebPictureOptions {
  /** The resolver the socket connects with (`dns.lookup`). */
  lookup?: (hostname: string, options: dns.LookupAllOptions, callback: (err: NodeJS.ErrnoException | null, addresses: dns.LookupAddress[]) => void) => void
  /** An address not to connect to: this computer's or its network's (`isLocalAddress`, `isPrivateAddress`). */
  refuse?: (address: string) => boolean
  timeoutMs?: number
  maxBytes?: number
}

/** A refusal said in the user's words, never retried. */
class Refused extends Error {}

const nearOrHere = (address: string) => isLocalAddress(address) || isPrivateAddress(address)

/** Why `url` (or a redirect's) is not fetched, before any connection; undefined when it may be. */
export function addressRefusal(url: URL): string | undefined {
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return NOT_ON_THE_WEB
  if (url.username || url.password || /\{\{|%7b%7b/i.test(url.href)) return NOT_AN_ADDRESS
  if (isIP(url.hostname.replace(/^\[|\]$/g, ''))) return NOT_NEAR
  return undefined
}

/** Whether a redirect from `from` to `to` is followed: never from https down to http, and only to an address allowed. */
export function redirectRefusal(from: URL, to: URL): string | undefined {
  if (from.protocol === 'https:' && to.protocol !== 'https:') return redirected(from.hostname)
  return addressRefusal(to)
}

/** The picture's type by its first bytes; undefined for none of the four. */
export function sniffedType(bytes: Uint8Array): (typeof WEB_PICTURE_TYPES)[number] | undefined {
  const starts = (sig: number[], at = 0) => sig.every((b, i) => bytes[at + i] === b)
  const ascii = (text: string, at = 0) => starts([...text].map((c) => c.charCodeAt(0)), at)
  if (starts([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return 'image/png'
  if (starts([0xff, 0xd8, 0xff])) return 'image/jpeg'
  if (ascii('GIF87a') || ascii('GIF89a')) return 'image/gif'
  if (ascii('RIFF') && ascii('WEBP', 8)) return 'image/webp'
  return undefined
}

/** "harbourline-logo.png" of its address, else its host. */
export function pictureName(url: URL): string {
  const last = url.pathname.split('/').filter(Boolean).at(-1) ?? ''
  let name = last
  try {
    name = decodeURIComponent(last)
  } catch {
    // A `%` that is only a character.
  }
  // No character a file name cannot hold, nor a control character.
  const kept = [...name].filter((c) => c.charCodeAt(0) >= 0x20 && !'\\/:*?"<>|'.includes(c)).join('')
  return kept.trim() || url.hostname
}

/** The dispatcher whose every connection is checked at its lookup: no IP literal, no refused address. */
function pictureAgent(options: WebPictureOptions): Agent {
  const refuse = options.refuse ?? nearOrHere
  const resolve = options.lookup ?? ((hostname, opts, callback) => dns.lookup(hostname, opts, callback))
  const lookup: LookupFunction = (hostname, opts, callback) =>
    resolve(hostname, { ...opts, all: true }, (err, addresses) => {
      if (err) return callback(err, '', 4)
      if (!addresses.length || addresses.some((a) => refuse(a.address))) return callback(new Refused(NOT_NEAR), '', 4)
      // Every answer was checked: net connects to one of them, never asking again.
      if ((opts as { all?: boolean }).all) return (callback as unknown as (e: null, a: dns.LookupAddress[]) => void)(null, addresses)
      callback(null, addresses[0].address, addresses[0].family)
    })
  const connector = buildConnector({ lookup })
  return new Agent({
    connect(opts, callback) {
      // Checked before here too: a literal never connects, however it came.
      if (isIP(opts.hostname.replace(/^\[|\]$/g, ''))) return callback(new Refused(NOT_NEAR), null)
      connector(opts, callback)
    }
  })
}

/** The cause a refusal travels in (undici's `fetch failed`). */
function refusalOf(err: unknown): Refused | undefined {
  for (let e = err; e instanceof Error; e = e.cause) if (e instanceof Refused) return e
  return undefined
}

async function fetchOne(raw: string, agent: Agent, options: WebPictureOptions): Promise<WebPictureResult> {
  let url: URL
  try {
    url = new URL(raw)
  } catch {
    return { url: raw, ok: false, error: NOT_AN_ADDRESS }
  }
  const first = addressRefusal(url)
  if (first) return { url: raw, ok: false, error: first }
  const host = url.hostname
  const maxBytes = options.maxBytes ?? WEB_PICTURE_MAX_BYTES
  const signal = AbortSignal.timeout(options.timeoutMs ?? TIMEOUT_MS)
  try {
    let res: Response
    for (let hops = 0; ; hops++) {
      res = await fetch(url, {
        // No key, cookie or Referer: the request says what it wants and nothing of who asks.
        headers: { Accept: WEB_PICTURE_TYPES.join(', '), 'User-Agent': 'Mozilla/5.0 (Renshi)' },
        redirect: 'manual',
        referrerPolicy: 'no-referrer',
        credentials: 'omit',
        signal,
        dispatcher: agent
      })
      const location = res.headers.get('location')
      if (res.status < 300 || res.status >= 400 || !location) break
      void res.body?.cancel()
      let next: URL
      try {
        next = new URL(location, url)
      } catch {
        throw new Refused(redirected(url.hostname))
      }
      const refusal = hops === MAX_HOPS ? redirected(url.hostname) : redirectRefusal(url, next)
      if (refusal) throw new Refused(refusal)
      url = next
    }
    if (!res.ok) {
      void res.body?.cancel()
      return { url: raw, ok: false, error: answered(host, res.status) }
    }
    const type = res.headers.get('content-type')?.split(';')[0].trim().toLowerCase() ?? ''
    if (!(WEB_PICTURE_TYPES as readonly string[]).includes(type)) {
      void res.body?.cancel()
      return { url: raw, ok: false, error: NOT_A_PICTURE }
    }
    if (Number(res.headers.get('content-length') ?? 0) > maxBytes) {
      void res.body?.cancel()
      return { url: raw, ok: false, error: TOO_LARGE }
    }
    const parts: Uint8Array[] = []
    let size = 0
    for await (const part of (res.body ?? []) as AsyncIterable<Uint8Array>) {
      size += part.length
      if (size > maxBytes) {
        void res.body?.cancel().catch(() => undefined)
        return { url: raw, ok: false, error: TOO_LARGE }
      }
      parts.push(part)
    }
    const bytes = Buffer.concat(parts)
    if (sniffedType(bytes) !== type) return { url: raw, ok: false, error: NOT_A_PICTURE }
    return { url: raw, ok: true, name: pictureName(url), type, data: bytes.toString('base64') }
  } catch (err) {
    const refused = refusalOf(err)
    return { url: raw, ok: false, error: refused ? refused.message : noAnswer(host) }
  }
}

/**
 * Each address fetched once with the limits above (15 s, 10 MB streamed, 4 at a time, ≤5 redirects), its answer in
 * the order asked: the picture's bytes in base64, or why not in the user's words.
 */
export async function fetchWebPictures(urls: readonly string[], options: WebPictureOptions = {}): Promise<WebPictureResult[]> {
  const agent = pictureAgent(options)
  const results: WebPictureResult[] = new Array(urls.length)
  const left = urls.entries()
  const next = async () => {
    for (const [i, url] of left) results[i] = await fetchOne(String(url), agent, options)
  }
  try {
    await Promise.all(Array.from({ length: AT_ONCE }, next))
  } finally {
    void agent.close().catch(() => undefined)
  }
  return results
}
