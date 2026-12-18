/**
 * Text out of mail, for snippets and for the agent. Pure, shared by server.ts and its tests; imports nothing of Node
 * beyond Buffer and TextDecoder.
 */

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', copy: '©', reg: '®', hellip: '…', mdash: '—', ndash: '–', rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“' }

export function decodeEntities(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, name: string) => {
    if (name[0] === '#') {
      const code = name[1] === 'x' || name[1] === 'X' ? parseInt(name.slice(2), 16) : parseInt(name.slice(1), 10)
      return Number.isFinite(code) && code > 0 && code < 0x110000 ? String.fromCodePoint(code) : whole
    }
    return ENTITIES[name.toLowerCase()] ?? whole
  })
}

/** HTML's text: blocks become lines, nothing of head, style or script; a picture `[image: its alt]` (`pictures`). */
export function htmlText(html: string, { pictures = true } = {}): string {
  const text = html
    .replace(/<(head|style|script|title)\b[\s\S]*?<\/\1\s*>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<img\b((?:[^<>"']|"[^"]*"|'[^']*')*)>/gi, (_whole, attrs: string) => (pictures ? escapeHtml(pictureText(attrs)) : ''))
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|tr|li|h[1-6]|blockquote|table)\s*>/gi, '\n')
    .replace(/<[^>]*>/g, '')
  return decodeEntities(text)
    .replace(/[ \t ]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

/** One line of the text's start, for a list row. Quoted lines and "On … wrote:" are left out. */
export function snippetOf(text: string, max = 200): string {
  const lines = text.split(/\r?\n/).filter((line) => !/^\s*>/.test(line))
  const joined = lines.join(' ').replace(/\s+/g, ' ').trim()
  const cut = joined.replace(/\s*On .{6,120}wrote:.*$/, '')
  return cut.length > max ? cut.slice(0, max) : cut
}

/** A text part's start, from its raw bytes (`BODY[part]<0.n>`): its transfer encoding undone, then its charset. */
export function decodePart(raw: Buffer, encoding = '', charset = 'utf-8'): string {
  let bytes = raw
  const enc = encoding.toLowerCase()
  if (enc === 'base64') {
    const clean = raw.toString('latin1').replace(/[^A-Za-z0-9+/=]/g, '')
    bytes = Buffer.from(clean.slice(0, clean.length - (clean.length % 4)), 'base64')
  } else if (enc === 'quoted-printable') {
    bytes = quotedPrintable(raw.toString('latin1'))
  }
  return decodeCharset(bytes, charset)
}

export function decodeCharset(bytes: Uint8Array, charset = 'utf-8'): string {
  try {
    return new TextDecoder(charset.toLowerCase(), { fatal: false }).decode(bytes)
  } catch {
    return new TextDecoder('utf-8').decode(bytes)
  }
}

function quotedPrintable(text: string): Buffer {
  const out: number[] = []
  const soft = text.replace(/=\r?\n/g, '')
  for (let i = 0; i < soft.length; i++) {
    const c = soft[i]
    if (c === '=' && /^[0-9A-Fa-f]{2}$/.test(soft.slice(i + 1, i + 3))) {
      out.push(parseInt(soft.slice(i + 1, i + 3), 16))
      i += 2
    } else out.push(soft.charCodeAt(i) & 0xff)
  }
  return Buffer.from(out)
}

/** A Message-ID without its brackets. */
export function bareId(id: string | undefined | null): string | undefined {
  const bare = id?.trim().replace(/^<|>$/g, '').trim()
  return bare || undefined
}

/** The ids of a References header (or In-Reply-To), bare, in order. */
export function idsIn(header: string | undefined | null): string[] {
  return [...(header ?? '').matchAll(/<([^<>\s]+)>/g)].map((m) => m[1])
}

/** "Re: " once before a subject. */
export function replySubject(subject: string): string {
  return /^\s*re\s*:/i.test(subject) ? subject : `Re: ${subject}`
}

export function forwardSubject(subject: string): string {
  return /^\s*fwd?\s*:/i.test(subject) ? subject : `Fwd: ${subject}`
}

/** HTML-escaped text, for a quote's header line. */
export function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!)
}

/** Plain text as HTML paragraphs. */
export function textHtml(text: string): string {
  return text
    .split(/\n{2,}/)
    .map((p) => `<p>${escapeHtml(p).replace(/\n/g, '<br>')}</p>`)
    .join('')
}

/** The tags an email's text keeps: those of the mail editor's schema (`noteBlocks(…, 'mail')`), and `img` (`mailTag`). */
const MAIL_TAGS: Record<string, string> = {
  p: 'p',
  div: 'p',
  br: 'br',
  strong: 'strong',
  b: 'strong',
  em: 'em',
  i: 'em',
  u: 'u',
  s: 's',
  del: 's',
  strike: 's',
  a: 'a',
  ul: 'ul',
  ol: 'ol',
  li: 'li',
  blockquote: 'blockquote',
  h1: 'h1',
  h2: 'h2',
  h3: 'h3',
  h4: 'h4',
  h5: 'h5',
  h6: 'h6',
  hr: 'hr',
  span: 'span',
  img: 'img'
}
/** Dropped with everything inside them. */
const MAIL_DROPPED = new Set(['script', 'style', 'template', 'textarea', 'title', 'noscript', 'iframe', 'object', 'embed', 'svg', 'math', 'head', 'select'])
/** A span keeps a colour or a size only (the editor's TextStyle), as values that carry nothing else. */
const MAIL_STYLE = /^\s*(color|font-size)\s*:\s*(#[0-9a-f]{3,8}|[a-z]+|rgba?\([\d.,\s%]+\)|\d+(?:\.\d+)?(?:px|pt|em|rem|%))\s*$/i

/** An attribute's value as written (quoted or not), `null` when absent. */
function attributeOf(attrs: string, name: string): string | null {
  const found = new RegExp(`(?:^|\\s)${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s"'>]+))`, 'i').exec(attrs)
  return found ? (found[1] ?? found[2] ?? found[3] ?? '') : null
}

/** A link's address as a browser reads it (entities decoded, spaces and controls gone): `&#106;avascript:` is seen. */
export const hrefOf = (value: string) => [...decodeEntities(value.replace(/&colon;/gi, ':'))].filter((c) => c.charCodeAt(0) > 0x20 && !/\s/.test(c)).join('')

/** A picture's text: `[image: its alt]`, `[image]` without one. */
export function pictureText(attrs: string): string {
  const alt = decodeEntities(attributeOf(attrs, 'alt') ?? '')
    .replace(/[\s\u00a0]+/g, ' ')
    .trim()
  return alt ? `[image: ${alt}]` : '[image]'
}

/** The Content-ID a `cid:` address names (RFC 2392: URL-encoded, no brackets), else undefined. */
export function cidOf(src: string): string | undefined {
  const found = /^cid:(.+)$/i.exec(hrefOf(src))
  if (!found) return undefined
  try {
    return decodeURIComponent(found[1])
  } catch {
    return found[1]
  }
}

/** A Content-ID as the text writes it: `cid:` and the id URL-encoded (RFC 2392), its `@` kept. */
export const cidUrl = (cid: string) => `cid:${encodeURIComponent(cid).replace(/%40/g, '@')}`

/** A picture's tag and its attributes. */
const IMG_TAG = /<img\b((?:[^<>"']|"[^"]*"|'[^']*')*)>/gi

/** The Content-IDs of the pictures an HTML shows, in order, once each. */
export function pictureCids(html: string): string[] {
  const found = new Set<string>()
  for (const m of html.matchAll(IMG_TAG)) {
    const cid = cidOf(attributeOf(m[1], 'src') ?? '')
    if (cid) found.add(cid)
  }
  return [...found]
}

/** A `data:` picture of a kind mail programs show, its bytes as base64. */
export const DATA_PICTURE = /^data:(image\/(?:png|jpeg|gif|webp));base64,([a-z0-9+/=\s]*)$/i

/**
 * HTML whose `data:` pictures (PNG, JPEG, GIF, WebP; another mail program's) are each made a draft's own by `own`, given
 * its type and base64: it answers the `cid:` address the text writes, or undefined when the picture cannot be kept,
 * which then leaves its alt as text. Every other picture stays as it is.
 */
export function ownDataPictures(html: string, own: (type: string, base64: string) => string | undefined): string {
  return html.replace(IMG_TAG, (whole, attrs: string) => {
    const src = attributeOf(attrs, 'src')
    const found = src ? DATA_PICTURE.exec(src.trim()) : null
    if (!src || !found) return whole
    const url = own(found[1].toLowerCase(), found[2].replace(/\s+/g, ''))
    if (url) return whole.replace(src, () => url)
    return escapeHtml(decodeEntities(attributeOf(attrs, 'alt') ?? '').trim())
  })
}

/** The sizes a picture keeps when sent, in pixels: one outside them (`width="0"`) is the picture's own size. */
const PICTURE_SIZE = { min: 16, max: 4000 }

/** What `mailHtml` keeps besides text: the Content-IDs of the draft's own pictures (none: every picture dropped). */
export interface MailHtmlOptions {
  pictures?: ReadonlySet<string>
}

function mailTag(name: string, closing: boolean, attrs: string, { pictures }: MailHtmlOptions): string {
  if (name === 'img') {
    // Only the draft's own pictures, by their Content-ID: a remote address, a data: picture, another's cid go.
    const cid = closing ? undefined : cidOf(attributeOf(attrs, 'src') ?? '')
    if (!cid || !pictures?.has(cid)) return ''
    const alt = decodeEntities(attributeOf(attrs, 'alt') ?? '')
    // A size another mail program wrote, kept when it is one a picture is seen at (never shrunk to nothing).
    const size = (['width', 'height'] as const)
      .map((n) => [n, attributeOf(attrs, n)?.trim()] as const)
      .filter(([, v]) => v && /^\d{1,5}$/.test(v) && Number(v) >= PICTURE_SIZE.min && Number(v) <= PICTURE_SIZE.max)
    return `<img src="${escapeHtml(cidUrl(cid))}" alt="${escapeHtml(alt)}"${size.map(([n, v]) => ` ${n}="${v}"`).join('')}>`
  }
  if (name === 'br' || name === 'hr') return closing ? '' : `<${name}>`
  if (closing) return `</${name}>`
  if (name === 'a') {
    const href = hrefOf(attributeOf(attrs, 'href') ?? '')
    return /^(https?:|mailto:)/i.test(href) ? `<a href="${escapeHtml(href)}">` : '<a>'
  }
  if (name === 'span') {
    const parts = (attributeOf(attrs, 'style') ?? '').split(';').filter((part) => MAIL_STYLE.test(part))
    return parts.length ? `<span style="${escapeHtml(parts.map((p) => p.trim()).join('; '))}">` : '<span>'
  }
  return `<${name}>`
}

/**
 * HTML reduced to what an email's text holds, read tag by tag (never a pattern replaced in place, which a split tag
 * such as `<<x>img …>` gets through): the editor's tags rebuilt with their safe attributes only (a link's http, https or
 * mailto address; a span's colour and size; a picture's `cid:` of one of `pictures`, its alt and sizes of 16 to 4000 pixels), every
 * other tag dropped (its text kept, but a script's, a style's…), and any `<` or `>` left in the text escaped. The
 * agent's HTML goes through it, and every draft's as it is sent, so what goes is what the editor showed.
 */
export function mailHtml(html: string, options: MailHtmlOptions = {}): string {
  let out = ''
  let at = 0
  const text = (s: string) => s.replace(/</g, '&lt;').replace(/>/g, '&gt;')
  const tag = /<!--[\s\S]*?(?:-->|$)|<!\[CDATA\[[\s\S]*?(?:\]\]>|$)|<[!?][^>]*>?|<(\/?)([a-z][a-z0-9-]*)((?:[^<>"']|"[^"]*"|'[^']*')*)>/gi
  for (let m = tag.exec(html); m; m = tag.exec(html)) {
    out += text(html.slice(at, m.index))
    at = tag.lastIndex
    const [, slash, rawName, attrs = ''] = m
    if (!rawName) continue
    const name = rawName.toLowerCase()
    if (!slash && MAIL_DROPPED.has(name)) {
      const close = new RegExp(`</${name}\\s*>`, 'i').exec(html.slice(at))
      at = close ? at + close.index + close[0].length : html.length
      tag.lastIndex = at
      continue
    }
    const kept = MAIL_TAGS[name]
    if (kept) out += mailTag(kept, !!slash, attrs, options)
  }
  return out + text(html.slice(at))
}
