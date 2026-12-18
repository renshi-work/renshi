/**
 * Reading a clip from a page (plain Node, tested): the script that reads a selection, the shaping of what it returns,
 * and reading a picture by its address (`http(s)` from what the page itself loaded, never a new request; `data:`
 * decoded; `blob:` read in the page), with their limits.
 */

/** A selection's text is cut past this many characters (`Clip.text.cut`). */
export const MAX_CLIP_TEXT = 20_000
/** A selection keeps at most this many pictures, in the page's order. */
export const MAX_CLIP_PICTURES = 10
/** A picture larger than this is not read. */
export const MAX_PICTURE_BYTES = 10 * 1024 * 1024
/** A picture's address longer than this is not read (a `data:` address holds the picture: 10 MB in base64, and more). */
const MAX_URL_LENGTH = Math.ceil((MAX_PICTURE_BYTES * 4) / 3) + 1024

/**
 * Runs in an isolated world of the frame (a script of its own, never the page's): walks `getSelection()` and returns
 * `{ text, images, cut }` or null when nothing is selected. The text keeps paragraph breaks and list items ("- ", "1. ")
 * and headings ("## "); `images` are the absolute addresses (`currentSrc`) of the `img` elements in the selection, in
 * order, at most MAX_CLIP_PICTURES. Nothing in a form field (a password, a card number): the page menu offers no
 * clip there either. Text the page hides (`checkVisibility`: no box, `visibility: hidden`) is left out.
 */
