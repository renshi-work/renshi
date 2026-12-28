import dns from 'node:dns'
import { isIP, type LookupFunction } from 'node:net'
// undici's own fetch, never the global one: Node's bundled undici (7 in Electron 45's Node 24) refuses an undici 8 Agent.
import { Agent, buildConnector, fetch, type RequestInit, type Response } from 'undici'
import { type AppFetchRequest, type AppFetchResponse, hostAllowed, keyHostsText, programPattern } from '../../shared'
import { isLocalAddress, isPrivateAddress } from './guards'

/**
 * An app's requests, made from main: its keys go in here as `{{NAME}}`, so its code and the agent only ever see
 * the response (and pages' CORS rules do not apply).
 */

/**
 * Whose keys a request's `{{NAME}}` placeholders take: an installation's own, or a preview's before its first Install.
 * A secret key goes only toward its hosts (`hosts`, patterns as `keyHostPatterns` gives them); a plain one (a site, an
 * email) is filled first and decides the address with the app's own text.
 */
export interface FetchScope {
  key?: (name: string) => string | undefined
  /** False only for a plain key; a name it does not know is a secret. */
  secret?: (name: string) => boolean
  /** Where a secret key may go; none when it does not say. */
  hosts?: (name: string) => string[]
  /** A plain key that may stay empty (`AppKeyDef.optional`): with no value it fills as ''. */
  optional?: (name: string) => boolean
  /** A key filled in a request's body too (`AppKeyDef.inBody`); any other `{{…}}` there stays as it is. */
  inBody?: (name: string) => boolean
  /** The only origins requests may reach, redirects included (`describeKeys`: the site typed). */
  origins?: string[]
  /**
   * A confined preview's server.ts or page: no address of this computer or its network (`isPrivateAddress`), given as such, by
   * a name resolving there or by a redirect. Hears where, so check_app can ask the user.
   */
  refuseLocal?: (where: string) => void
  /**
   * SDK 1.6: the keys of one of the holder's accounts (`mailConnection`'s `account`), each with its own frozen hosts;
   * none named = the first. Undefined for an account the holder does not have. A scope without it has only `1`.
   */
  account?: (id: string | undefined) => FetchScope | undefined
}

const PLACEHOLDER = /\{\{(?:basic:([A-Za-z_]\w*):)?([A-Za-z_]\w*)\}\}/g

/** A request needs a key the user has not entered yet: the app's not-connected state, not a failure (`appsHandlers`). */
export class NoKeyError extends Error {}

/**
 * `{{NAME}}` → the installation's key NAME; `{{basic:USER:PASSWORD}}` → the two as Basic sign-in wants them (base64 of
 * `user:password`). `only`: the keys filled here (a body's), any other placeholder left as it is.
 */
export function fillKeys(text: string, scope: FetchScope | undefined, only?: (name: string) => boolean, escape: (value: string) => string = (v) => v): string {
  if (!text.includes('{{')) return text
  const key = (name: string) => {
    const value = scope?.key?.(name)
    if (value !== undefined) return value
    if (scope?.optional?.(name) && scope.secret?.(name) === false) return ''
    // A key not entered yet: say so rather than send the placeholder.
    throw new NoKeyError(`No key ${name} yet: the user adds it with Add key (the app's header, or its page in Settings → Apps).`)
  }
  return text.replace(PLACEHOLDER, (all, user: string | undefined, name: string) => {
    if (only && !(user ? only(user) && only(name) : only(name))) return all
    return escape(user ? Buffer.from(`${key(user)}:${key(name)}`).toString('base64') : key(name))
  })
}

/** Headers left to the connection. */
const DROPPED = new Set(['cookie', 'host', 'origin', 'referer', 'content-length', 'connection'])
/** The only headers that follow a redirect to another origin (with no key in them). */
const CROSS_ORIGIN = new Set(['accept', 'content-type'])

interface Filled {
  url: URL
  headers: Record<string, string>
  /** The body, its `inBody` keys filled in. */
  body?: string
  /** Headers that had a placeholder: they never follow a redirect to another origin. */
  keyed: Set<string>
  /** Each secret value filled in (raw, and as Basic sign-in), with the placeholder that stands for it. */
  secrets: [value: string, placeholder: string][]
}

/**
 * The address, headers and body of an app's request, its keys filled in. The origin is decided with the plain keys in
 * and a neutral `x` for each secret, and must be one of each secret's hosts (one in the body too); filled in, it must
 * stay the same, so a secret never decides where it goes. A keyed header that fills empty (an optional key) is not sent.
 */
