import type { MediaToAdd } from '../../../features/files/shared'
import { SERVED_MEDIA } from '../../../shared/core/media'
import { attributes } from './markdown-media'

/*
 * The pictures of a paste's markup (an email, a web page, Word), for an owner that keeps copies beside its document
 * (`NoteMedia.keepsPasted`): those whose bytes can be had are copied, the others are counted. Pure: media-paste.ts drives it.
 */

/** A picture the paste brings that the owner copies: the address the markup now writes it with, and what it is copied from. */
export interface PastedPicture {
  src: string
  media: MediaToAdd
  /** Downloaded from the web: one that fails stays a link, which offers it again. */
  web: boolean
}

export interface PastedPictures {
  html: string
  adding: PastedPicture[]
  /** Pictures that can never come (another page's `blob:`, an email's `cid:`): how many. */
  lost: number
}

const IMG = /<img\b(?:"[^"]*"|'[^']*'|[^'">])*>/gi
const SRC = /(\ssrc\s*=\s*)(?:"[^"]*"|'[^']*'|[^\s"'=<>`]+)/i
const SRCSET = /\ssrcset\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'=<>`]+)/i

/** Pages put a tiny one where a picture has yet to load: nothing the user misses. */
const isSpacer = (src: string) => /^data:.{0,250}$/is.test(src)

/** A size of 2 pixels or less: an email's tracking pixel, a spacer. */
const tiny = (size: string | undefined) => !!size && /^\s*\d+(?:\.\d+)?\s*(?:px)?\s*$/i.test(size) && parseFloat(size) <= 2
const styled = (style: string, property: string) => new RegExp(`(?:^|;)\\s*${property}\\s*:\\s*([^;]*)`, 'i').exec(style)?.[1]

/** A picture nobody sees: 1×1, or hidden. Mail adds them to know when it is read. */
export function isTrackingPixel(found: ReadonlyMap<string, string>): boolean {
  const style = found.get('style') ?? ''
  if (/(?:^|;)\s*(?:display\s*:\s*none|visibility\s*:\s*hidden)/i.test(style)) return true
  return [found.get('width'), found.get('height'), styled(style, 'width'), styled(style, 'height')].some(tiny)
}

const EXTENSIONS = Object.entries(SERVED_MEDIA.image)

/** The bytes of a `data:` address in base64; null for any other. */
function dataBytes(src: string): { data: Uint8Array; extension: string } | null {
  const match = /^data:(image\/[\w.+-]+)?(?:;[^,;]*)*;base64,([\s\S]*)$/i.exec(src)
  if (!match) return null
  let text: string
  try {
    text = atob(match[2].replace(/\s+/g, ''))
  } catch {
    return null
  }
  const data = new Uint8Array(text.length)
  for (let i = 0; i < text.length; i++) data[i] = text.charCodeAt(i)
  const type = match[1]?.toLowerCase()
  return { data, extension: EXTENSIONS.find(([, t]) => t === type)?.[0] ?? 'png' }
}

/**
 * The path of a `file:` address of a picture on this computer (Word's and Outlook's copies leave them in a temp folder);
 * null for another computer's (`file://server/…`, which Windows would reach over the network) or any other file.
 */
export function picturePath(src: string): string | null {
  if (!/^file:/i.test(src) || !URL.canParse(src)) return null
  const url = new URL(src)
  if (url.hostname && url.hostname.toLowerCase() !== 'localhost') return null
  let path: string
  try {
    path = decodeURIComponent(url.pathname)
  } catch {
    return null
  }
  if (/[\0]/.test(path)) return null
  const extension = /\.([a-z\d]+)$/i.exec(path)?.[1].toLowerCase()
  if (!extension || !Object.hasOwn(SERVED_MEDIA.image, extension)) return null
  // "/C:/Users/…" on Windows.
  return /^\/[a-z]:\//i.test(path) ? path.slice(1) : path
}

/** "logo.png" for a picture described "logo". */
const nameFor = (alt: string, extension: string) => {
  const stem = alt.trim().replace(/\.[a-z\d]+$/i, '')
  return stem ? `${stem}.${extension}` : undefined
}

/**
 * The markup with each picture to copy written `token()` (its bytes stay out of the text) or at its web address, the
 * hidden ones left out, those that can never show taken out and counted. A picture of this editor's own stays as it is.
 */
export function pastedPictures(html: string, token: () => string): PastedPictures {
  const adding: PastedPicture[] = []
  const web = new Set<string>()
  let lost = 0
  // What is taken out is marked first: a paragraph left with nothing else goes too.
  const GONE = '\uE000'
  const marked = html.replace(/\uE000/g, '').replace(IMG, (tag) => {
    const found = attributes(tag.slice(4))
    if (found.has('data-renshi-media')) return tag
    const src = (found.get('src') ?? '').trim()
    if (isTrackingPixel(found)) return GONE
    const writeAs = (to: string) => tag.replace(SRCSET, '').replace(SRC, (_, start: string) => `${start}"${to}"`)
    if (/^https?:\/\//i.test(src)) {
      if (!web.has(src)) adding.push({ src, media: { url: src }, web: true })
      web.add(src)
      return tag.replace(SRCSET, '')
    }
    if (/^data:/i.test(src)) {
      if (isSpacer(src)) return GONE
      const bytes = dataBytes(src)
      if (!bytes) return (lost++, GONE)
      const to = token()
      adding.push({ src: to, media: { name: nameFor(found.get('alt') ?? '', bytes.extension), data: bytes.data }, web: false })
      return writeAs(to)
    }
    if (/^file:/i.test(src)) {
      const path = picturePath(src)
      if (!path) return (lost++, GONE)
      const to = token()
      adding.push({ src: to, media: { path }, web: false })
      return writeAs(to)
    }
    if (/^(?:blob|cid):/i.test(src)) return (lost++, GONE)
    return tag
  })
  const out = marked.replace(/<(p|div)\b[^>]*>(?:\s|&nbsp;|<br\s*\/?>|\uE000)*\uE000(?:\s|&nbsp;|<br\s*\/?>|\uE000)*<\/\1\s*>/gi, '').replace(/\uE000/g, '')
  return { html: out, adding, lost }
}
