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

/** HTML's text: blocks become lines, nothing of head, style or script. */
export function htmlText(html: string): string {
  const text = html
    .replace(/<(head|style|script|title)\b[\s\S]*?<\/\1\s*>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ')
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