function filled(req: AppFetchRequest, scope: FetchScope | undefined): Filled {
  const isSecret = (name: string) => scope?.secret?.(name) ?? true
  const inBody = (name: string) => scope?.inBody?.(name) ?? false
  const bodyNames = (user: string | undefined, name: string) => (user ? [user, name] : [name])
  const site = (name: string) => scope?.key?.(name)
  const used = new Set<string>()
  const shape = (text: string) =>
    text.replace(PLACEHOLDER, (all, user: string | undefined, name: string) => {
      const secret = [user, name].filter((n): n is string => !!n && isSecret(n))
      for (const n of secret) used.add(n)
      return secret.length ? 'x' : fillKeys(all, scope)
    })
  // A key of the address not entered yet is said as such, not as an address that is not one (a site key is shaped as a
  // secret until it has a value).
  for (const [all] of req.url.matchAll(PLACEHOLDER)) fillKeys(all, scope)
  let shaped: URL
  try {
    shaped = new URL(shape(req.url))
  } catch {
    throw new Error(`Not a full address: ${req.url}`)
  }
  if (shaped.protocol !== 'https:' && shaped.protocol !== 'http:') throw new Error(`Only http(s) addresses: ${req.url}`)
  const own = Object.entries(req.headers ?? {}).filter(([name]) => !DROPPED.has(name.toLowerCase()))
  for (const [, value] of own) shape(value)
  for (const [, user, name] of req.body?.matchAll(PLACEHOLDER) ?? []) {
    const names = bodyNames(user, name)
    if (names.every(inBody)) for (const n of names.filter(isSecret)) used.add(n)
  }
  if (scope?.origins && !scope.origins.includes(shaped.origin)) throw new Error(`Only ${scope.origins.join(', ')} here, not ${shaped.origin}.`)
  for (const name of used) {
    const hosts = scope?.hosts?.(name) ?? []
    if (!hostAllowed(hosts, shaped, site)) throw new Error(`${name} only goes to ${keyHostsText(hosts, site)}, not ${shaped.origin}.`)
  }

  const secrets: Filled['secrets'] = []
  const fill = (text: string, only?: (name: string) => boolean, escape?: (value: string) => string) => {
    for (const [all, user, name] of text.matchAll(PLACEHOLDER)) {
      if (only && !bodyNames(user, name).every(only)) continue
      if (![user, name].some((n) => n && isSecret(n))) continue
      secrets.push([fillKeys(all, scope), all])
      for (const n of [user, name]) if (n && isSecret(n)) secrets.push([fillKeys(`{{${n}}}`, scope), `{{${n}}}`])
    }
    return fillKeys(text, scope, only, escape)
  }
  let url: URL
  try {
    url = new URL(fill(req.url))
  } catch {
    throw new Error(`Not a full address: ${req.url}`)
  }
  if (url.origin !== shaped.origin) throw new Error(`${req.url}: a key may not change where the request goes.`)
  const headers: Record<string, string> = {}
  const keyed = new Set<string>()
  for (const [name, value] of own) {
    const withKey = value.includes('{{')
    const out = fill(value)
    if (withKey && !out.trim()) continue
    if (withKey) keyed.add(name.toLowerCase())
    headers[name] = out
  }
  // A JSON body has its placeholders inside strings (`{{` is no JSON otherwise): a value with a quote stays one string.
  const type = Object.entries(req.headers ?? {}).find(([name]) => name.toLowerCase() === 'content-type')?.[1] ?? 'application/json'
  const json = /[/+]json\b/i.test(type) ? (value: string) => JSON.stringify(value).slice(1, -1) : undefined
  const body = req.body === undefined ? undefined : fill(req.body, inBody, json)
  return { url, headers, body, keyed, secrets: secrets.filter(([value]) => value) }
}

/** An address and headers with the scope's keys in, under the same rules as an app's requests (the connector's). */
export function filledRequest(url: string, headers: Record<string, string> | undefined, scope: FetchScope | undefined): { url: URL; headers: Record<string, string> } {
  const out = filled({ url, headers }, scope)
  return { url: out.url, headers: out.headers }
}

/**
 * The variables of an npm package's server (`AppPackageServerDef.env`) with the scope's keys in. A secret goes only to a
 * program it was entered for (`programPattern` among its hosts). `secrets`: what was filled in, for `redact`.
 */