export const SELECTION_SCRIPT = `(() => {
  const MAX_TEXT = ${MAX_CLIP_TEXT}, MAX_IMAGES = ${MAX_CLIP_PICTURES}
  const BLOCK = new Set(['ADDRESS','ARTICLE','ASIDE','BLOCKQUOTE','DD','DETAILS','DIV','DL','DT','FIELDSET','FIGCAPTION','FIGURE','FOOTER','FORM','H1','H2','H3','H4','H5','H6','HEADER','HR','LI','MAIN','NAV','OL','P','PRE','SECTION','SUMMARY','TABLE','TBODY','THEAD','TFOOT','TR','UL'])
  const PARAGRAPH = new Set(['BLOCKQUOTE','H1','H2','H3','H4','H5','H6','OL','P','PRE','TABLE','UL'])
  const SKIP = new Set(['SCRIPT','STYLE','NOSCRIPT','TEMPLATE','IFRAME','OBJECT','EMBED','CANVAS','SELECT','INPUT','TEXTAREA','BUTTON'])
  const field = document.activeElement
  if (field && (field.tagName === 'TEXTAREA' || field.tagName === 'INPUT' || field.tagName === 'SELECT')) return null
  const sel = getSelection()
  if (!sel || sel.isCollapsed || !sel.rangeCount) return null
  let out = '', cut = false
  const images = [], seen = new Set()
  const push = (s) => {
    if (cut || !s) return
    if (out.length + s.length > MAX_TEXT) { out += s.slice(0, MAX_TEXT - out.length); cut = true } else out += s
  }
  const lineBreak = (n) => {
    if (!out) return
    const have = out.endsWith('\\n\\n') ? 2 : out.endsWith('\\n') ? 1 : 0
    if (have < n) push('\\n'.repeat(n - have))
  }
  const words = (s) => {
    s = s.replace(/\\s+/g, ' ')
    if (!out || out.endsWith('\\n') || out.endsWith(' ')) s = s.replace(/^ /, '')
    push(s)
  }
  const hidden = (el) => {
    try {
      const display = getComputedStyle(el).display
      // display: contents has no box of its own: its parent says.
      if (display === 'contents') return el.parentElement ? hidden(el.parentElement) : false
      if (el.checkVisibility) return !el.checkVisibility({ visibilityProperty: true })
      return display === 'none'
    } catch { return false }
  }
  const listDepth = (el) => {
    let depth = 0
    for (let p = el.parentElement; p; p = p.parentElement) if (p.tagName === 'UL' || p.tagName === 'OL') depth++
    return Math.max(0, depth - 1)
  }
  const marker = (li) => {
    const list = li.parentElement
    if (!list || list.tagName !== 'OL') return '- '
    let n = Number(list.getAttribute('start')) || 1
    for (let s = li.previousElementSibling; s; s = s.previousElementSibling) if (s.tagName === 'LI') n++
    return n + '. '
  }
  const walk = (range, node, pre) => {
    if (cut || !range.intersectsNode(node)) return
    if (node.nodeType === 3) {
      let t = node.data
      const end = node === range.endContainer ? range.endOffset : t.length
      const start = node === range.startContainer ? range.startOffset : 0
      t = t.slice(start, end)
      if (pre) push(t)
      else words(t)
      return
    }
    if (node.nodeType !== 1 && node.nodeType !== 11) return
    const el = node, tag = node.nodeType === 1 ? el.tagName.toUpperCase() : ''
    if (SKIP.has(tag) || (tag && hidden(el))) return
    if (tag === 'IMG') {
      const src = el.currentSrc || el.src
      if (src && !seen.has(src) && images.length < MAX_IMAGES) { seen.add(src); images.push(src) }
      return
    }
    if (tag === 'BR') { push('\\n'); return }
    if (tag === 'TD' || tag === 'TH') { if (out && !out.endsWith('\\n')) push(' | ') }
    const block = BLOCK.has(tag), para = PARAGRAPH.has(tag) && !(el.closest && el.parentElement && el.parentElement.closest('li'))
    if (block) lineBreak(para ? 2 : 1)
    if (tag === 'LI') push('  '.repeat(listDepth(el)) + marker(el))
    else if (/^H[1-6]$/.test(tag)) push('#'.repeat(Number(tag[1])) + ' ')
    for (const child of node.childNodes) walk(range, child, pre || tag === 'PRE')
    if (block) lineBreak(para ? 2 : 1)
  }
  for (let i = 0; i < sel.rangeCount && !cut; i++) {
    const range = sel.getRangeAt(i)
    lineBreak(2)
    // A selection the page placed inside hidden text gives nothing (checkVisibility looks at the ancestors too).
    const top = range.commonAncestorContainer
    const topElement = top.nodeType === 1 ? top : top.parentElement
    if (!topElement || !hidden(topElement)) walk(range, top, false)
  }
  let text = out.split('\\n').map((l) => l.replace(/\\s+$/, '')).join('\\n').replace(/\\n{3,}/g, '\\n\\n').trim()
  // Chromium's own serialization (it skips hidden text) for what the walk could not read.
  if (!text && !images.length) text = String(sel.toString()).slice(0, MAX_TEXT)
  return { text, images, cut }
})()`

/** Reads a `blob:` address in the page, in an isolated world of its frame: a data URL, or null. */
export const blobScript = (url: string) => `(async () => {
  try {
    const response = await fetch(${JSON.stringify(url)})
    const blob = await response.blob()
    if (blob.size > ${MAX_PICTURE_BYTES} || !blob.type.startsWith('image/')) return null
    return await new Promise((resolve) => {
      const reader = new FileReader()
      reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : null)
      reader.onerror = () => resolve(null)
      reader.readAsDataURL(blob)
    })
  } catch {
    return null
  }
})()`

/** A selection as main keeps it. */
export interface SelectionRead {
  text: string
  cut: boolean
  /** Absolute picture addresses (http, https, data or blob), in order, at most MAX_CLIP_PICTURES. */
  images: string[]
}

/** A picture address a clip may read: http(s), an image's `data:`, or `blob:`. */
export function pictureAddress(url: unknown): url is string {
  if (typeof url !== 'string' || !url || url.length > MAX_URL_LENGTH) return false
  if (/^data:/i.test(url)) return /^data:image\//i.test(url)
  try {
    return ['http:', 'https:', 'blob:'].includes(new URL(url).protocol)
  } catch {
    return false
  }
}

