import type { RichTextWebPicture } from '@renshi/app-sdk'
import type { WebPictureResult } from '../../shared/frame'
import { pictureRefusal } from './rich-text-pictures'

/*
 * RichTextEditor's `pictures.web` (SDK 1.6, `docs/architecture/mail-signatures-plan.md`): the pictures of the web a paste
 * brings, fetched once by main on that paste (op `webPictures`, the user's act, sent in the paste's own task beside
 * `picturePress`), checked as a pasted file, then kept through `pictures.add` and written with the address it gives.
 * Meanwhile each shows "Adding…" in its place; one not added stays at its web address, an empty frame.
 */

/** What the editor's web pictures need of the page and the app. */
export interface WebPicturesHost {
  /** Main's fetch (`webPictures`), asked now. */
  fetch: (urls: string[]) => Promise<WebPictureResult[]>
  /** The user's act for the calls keeping them (`picturePress`), asked now: a grant in a chat, else null. */
  press: (count: number) => Promise<string | null>
  /** Keeps one through the app's `pictures.add` (with the grant): the address the text writes. Rejects in words. */
  add: (picture: { name: string; type: string; data: string }, grant: string | null) => Promise<string>
  accept: readonly string[]
  maxBytes: number
  /** Every picture written `from` is now written `to`. */
  swap: (from: string, to: string) => void
  /** Those being added or not added changed: the pictures are drawn again. */
  changed: () => void
  /** The app's `onWebPictures`: those of a fetch not added, `[]` when all were. */
  settled: (failed: RichTextWebPicture[]) => void
}

/**
 * What an editor does with the web pictures a paste brings: an email's text with `pictures.web` fetches them, one
 * without leaves them out (`withoutWebPictures`, as before SDK 1.6), any other text keeps their addresses.
 */
export function webPicturesOnPaste(mode: 'notes' | 'mail' | 'signature', format: 'html' | 'markdown' | undefined, pictures: { web?: boolean } | undefined): 'fetch' | 'leave-out' | null {
  if (!pictures || (mode !== 'mail' && mode !== 'signature')) return null
  return pictures.web && format !== 'markdown' ? 'fetch' : 'leave-out'
}

/** A picture's name from its address ("harbourline-logo.png"), else its host. */
export function webPictureName(url: string): string {
  try {
    const parsed = new URL(url)
    const last = parsed.pathname.split('/').filter(Boolean).at(-1) ?? ''
    let name = last
    try {
      name = decodeURIComponent(last)
    } catch {
      // A `%` that is only a character.
    }
    return name || parsed.hostname
  } catch {
    return url
  }
}

/** The bytes a base64 text holds. */
export const base64Bytes = (data: string) => Math.floor((data.length * 3) / 4) - (data.endsWith('==') ? 2 : data.endsWith('=') ? 1 : 0)

/** What the user reads when the fetch itself failed (the parent refused it, the page went). */
export const WEB_PICTURES_NOT_FETCHED = 'This picture could not be fetched.'

const IMG = /<img\b(?:"[^"]*"|'[^']*'|[^'">])*>/gi
const SRC = /\ssrc\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/i

/** The addresses of the web a paste's HTML writes its pictures with, each once. A piece of this editor's own: none. */
export function pastedWebPictures(html: string): string[] {
  if (/\sdata-pm-slice\s*=/i.test(html)) return []
  const found = new Set<string>()
  for (const [tag] of html.matchAll(IMG)) {
    const [, double, single, bare] = SRC.exec(tag) ?? []
    const src = (double ?? single ?? bare ?? '').trim().replace(/&amp;/g, '&')
    if (/^https?:\/\//i.test(src)) found.add(src)
  }
  return [...found]
}

/** One editor's web pictures: those being added, those not added, and the fetches that settle them. */
export class WebPictures {
  private readonly state = new Map<string, 'adding' | 'failed'>()
  private readonly listeners = new Set<() => void>()
  private running = 0

  constructor(private readonly host: WebPicturesHost) {}

  /** How the picture at `src` shows: being added, not added, or neither (the app's `imageSrc` says). */
  look(src: string): 'adding' | 'failed' | undefined {
    return this.state.get(src.trim())
  }

  /** Whether a fetch or an `add` is under way. */
  busy(): boolean {
    return this.running > 0
  }

  /** Called each time `busy` may have changed. */
  listen(listener: () => void): () => void {
    this.listeners.add(listener)
    return () => void this.listeners.delete(listener)
  }

  /** Forgets `src` (a file chosen in its place). */
  forget(src: string) {
    if (this.state.delete(src.trim())) this.host.changed()
  }

  /**
   * Fetches `urls` and keeps each through the app. Call it in the task of the user's act (a paste, Try again): the press
   * and the fetch are asked at once. Resolves with those not added, also given to `settled`.
   */
  async start(urls: readonly string[]): Promise<RichTextWebPicture[]> {
    const asked = [...new Set(urls.map((u) => u.trim()))].filter((u) => this.state.get(u) !== 'adding')
    if (!asked.length) {
      this.host.settled([])
      return []
    }
    for (const url of asked) this.state.set(url, 'adding')
    this.running++
    this.tell()
    this.host.changed()
    // Both in this task, while the user's act is fresh.
    const granted = this.host.press(asked.length)
    const fetched = this.host.fetch(asked)
    granted.catch(() => undefined)
    let results: WebPictureResult[]
    try {
      results = await fetched
    } catch {
      results = asked.map((url) => ({ url, ok: false, error: WEB_PICTURES_NOT_FETCHED }))
    }
    const grant = await granted.catch(() => null)
    const failed: RichTextWebPicture[] = []
    // One at a time: the app keeps them in order.
    for (const url of asked) {
      const result = results.find((r) => r.url === url) ?? { url, ok: false as const, error: WEB_PICTURES_NOT_FETCHED }
      const error = result.ok ? await this.keep(result, grant) : result.error
      if (error === null) continue
      this.state.set(url, 'failed')
      failed.push({ src: url, name: result.ok ? result.name || webPictureName(url) : webPictureName(url), error })
    }
    this.running--
    this.host.changed()
    this.tell()
    this.host.settled(failed)
    return failed
  }

  /** Checks one fetched as a pasted file, then has the app keep it: null once kept, else why not. */
  private async keep(result: Extract<WebPictureResult, { ok: true }>, grant: string | null): Promise<string | null> {
    const refusal = pictureRefusal({ type: result.type, size: base64Bytes(result.data) }, this.host.accept, this.host.maxBytes)
    if (refusal) return refusal
    try {
      const src = await this.host.add({ name: result.name || webPictureName(result.url), type: result.type, data: result.data }, grant)
      this.state.delete(result.url)
      this.host.swap(result.url, src)
      return null
    } catch (err) {
      return err instanceof Error && err.message ? err.message : WEB_PICTURES_NOT_FETCHED
    }
  }

  private tell() {
    for (const listener of [...this.listeners]) listener()
  }
}