export function filledEnv(env: Record<string, string> | undefined, npmPackage: string, scope: FetchScope): { env: Record<string, string>; secrets: Filled['secrets'] } {
  const secrets: Filled['secrets'] = []
  const filledIn = Object.entries(env ?? {}).map(([variable, text]) => {
    for (const [all, ...names] of text.matchAll(PLACEHOLDER)) {
      const value = fillKeys(all, scope)
      const secret = names.filter((name): name is string => !!name && (scope.secret?.(name) ?? true))
      for (const name of secret) {
        if (!scope.hosts?.(name).includes(programPattern(npmPackage))) throw new Error(`${name} was not entered for ${npmPackage}: give it again with Change key.`)
        secrets.push([fillKeys(`{{${name}}}`, scope), `{{${name}}}`])
      }
      if (secret.length) secrets.push([value, all])
    }
    return [variable, fillKeys(text, scope)]
  })
  return { env: Object.fromEntries(filledIn), secrets: secrets.filter(([value]) => value) }
}

/** Puts `{{NAME}}` back where a response echoes a key filled into the request: the longest first. */
export function redact(text: string, secrets: Filled['secrets']): string {
  let out = text
  for (const [value, placeholder] of [...secrets].sort((a, b) => b[0].length - a[0].length)) out = out.split(value).join(placeholder)
  return out
}

let ownPorts: () => number[] = () => []
/** Renshi's own loopback ports (its MCP tool server, the agent's browser bridge): no app request reaches them. */
export const setOwnPorts = (ports: () => number[]) => (ownPorts = ports)
/** The ports now; a server host's guard reads them too. */
export const renshiPorts = (): number[] => ownPorts()

class OwnPortRefused extends Error {
  constructor(port: number) {
    super(`Renshi does not let an app reach Renshi's own port ${port}.`)
  }
}

class LocalRefused extends Error {
  readonly code = 'ERR_ACCESS_DENIED'
  constructor(readonly where: string) {
    super(`Renshi does not let this app connect to this computer or its local network (${where}) until the user allows it.`)
  }
}

/**
 * A lookup that refuses an answer `refuse` names: net then connects to an address it gave, never resolved again.
 * `notHere`: any on this computer (one of Renshi's ports); `notNear`: any of this computer's or its network's (a preview's).
 */
const refusing =
  (refuse: (address: string) => Error | undefined): LookupFunction =>
  (hostname, options, callback) =>
    dns.lookup(hostname, options, (err, address, family) => {
      const all = Array.isArray(address) ? address.map((found) => found.address) : [address]
      const refused = err ? undefined : all.map(refuse).find(Boolean)
      if (refused) return callback(refused, address, family)
      callback(err, address, family)
    })
const notHere = refusing((address) => (isLocalAddress(address) ? new OwnPortRefused(0) : undefined))
const notNear = refusing((address) => (isPrivateAddress(address) ? new LocalRefused('') : undefined))
/** One of Renshi's ports from a preview: here is Renshi's (not the user's to allow), elsewhere near the preview's own refusal. */
const notHereNorNear = refusing((address) => (isLocalAddress(address) ? new OwnPortRefused(0) : isPrivateAddress(address) ? new LocalRefused('') : undefined))

const plain = buildConnector({})
const checked = buildConnector({ lookup: notHere })
const checkedNear = buildConnector({ lookup: notNear })
const checkedBoth = buildConnector({ lookup: notHereNorNear })

/**
 * Every connection an app's request opens: on one of Renshi's own ports, an address on this computer is refused, given
 * as such or by a name resolving here, checked in the lookup the socket connects with (no second answer: DNS
 * rebinding). Redirects connect here too.
 */
const appRequests = new Agent({
  connect(options, callback) {
    const port = Number(options.port || (options.protocol === 'https:' ? 443 : 80))
    if (!ownPorts().includes(port)) return plain(options, callback)
    const host = options.hostname.replace(/^\[|\]$/g, '')
    if (isIP(host)) return isLocalAddress(host) ? callback(new OwnPortRefused(port), null) : plain(options, callback)
    checked(options, (err, socket) => (err ? callback(err instanceof OwnPortRefused ? new OwnPortRefused(port) : err, null) : callback(null, socket!)))
  }
})

/** A confined preview's requests (`FetchScope.refuseLocal`): as `appRequests`, and nothing of this computer or its network. */
const previewRequests = new Agent({
  connect(options, callback) {
    const port = Number(options.port || (options.protocol === 'https:' ? 443 : 80))
    const own = ownPorts().includes(port)
    const host = options.hostname.replace(/^\[|\]$/g, '')
    const where = `${isIP(host) === 6 ? `[${host}]` : host}:${port}`
    if (isIP(host)) {
      if (own && isLocalAddress(host)) return callback(new OwnPortRefused(port), null)
      return isPrivateAddress(host) ? callback(new LocalRefused(where), null) : plain(options, callback)
    }
    ;(own ? checkedBoth : checkedNear)(options, (err, socket) =>
      err ? callback(err instanceof OwnPortRefused ? new OwnPortRefused(port) : err instanceof LocalRefused ? new LocalRefused(where) : err, null) : callback(null, socket!)
    )
  }
})

