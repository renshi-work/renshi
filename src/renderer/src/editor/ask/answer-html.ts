import { DOMParser as PmDOMParser, Fragment, Slice, type Node as PmNode, type Schema } from '@tiptap/pm/model'

/** The tags an answer keeps (SDK 1.6 `WriteResult`: p, br, strong, em, u, s, a, lists, blockquote, span with a style). */
const KEPT = new Set(['p', 'br', 'strong', 'b', 'em', 'i', 'u', 's', 'del', 'strike', 'a', 'ul', 'ol', 'li', 'blockquote', 'span'])
/** Tags dropped with everything inside them. */
const DROPPED_WHOLE = new Set(['script', 'style', 'template', 'textarea', 'title', 'noscript', 'iframe', 'object', 'svg', 'math', 'head', 'select'])
/** The only style a span keeps: a colour or a size, as CSS values that carry nothing else. */
const STYLE_PART = /^\s*(color|font-size)\s*:\s*(#[0-9a-f]{3,8}|[a-z]+|rgba?\([\d.,\s%]+\)|\d+(?:\.\d+)?(?:px|pt|em|rem|%))\s*$/i
const SAFE_HREF = /^(https?:|mailto:)/i

const escapeText = (text: string) => text.replace(/</g, '&lt;').replace(/>/g, '&gt;')
const escapeAttr = (value: string) => value.replace(/&(?![a-z]+;|#\d+;|#x[\da-f]+;)/gi, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;')

/** An attribute's value as written (quoted or not), `null` when absent. */
function attribute(attrs: string, name: string): string | null {
  const found = new RegExp(`(?:^|\\s)${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s"'>]+))`, 'i').exec(attrs)
  return found ? (found[1] ?? found[2] ?? found[3] ?? '') : null
}

/** A link's address as the HTML means it: entities a browser would read, decoded first, so `&#106;avascript:` is seen. */
function decoded(value: string): string {
  const text = value
    .replace(/&#x([\da-f]+);?/gi, (_, hex: string) => codePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);?/g, (_, dec: string) => codePoint(Number(dec)))
    .replace(/&colon;/gi, ':')
    .replace(/&amp;/gi, '&')
  return [...text].filter((c) => c.charCodeAt(0) > 0x20 && !/\s/.test(c)).join('')
}

/** A character by its number, nothing for one that is none (which `String.fromCodePoint` throws on). */
const codePoint = (n: number): string => (Number.isInteger(n) && n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : '')

/** A kept tag, rebuilt from its own name and the attributes it may have: nothing else of what was written passes. */
function keptTag(name: string, closing: boolean, attrs: string): string {
  if (closing) return name === 'br' ? '' : `</${name}>`
  if (name === 'a') {
    const href = attribute(attrs, 'href')
    return href !== null && SAFE_HREF.test(decoded(href)) ? `<a href="${escapeAttr(href.trim())}">` : '<a>'
  }
  if (name === 'span') {
    const parts = (attribute(attrs, 'style') ?? '').split(';').filter((part) => STYLE_PART.test(part))
    return parts.length ? `<span style="${escapeAttr(parts.map((p) => p.trim()).join('; '))}">` : '<span>'
  }
  return `<${name}>`
}

/**
 * An answer's HTML reduced to what an email's text holds: the kept tags rebuilt with their safe attributes only (an http,
 * https or mailto link; a span's colour and size), every other tag dropped (its text kept, but a script's, a style's…),
 * comments and stray `<` made text. Done on the text, so it holds in Node as in the page; the editor's schema then reads
 * only what it knows.
 */
export function safeAnswer(html: string): string {
  let out = ''
  let at = 0
  const tag = /<!--[\s\S]*?(?:-->|$)|<!\[CDATA\[[\s\S]*?(?:\]\]>|$)|<[!?][^>]*>?|<(\/?)([a-z][a-z0-9-]*)((?:[^<>"']|"[^"]*"|'[^']*')*)>/gi
  for (let m = tag.exec(html); m; m = tag.exec(html)) {
    out += escapeText(html.slice(at, m.index))
    at = tag.lastIndex
    const [, slash, rawName, attrs = ''] = m
    if (!rawName) continue
    const name = rawName.toLowerCase()
    if (!slash && DROPPED_WHOLE.has(name)) {
      const end = new RegExp(`</${name}\\s*>`, 'i')
      const close = end.exec(html.slice(at))
      at = close ? at + close.index + close[0].length : html.length
      tag.lastIndex = at
      continue
    }
    if (KEPT.has(name)) out += keptTag(name, !!slash, attrs)
  }
  return out + escapeText(html.slice(at))
}

/** The answer as plain text (what arrives while it is written, a word count): its tags gone, its blocks on lines. */
export function answerText(html: string): string {
  return html
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|li|blockquote|h\d)>/gi, '\n')
    .replace(/<[^>]*>?/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, '&')
    .replace(/\n{2,}/g, '\n')
    .trim()
}

/** The answer read by the editor's schema (in the page: it needs the DOM), its trailing empty paragraphs left out. */
export function answerFragment(schema: Schema, html: string): Fragment {
  const body = new DOMParser().parseFromString(`<body>${safeAnswer(html)}</body>`, 'text/html').body
  return trimEmpty(PmDOMParser.fromSchema(schema).parse(body).content)
}

/** Without the empty textblocks at its ends (an answer's last `<p></p>`). */
export function trimEmpty(fragment: Fragment): Fragment {
  const nodes: PmNode[] = []
  fragment.forEach((node) => void nodes.push(node))
  while (nodes.length && nodes[0].isTextblock && !nodes[0].content.size) nodes.shift()
  while (nodes.length && nodes.at(-1)!.isTextblock && !nodes.at(-1)!.content.size) nodes.pop()
  return Fragment.from(nodes)
}

/** How deep the first (or last) textblock of `fragment` sits: a paragraph 1, a list item's 3. */
function textblockDepth(fragment: Fragment, side: 'first' | 'last'): number {
  let depth = 0
  for (let node = fragment[side === 'first' ? 'firstChild' : 'lastChild']; node && !node.isText; node = node[side === 'first' ? 'firstChild' : 'lastChild']) {
    depth++
    if (node.isTextblock) return depth
  }
  return 0
}

/**
 * The answer as the slice that replaces `from`–`to` (equal: at the caret): its first and last textblocks open, so they
 * join the text around the range (a sentence rewritten stays in its paragraph, list items rewritten stay the list's).
 * Ends that would not fit there are closed.
 */
export function fitAnswer(doc: PmNode, from: number, to: number, answer: Fragment): Slice {
  const $from = doc.resolve(from)
  const $to = doc.resolve(to)
  const open = (side: 'first' | 'last', $pos: typeof $from) => {
    const depth = textblockDepth(answer, side)
    // Open only into a textblock of the same kind of nesting: the depth the range's own textblock has.
    return $pos.parent.isTextblock && depth > 0 && depth <= $pos.depth ? depth : 0
  }
  return new Slice(answer, open('first', $from), open('last', $to))
}

/** Words in a text, as the proposal's bar counts them ("53 words → 17"). */
export const wordCount = (text: string) => text.split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length