/**
 * What the selection script returned, checked (it ran in the page's frame, so nothing about it is trusted): the text
 * without control characters, its blank lines collapsed, cut at MAX_CLIP_TEXT; the picture addresses a clip may read,
 * once each, at most MAX_CLIP_PICTURES. Null when it holds neither text nor pictures.
 */
export function shapeSelection(raw: unknown): SelectionRead | null {
  if (!raw || typeof raw !== 'object') return null
  const r = raw as { text?: unknown; images?: unknown; cut?: unknown }
  let text = typeof r.text === 'string' ? r.text : ''
  // eslint-disable-next-line no-control-regex -- control characters are what this removes
  text = text.replace(/\r\n?/g, '\n').replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, '').replace(/\n{3,}/g, '\n\n').trim()
  let cut = r.cut === true
  if (text.length > MAX_CLIP_TEXT) {
    text = text.slice(0, MAX_CLIP_TEXT).trimEnd()
    cut = true
  }
  const images = [...new Set(Array.isArray(r.images) ? r.images.filter(pictureAddress) : [])].slice(0, MAX_CLIP_PICTURES)
  if (!text && !images.length) return null
  return { text, cut: cut && !!text, images }
}

/** A picture's bytes and type (`image/png`…). */
export interface PictureBytes {
  bytes: Buffer
  type: string
}

/**
 * How a tab reads a picture's address, never making a request of its own (a page must not get Renshi to send its
 * cookies to an address it names): `loaded` takes an http(s) picture from what the page itself already loaded, `blob`
 * reads a `blob:` address in the page's frame.
 */
export interface PictureSource {
  /** The bytes the page loaded at that address, with the type it got them as; null when it loaded none there. */
  loaded(url: string): Promise<PictureBytes | null>
  /** A `blob:` address read in the page, as a data URL; null when it cannot be. */
  blob(url: string): Promise<string | null>
}

/** A frame of `Page.getResourceTree` (CDP), as far as finding a loaded picture needs it. */
export interface ResourceTree {
  frame: { id: string }
  childFrames?: ResourceTree[]
  resources: { url: string; type?: string; mimeType?: string; contentSize?: number; failed?: boolean; canceled?: boolean }[]
}

/**
 * The frame and type of a picture the page loaded at `url` (an image it received, not failed or cancelled, at most
 * MAX_PICTURE_BYTES when its size is known), for `Page.getResourceContent`; null when it loaded none there.
 */
export function loadedPicture(tree: ResourceTree, url: string): { frameId: string; mimeType: string } | null {
  for (const r of tree.resources ?? []) {
    if (r.url !== url || r.failed || r.canceled) continue
    if (r.contentSize !== undefined && r.contentSize > MAX_PICTURE_BYTES) return null
    return { frameId: tree.frame.id, mimeType: r.mimeType ?? '' }
  }
  for (const child of tree.childFrames ?? []) {
    const found = loadedPicture(child, url)
    if (found) return found
  }
  return null
}

/** `Page.getResourceContent`'s answer as bytes; null over MAX_PICTURE_BYTES. */
export function resourceBytes(content: { content: string; base64Encoded: boolean }): Buffer | null {
  const bytes = content.base64Encoded ? Buffer.from(content.content, 'base64') : Buffer.from(content.content, 'utf8')
  return bytes.length && bytes.length <= MAX_PICTURE_BYTES ? bytes : null
}

/** A picture's type from its first bytes, for the types kept as they are; undefined for any other. */
export function sniffPicture(bytes: Buffer): 'image/png' | 'image/jpeg' | 'image/gif' | 'image/webp' | undefined {
  if (bytes.length >= 8 && bytes.subarray(0, 8).toString('hex') === '89504e470d0a1a0a') return 'image/png'
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg'
  if (bytes.length >= 6 && /^GIF8[79]a$/.test(bytes.subarray(0, 6).toString('latin1'))) return 'image/gif'
  if (bytes.length >= 12 && bytes.subarray(0, 4).toString('latin1') === 'RIFF' && bytes.subarray(8, 12).toString('latin1') === 'WEBP') return 'image/webp'
  return undefined
}