/** undici's `fetch failed` says why in its cause: a refusal is said as such (a preview's told to `refuseLocal`). */
async function fetchApp(url: URL, init: RequestInit, scope?: FetchScope): Promise<Response> {
  try {
    return await fetch(url, { ...init, dispatcher: scope?.refuseLocal ? previewRequests : appRequests })
  } catch (err) {
    const cause = (err as { cause?: unknown }).cause
    if (cause instanceof LocalRefused) scope?.refuseLocal?.(cause.where)
    throw cause instanceof OwnPortRefused || cause instanceof LocalRefused ? cause : err
  }
}

const MAX_HOPS = 5

/**
 * Sends a filled request, following at most 5 redirects by hand as a browser would: 303 (and 301/302 after a POST)
 * becomes a GET without a body, 307/308 keep both, but a body never goes to another origin (it may carry a key). Never
 * from https down to http; toward another origin only `Accept` and `Content-Type` go along, so no key does.
 */
async function send(
  req: AppFetchRequest,
  start: Filled,
  init: { method: string; headers: Record<string, string>; signal: AbortSignal },
  scope?: FetchScope
): Promise<Response> {
  const origins = scope?.origins
  let { url, body } = start
  let { method, headers } = init
  for (let hops = 0; ; hops++) {
    const res = await fetchApp(url, { method, headers, body, redirect: 'manual', signal: init.signal }, scope)
    const location = res.headers.get('location')
    if (res.status < 300 || res.status >= 400 || !location) return res
    void res.body?.cancel()
    const next = new URL(location, url)
    if (hops === MAX_HOPS || (next.protocol !== 'https:' && next.protocol !== 'http:') || (url.protocol === 'https:' && next.protocol !== 'https:')) {
      throw new Error(`${req.url} redirects where it should not.`)
    }
    if (res.status === 303 || ((res.status === 301 || res.status === 302) && method === 'POST')) {
      if (method !== 'HEAD') method = 'GET'
      body = undefined
      headers = Object.fromEntries(Object.entries(headers).filter(([name]) => name.toLowerCase() !== 'content-type'))
    }
    if (next.origin !== url.origin && (body !== undefined || (origins && !origins.includes(next.origin)))) throw new Error(`${req.url} redirects where it should not.`)
    // Services keep their files on another host: the keys stay with the one they were meant for.
    if (next.origin !== url.origin) headers = Object.fromEntries(Object.entries(headers).filter(([name]) => CROSS_ORIGIN.has(name.toLowerCase()) && !start.keyed.has(name.toLowerCase())))
    url = next
  }
}

export async function appFetch(req: AppFetchRequest, scope?: FetchScope): Promise<AppFetchResponse> {
  const request = filled(req, scope)
  const headers: Record<string, string> = { Accept: 'application/json', ...request.headers }
  if (req.body !== undefined && !Object.keys(headers).some((h) => h.toLowerCase() === 'content-type')) headers['Content-Type'] = 'application/json'
  const res = await send(req, request, { method: req.method ?? 'GET', headers, signal: AbortSignal.timeout(60_000) }, scope)
  const body = redact(await res.text(), request.secrets)
  const out: Record<string, string> = {}
  res.headers.forEach((value, name) => {
    if (name !== 'set-cookie') out[name] = redact(value, request.secrets)
  })
  return { status: res.status, statusText: res.statusText, headers: out, body }
}

const IMAGE_MAX = 20 * 1024 * 1024

/** A picture behind the app's keys, as a `data:` URL (an `<img>` cannot send them, and `appFetch` reads text). */
export async function appFetchDataUrl(req: AppFetchRequest, scope?: FetchScope): Promise<string> {
  const request = filled(req, scope)
  const res = await send(req, { ...request, body: undefined }, { method: 'GET', headers: request.headers, signal: AbortSignal.timeout(60_000) }, scope)
  if (!res.ok) throw new Error(`${res.status} ${res.statusText}`.trim())
  const type = res.headers.get('content-type')?.split(';')[0].trim().toLowerCase() ?? ''
  if (!type.startsWith('image/')) throw new Error(`Not a picture: ${type || 'unknown type'}.`)
  const parts: Uint8Array[] = []
  let size = 0
  for await (const part of res.body ?? []) {
    size += part.length
    if (size > IMAGE_MAX) throw new Error('The picture is too large (over 20 MB).')
    parts.push(part)
  }
  return `data:${type};base64,${Buffer.concat(parts).toString('base64')}`
}