/** A `data:image/…` address decoded; null when it is not one, or too large. */
export function decodeDataUrl(url: string): PictureBytes | null {
  const match = /^data:(image\/[a-z0-9.+-]+)?((?:;[^,;]*)*?)(;base64)?,(.*)$/is.exec(url)
  if (!match || !match[1]) return null
  let bytes: Buffer
  try {
    bytes = match[3] ? Buffer.from(match[4], 'base64') : Buffer.from(decodeURIComponent(match[4]), 'utf8')
  } catch {
    return null
  }
  if (!bytes.length || bytes.length > MAX_PICTURE_BYTES) return null
  return { bytes, type: match[1].toLowerCase() }
}

/**
 * Reads the picture at `url`: http(s) from what the page loaded (`source.loaded`, no new request), `data:` decoded,
 * `blob:` in the page (`source.blob`). Null when it cannot be read (the page never loaded it), is over
 * MAX_PICTURE_BYTES, or is not an image (by its first bytes, else the type the server or the address gives).
 */
export async function readPicture(url: string, source: PictureSource): Promise<PictureBytes | null> {
  if (!pictureAddress(url)) return null
  let read: PictureBytes | null
  try {
    if (/^data:/i.test(url)) read = decodeDataUrl(url)
    else if (/^blob:/i.test(url)) {
      const data = await source.blob(url)
      read = data && pictureAddress(data) && /^data:/i.test(data) ? decodeDataUrl(data) : null
    } else {
      const loaded = await source.loaded(url)
      read =
        loaded && loaded.bytes.length && loaded.bytes.length <= MAX_PICTURE_BYTES
          ? { bytes: loaded.bytes, type: loaded.type.split(';')[0].trim().toLowerCase() }
          : null
    }
  } catch {
    return null
  }
  if (!read) return null
  const sniffed = sniffPicture(read.bytes)
  if (sniffed) return { bytes: read.bytes, type: sniffed }
  // Another image type (SVG, AVIF, BMP, ICO…): the writer converts it to PNG, or drops it when it cannot.
  return read.type.startsWith('image/') ? read : null
}

/** The size in pixels of a PNG, JPEG, GIF or WebP from its header; undefined when it cannot tell. */
export function pictureSize(bytes: Buffer): { width: number; height: number } | undefined {
  const type = sniffPicture(bytes)
  try {
    if (type === 'image/png' && bytes.length >= 24) return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) }
    if (type === 'image/gif' && bytes.length >= 10) return { width: bytes.readUInt16LE(6), height: bytes.readUInt16LE(8) }
    if (type === 'image/webp' && bytes.length >= 30) {
      const chunk = bytes.subarray(12, 16).toString('latin1')
      if (chunk === 'VP8 ') return { width: bytes.readUInt16LE(26) & 0x3fff, height: bytes.readUInt16LE(28) & 0x3fff }
      if (chunk === 'VP8L') {
        const b = bytes.readUInt32LE(21)
        return { width: (b & 0x3fff) + 1, height: ((b >> 14) & 0x3fff) + 1 }
      }
      if (chunk === 'VP8X') return { width: bytes.readUIntLE(24, 3) + 1, height: bytes.readUIntLE(27, 3) + 1 }
    }
    if (type === 'image/jpeg') {
      let i = 2
      while (i + 9 < bytes.length) {
        if (bytes[i] !== 0xff) return undefined
        const marker = bytes[i + 1]
        const length = bytes.readUInt16BE(i + 2)
        // Start of frame (baseline, progressive…), never DHT (C4), JPG (C8) or DAC (CC).
        if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
          return { width: bytes.readUInt16BE(i + 7), height: bytes.readUInt16BE(i + 5) }
        }
        i += 2 + length
      }
    }
  } catch {
    return undefined
  }
  return undefined
}
