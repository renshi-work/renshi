/*
 * HTML read as text, tag by tag, with no DOM: nothing it names loads while it is read, and the tests (Node) read it as
 * the editor's owner does. For a signature (`mode: 'signature'`, `docs/architecture/mail-signatures-plan.md`): the
 * styles it may keep (`cleanStyle`, the cleaner's list), its tags as the editor reads them (`signatureInput`), and
 * whether two texts lay out alike (`sameLayout`, the editor's `onFit`).
 */

/** An element as read: its lower-case tag, its attributes by lower-case name (entities read), its children. */
export interface HtmlElement {
  tag: string
  attrs: Map<string, string>
  children: HtmlNode[]
}
export type HtmlNode = HtmlElement | string

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00a0', copy: '©', reg: '®', middot: '·', ndash: '–', mdash: '—', bull: '•', zwnj: '\u200c', zwj: '\u200d' }

/** Text with its entities read. */
export function decodeEntities(text: string): string {
  return text.replace(/&(?:#(\d{1,7})|#x([\da-f]{1,6})|(\w+));/gi, (all, dec?: string, hex?: string, name?: string) => {
    if (name) return ENTITIES[name.toLowerCase()] ?? all
    const code = dec ? Number(dec) : parseInt(hex!, 16)
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : all
  })
}

const ATTRIBUTE = /([^\s"'<>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+)))?/g

/** A tag's attributes by lower-case name, their entities read; the first of a name wins, as in a browser. */
export function tagAttributes(text: string): Map<string, string> {
  const found = new Map<string, string>()
  for (const [, name, double, single, bare] of text.matchAll(ATTRIBUTE)) {
    const key = name.toLowerCase()
    if (!found.has(key)) found.set(key, decodeEntities(double ?? single ?? bare ?? ''))
  }
  return found
}

/** One piece of HTML: a comment, a tag (opening, closing or both) or text. */
export const TOKEN = /<!--[^]*?(?:-->|$)|<![^>]*>|<\/([a-zA-Z][\w:-]*)\s*>|<([a-zA-Z][\w:-]*)((?:"[^"]*"|'[^']*'|[^'">])*)>|[^<]+|</g

const VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'param', 'source', 'track', 'wbr'])
/** Read whole up to their end tag: their text is no HTML. */
const RAW = new Set(['script', 'style', 'textarea', 'title', 'xmp', 'noscript', 'template'])
/** Blocks: one opening closes an open `<p>`, as a browser does. */
export const BLOCK_TAGS = new Set([
  'address', 'article', 'aside', 'blockquote', 'center', 'dd', 'details', 'div', 'dl', 'dt', 'fieldset', 'figcaption', 'figure', 'footer', 'form',
  'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'header', 'hr', 'li', 'main', 'nav', 'ol', 'p', 'pre', 'section', 'table', 'tbody', 'td', 'tfoot', 'th',
  'thead', 'tr', 'ul', 'caption', 'colgroup', 'col'
])
/** What a new one of these closes first, when open: `<li>` the last item, `<td>` the last cell… */
const CLOSES: Record<string, string[]> = {
  li: ['li'],
  dt: ['dt', 'dd'],
  dd: ['dt', 'dd'],
  tr: ['tr', 'td', 'th'],
  td: ['td', 'th'],
  th: ['td', 'th'],
  thead: ['tbody', 'tfoot', 'tr', 'td', 'th'],
  tbody: ['thead', 'tfoot', 'tr', 'td', 'th'],
  tfoot: ['thead', 'tbody', 'tr', 'td', 'th']
}
/** Where such a closing stops looking: never out of the list or table it is in. */
const SCOPES = new Set(['table', 'ul', 'ol', 'dl'])

/** HTML read into a tree, as a browser would for what signatures hold (no foster parenting, no `<head>`). */
export function htmlTree(html: string): HtmlElement {
  const root: HtmlElement = { tag: '#root', attrs: new Map(), children: [] }
  const open: HtmlElement[] = [root]
  const top = () => open[open.length - 1]
  const closeTo = (tag: string, scoped = false) => {
    for (let i = open.length - 1; i > 0; i--) {
      if (open[i].tag === tag) {
        open.length = i
        return true
      }
      if (scoped && SCOPES.has(open[i].tag)) return false
    }
    return false
  }
  TOKEN.lastIndex = 0
  for (let match = TOKEN.exec(html); match; match = TOKEN.exec(html)) {
    const [token, closing, opening, attrs] = match
    if (token.startsWith('<!')) continue
    if (closing) {
      const tag = closing.toLowerCase()
      // `</br>` is a `<br>` to a browser; `</p>` with none open, an empty paragraph.
      if (tag === 'br') top().children.push({ tag: 'br', attrs: new Map(), children: [] })
      else if (!closeTo(tag) && tag === 'p') top().children.push({ tag: 'p', attrs: new Map(), children: [] })
      continue
    }
    if (!opening) {
      const parent = top()
      const last = parent.children[parent.children.length - 1]
      const text = decodeEntities(token)
      if (typeof last === 'string') parent.children[parent.children.length - 1] = last + text
      else parent.children.push(text)
      continue
    }
    const tag = opening.toLowerCase()
    if (BLOCK_TAGS.has(tag) && open.some((e) => e.tag === 'p')) closeTo('p', true)
    for (const closed of CLOSES[tag] ?? []) if (open.some((e) => e.tag === closed)) closeTo(closed, true)
    const element: HtmlElement = { tag, attrs: tagAttributes(attrs), children: [] }
    top().children.push(element)
    if (RAW.has(tag)) {
      const end = new RegExp(`</${tag}\\s*>`, 'ig')
      end.lastIndex = TOKEN.lastIndex
      const found = end.exec(html)
      element.children.push(html.slice(TOKEN.lastIndex, found ? found.index : html.length))
      TOKEN.lastIndex = found ? end.lastIndex : html.length
      continue
    }
    if (!VOID.has(tag) && !/\/\s*$/.test(attrs)) open.push(element)
  }
  return root
}

// ---- styles -------------------------------------------------------------------------------------

/**
 * The CSS properties a signature keeps (the cleaner's list, `signature.ts` of Mail), each by its whole name: none that
 * takes a picture (`background-image`, `border-image*`, `list-style-image`, `content`, `mask*`…), prefixed or not.
 */
const SIDES = ['top', 'right', 'bottom', 'left']
const KEPT_PROPERTIES = new Set([
  'color',
  'background-color',
  'background',
  'font',
  'font-family',
  'font-size',
  'font-style',
  'font-weight',
  'font-variant',
  'line-height',
  'letter-spacing',
  'text-align',
  'text-decoration',
  'text-decoration-line',
  'text-decoration-color',
  'text-decoration-style',
  'text-decoration-thickness',
  'text-transform',
  'vertical-align',
  'white-space',
  'margin',
  ...SIDES.map((s) => `margin-${s}`),
  'padding',
  ...SIDES.map((s) => `padding-${s}`),
  'border',
  'border-width',
  'border-style',
  'border-color',
  ...SIDES.flatMap((s) => [`border-${s}`, `border-${s}-width`, `border-${s}-style`, `border-${s}-color`]),
  'border-radius',
  ...['top-left', 'top-right', 'bottom-left', 'bottom-right'].map((c) => `border-${c}-radius`),
  'border-collapse',
  'border-spacing',
  'width',
  'height',
  'min-width',
  'max-width',
  'max-height',
  'display',
  'grid-template-columns',
  'column-gap',
  'gap',
  'list-style-type'
])
const DISPLAYS = /^(?:block|inline|inline-block|table|inline-table|table-row|table-cell|table-row-group|table-header-group|table-footer-group|table-column|table-column-group|table-caption|flex|inline-flex|grid|inline-grid|none)$/
/** What a value never holds: an escape or a comment that could hide a name, a rule's or a tag's characters, a script. */
const UNSAFE_VALUE = /[\\<>{}@;]|\/\*|javascript:/i
/** The only functions a value may call: none of them loads anything (`url`, `image-set`, `cross-fade`… do). */
const SAFE_FUNCTIONS = new Set(['rgb', 'rgba', 'hsl', 'hsla', 'calc', 'repeat', 'minmax'])
/** A font family list, its names bare or quoted: with `font`'s, the only values that may hold a quoted string. */
const FONT_FAMILIES = /^\s*(?:"[^"]*"|'[^']*'|[a-z0-9 _-]+)(?:\s*,\s*(?:"[^"]*"|'[^']*'|[a-z0-9 _-]+))*\s*$/i
/** `font`'s shorthand: its bare words (style, weight, size, `/` line height), then a family list as `FONT_FAMILIES`. */
const FONT_SHORTHAND = /^\s*(?:[a-z0-9.%/+-]+\s+)+(?:"[^"]*"|'[^']*'|[a-z0-9 _-]+)(?:\s*,\s*(?:"[^"]*"|'[^']*'|[a-z0-9 _-]+))*\s*$/i

/** Whether a value loads nothing: no function but `SAFE_FUNCTIONS`, no quoted string but a font's names (`font-family`, `font`). */
function safeValue(property: string, value: string): boolean {
  if (UNSAFE_VALUE.test(value)) return false
  for (const [, name] of value.matchAll(/([a-z0-9_-]*)\s*\(/gi)) if (!SAFE_FUNCTIONS.has(name.toLowerCase())) return false
  if (/["']/.test(value)) return (property === 'font-family' && FONT_FAMILIES.test(value)) || (property === 'font' && FONT_SHORTHAND.test(value))
  return true
}
/** A background as a colour only. */
const COLOUR = /^(?:#[\da-f]{3,8}|[a-z]+|(?:rgb|hsl)a?\([\d.,%\s/]+\))$/i

/** A style attribute's declarations, in order, by lower-case property; `!important` kept off. */
export function styleDeclarations(style: string | null | undefined): [string, string][] {
  const out: [string, string][] = []
  // Split on `;` outside parentheses and quotes (a font family may hold one in quotes).
  for (const part of (style ?? '').match(/(?:[^;"'(]|"[^"]*"|'[^']*'|\([^)]*\))+/g) ?? []) {
    const at = part.indexOf(':')
    if (at < 1) continue
    const property = part.slice(0, at).trim().toLowerCase()
    const value = part
      .slice(at + 1)
      .replace(/!\s*important\s*$/i, '')
      .trim()
    if (property && value) out.push([property, value])
  }
  return out
}

/** Whether a signature keeps this declaration (the cleaner's rules). */
export function keptDeclaration(property: string, value: string): boolean {
  if (!KEPT_PROPERTIES.has(property) || !safeValue(property, value)) return false
  if (property === 'display') return DISPLAYS.test(value.toLowerCase())
  if (property === 'background') return COLOUR.test(value)
  return true
}

/** A style attribute reduced to what a signature keeps, written `a: b; c: d`; '' when nothing is. `without`: properties another attribute holds. */
export function cleanStyle(style: string | null | undefined, without: readonly string[] = []): string {
  const kept = new Map<string, string>()
  for (const [property, value] of styleDeclarations(style)) {
    if (without.includes(property) || !keptDeclaration(property, value)) continue
    kept.delete(property)
    kept.set(property, value)
  }
  return [...kept].map(([property, value]) => `${property}: ${value}`).join('; ')
}

// ---- the tags the editor reads ------------------------------------------------------------------

/** `<font size>` as CSS. */
const FONT_SIZES = ['', 'x-small', 'small', 'medium', 'large', 'x-large', 'xx-large', 'xxx-large']

const escapeAttribute = (value: string) => value.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

/** An opening tag written from attributes (each value escaped). */
export function openingTag(tag: string, attrs: Iterable<[string, string]>): string {
  let written = `<${tag}`
  for (const [name, value] of attrs) written += ` ${name}="${escapeAttribute(value)}"`
  return `${written}>`
}

/** `<font>`'s colour, face and size as a span's style, before its own. */
function fontStyle(attrs: Map<string, string>): string {
  const color = attrs.get('color')?.trim()
  const face = attrs.get('face')?.trim()
  const size = Number(attrs.get('size')?.trim())
  const parts = [
    ...(color && keptDeclaration('color', color) ? [`color: ${color}`] : []),
    ...(face && keptDeclaration('font-family', face) ? [`font-family: ${face}`] : []),
    ...(size >= 1 && size <= 7 ? [`font-size: ${FONT_SIZES[size]}`] : []),
    ...(attrs.get('style') ? [attrs.get('style')!] : [])
  ]
  return parts.join('; ')
}

/**
 * Dropped with all they hold, as Mail's cleaner drops them (`resources/apps/vqa/mail/signature.ts` `WITH_CONTENT`): a
 * form's fields, labels and button words, scripts, style sheets, frames… The editor would keep their text as lines.
 */
const DROPPED_WITH_CONTENT = new Set(['script', 'style', 'title', 'iframe', 'object', 'applet', 'frameset', 'form', 'noscript', 'template', 'svg', 'math', 'select', 'textarea', 'button'])
/** Dropped, holding nothing. */
const DROPPED_EMPTY = new Set(['input', 'frame', 'embed', 'link', 'meta', 'base'])

/**
 * HTML without what a signature never holds (`DROPPED_WITH_CONTENT`, each up to its first end tag, as the cleaner reads
 * it, and `DROPPED_EMPTY`); the rest as written.
 */
export function withoutDroppedContent(html: string): string {
  let out = ''
  TOKEN.lastIndex = 0
  for (let match = TOKEN.exec(html); match; match = TOKEN.exec(html)) {
    const [token, closing, opening] = match
    const tag = (opening ?? closing)?.toLowerCase()
    if (tag && (DROPPED_EMPTY.has(tag) || (closing && DROPPED_WITH_CONTENT.has(tag)))) continue
    if (opening && DROPPED_WITH_CONTENT.has(tag!)) {
      const end = new RegExp(`</${tag}\\s*>`, 'ig')
      end.lastIndex = TOKEN.lastIndex
      const found = end.exec(html)
      TOKEN.lastIndex = found ? end.lastIndex : html.length
      continue
    }
    out += token
  }
  return out
}

/**
 * A signature's HTML with what it never holds dropped (`withoutDroppedContent`: a pasted form leaves no words behind),
 * the tags the editor has no node for made what they mean (as the cleaner makes them): `font` a `span` with its
 * colour, face and size as style, `center` a centred `div`; and a line that is only a `<br>` (`<div><br></div>`, mail
 * programs' empty line) empty, as the editor holds it (`signatureOutput` writes it back). Everything else is left as
 * written.
 */
export function signatureInput(html: string): string {
  return withoutDroppedContent(html)
    .replace(TOKEN, (token, closing?: string, opening?: string, attrs?: string) => {
      const tag = (closing ?? opening)?.toLowerCase()
      if (tag !== 'font' && tag !== 'center') return token
      if (closing) return tag === 'font' ? '</span>' : '</div>'
      const read = tagAttributes(attrs ?? '')
      if (tag === 'font') {
        const style = fontStyle(read)
        return style ? openingTag('span', [['style', style]]) : '<span>'
      }
      const own = read.get('style')
      return openingTag('div', [['style', own ? `text-align: center; ${own}` : 'text-align: center']])
    })
    .replace(/<(div|p)\b((?:"[^"]*"|'[^']*'|[^'">])*)>\s*<br\s*\/?>\s*<\/\1\s*>/gi, '<$1$2></$1>')
}

/**
 * What a signature editor writes, as mail programs read it: an empty line (`<div></div>`, no height in an email) as
 * `<div><br></div>`, and no empty line at the end (the editor keeps one after a table, to type in).
 */
export function signatureOutput(html: string): string {
  return html
    .replace(/(?:<(div|p)>\s*<\/\1>\s*)+$/i, '')
    .replace(/<(div|p)\b((?:"[^"]*"|'[^']*'|[^'">])*)>\s*<\/\1>/gi, '<$1$2><br></$1>')
}

// ---- layout ---------------------------------------------------------------------------------------

/** Attributes that change a signature's layout or what it says, by tag (the cleaner's list). */
const LAYOUT_ATTRIBUTES = ['width', 'height', 'align', 'valign', 'bgcolor', 'border', 'cellpadding', 'cellspacing', 'colspan', 'rowspan', 'dir', 'title']
const IMAGE_ATTRIBUTES = ['src', 'alt', 'width', 'height']
/** What an inline tag means, as style: `<b>` and `<strong>`, a span with `font-weight: bold`, alike. */
const INLINE_STYLE: Record<string, [string, string][]> = {
  b: [['font-weight', 'bold']],
  strong: [['font-weight', 'bold']],
  i: [['font-style', 'italic']],
  em: [['font-style', 'italic']],
  u: [['text-decoration', 'underline']],
  s: [['text-decoration', 'line-through']],
  strike: [['text-decoration', 'line-through']],
  del: [['text-decoration', 'line-through']],
  sup: [['vertical-align', 'super']],
  sub: [['vertical-align', 'sub']],
  small: [['font-size', 'smaller']],
  code: [['font-family', 'monospace']]
}
/** Dropped with what they hold: nothing of them shows. */
const UNSHOWN = new Set(['script', 'style', 'head', 'title', 'meta', 'link', 'base', 'noscript', 'template', 'xml'])
/** Wrappers a table reads the same without. */
const TABLE_SECTIONS = new Set(['thead', 'tbody', 'tfoot'])

const WEIGHTS: Record<string, string> = { bold: 'bold', bolder: 'bold', '600': 'bold', '700': 'bold', '800': 'bold', '900': 'bold', normal: 'normal', '400': 'normal' }

/** A hex colour as the browser writes it back (`rgb(…)`): ProseMirror sets a node's style through the CSSOM. */
function rgbOf(hex: string): string {
  const digits = hex.length <= 4 ? [...hex].map((c) => c + c).join('') : hex
  const [r, g, b, a] = (digits.match(/../g) ?? []).map((pair) => parseInt(pair, 16))
  return a === undefined || a === 255 ? `rgb(${r},${g},${b})` : `rgba(${r},${g},${b},${Number((a / 255).toFixed(3))})`
}

/** One declaration as compared: lower-case, spaces and quotes aside, a colour as `rgb()`, a weight by its word. */
function normalDeclaration(property: string, value: string): [string, string] {
  let v = value
    .toLowerCase()
    .replace(/["']/g, '')
    .replace(/#([\da-f]{8}|[\da-f]{6}|[\da-f]{3,4})\b/g, (_, hex: string) => rgbOf(hex))
    .replace(/\s*([,/()])\s*/g, '$1')
    .replace(/\s+/g, ' ')
    .trim()
  if (property === 'font-weight') v = WEIGHTS[v] ?? v
  return [property, v]
}

/** The declarations kept, compared as a map. */
function styleMap(style: string | undefined): Map<string, string> {
  return new Map(
    styleDeclarations(style)
      .filter(([p, v]) => keptDeclaration(p, v))
      .map(([p, v]) => normalDeclaration(p, v))
  )
}

const written = (map: Map<string, string>) =>
  [...map]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([p, v]) => `${p}:${v}`)
    .join(';')

/** A block as compared: its tag, what of its attributes and style counts, its children. */
type LayoutBlock = { tag: string; says: string; children: LayoutPart[] }
/** A run of inline content: text by the style it is written in, line breaks, pictures. */
type LayoutRun = { run: string[] }
type LayoutPart = LayoutBlock | LayoutRun

const isBlock = (node: HtmlNode) => typeof node !== 'string' && BLOCK_TAGS.has(node.tag)

function says(element: HtmlElement): string {
  const kept = (element.tag === 'img' ? IMAGE_ATTRIBUTES : LAYOUT_ATTRIBUTES).flatMap((name) => {
    let value = element.attrs.get(name)?.trim()
    if ((name === 'colspan' || name === 'rowspan') && value === '1') value = ''
    return value ? [`${name}=${value.toLowerCase()}`] : []
  })
  const style = written(styleMap(element.attrs.get('style')))
  return [...kept, ...(style ? [`style=${style}`] : [])].join(' ')
}

/** A tag as the editor writes it, and the attributes it means: `font` a span, `center` a centred div. */
function normalElement(element: HtmlElement): HtmlElement {
  if (element.tag !== 'font' && element.tag !== 'center') return element
  const [rewritten] = htmlTree(signatureInput(`${openingTag(element.tag, element.attrs)}</${element.tag}>`)).children as HtmlElement[]
  return { ...rewritten, children: element.children }
}

/** A line break among a run's tokens (never text: a text node may be a lone newline). */
const BREAK = '\u0000br'

/** The inline content of `nodes` as tokens: each character's text with the style it inherits, breaks, pictures. */
function inlineTokens(nodes: HtmlNode[], inherited: Map<string, string>, out: { text: string; style: string }[]) {
  for (const node of nodes) {
    if (typeof node === 'string') {
      out.push({ text: node, style: written(inherited) })
      continue
    }
    const element = normalElement(node)
    if (UNSHOWN.has(element.tag)) continue
    if (element.tag === 'br') {
      out.push({ text: BREAK, style: '' })
      continue
    }
    if (element.tag === 'img') {
      out.push({ text: `\u0000img ${says(element)}\u0000`, style: written(inherited) })
      continue
    }
    const style = new Map(inherited)
    for (const [p, v] of INLINE_STYLE[element.tag] ?? []) {
      if (p === 'text-decoration' && style.get(p) && style.get(p) !== v) style.set(p, [...new Set([...style.get(p)!.split(' '), v])].sort().join(' '))
      else style.set(p, v)
    }
    if (element.tag === 'a' && element.attrs.get('href')) style.set('href', element.attrs.get('href')!.trim())
    for (const [p, v] of styleMap(element.attrs.get('style'))) style.set(p, p === 'text-decoration' && style.get(p) ? [...new Set([...style.get(p)!.split(' '), ...v.split(' ')])].sort().join(' ') : v)
    inlineTokens(element.children, style, out)
  }
}

/** A run's tokens, whitespace collapsed as a browser lays it out (no-break spaces kept), adjacent ones of a style joined. */
function inlineRun(nodes: HtmlNode[]): LayoutRun | null {
  const tokens: { text: string; style: string }[] = []
  inlineTokens(nodes, new Map(), tokens)
  // Collapse spaces across the whole run, then trim its ends and around line breaks.
  const chars: { c: string; style: string }[] = []
  for (const { text, style } of tokens) {
    if (text.startsWith('\u0000')) {
      chars.push({ c: text, style })
      continue
    }
    for (const c of text.replace(/[ \t\r\n\f]+/g, ' ')) {
      if (c === ' ' && (!chars.length || chars[chars.length - 1].c === ' ' || chars[chars.length - 1].c === BREAK)) continue
      chars.push({ c, style })
    }
  }
  for (let i = chars.length - 1; i >= 0; i--) if (chars[i].c === ' ' && (i === chars.length - 1 || chars[i + 1].c === BREAK)) chars.splice(i, 1)
  if (!chars.length) return null
  const run: string[] = []
  let last: string | null = null
  for (const { c, style } of chars) {
    if (c.length > 1) {
      run.push(c === BREAK ? '\n' : `${style}|${c}`)
      last = null
      continue
    }
    // A space's own style shows only as an underline or a background: it goes with the text before it.
    const key: string = c === ' ' && last !== null ? last : style
    if (key === last) run[run.length - 1] += c
    else {
      run.push(`${key}|${c}`)
      last = key
    }
  }
  return { run }
}

/** A container's children as compared: blocks as they are, each run of inline content between them its own part. */
function layoutParts(nodes: HtmlNode[]): LayoutPart[] {
  const flat: HtmlNode[] = []
  for (const node of nodes) {
    if (typeof node === 'string') {
      flat.push(node)
      continue
    }
    const element = normalElement(node)
    if (UNSHOWN.has(element.tag)) continue
    // A table reads the same without its sections; an unknown block is what it holds.
    if (TABLE_SECTIONS.has(element.tag)) flat.push(...element.children)
    else flat.push(element)
  }
  const parts: LayoutPart[] = []
  let inline: HtmlNode[] = []
  const endRun = () => {
    const run = inlineRun(inline)
    if (run) parts.push(run)
    inline = []
  }
  for (const node of flat) {
    if (!isBlock(node)) {
      inline.push(node)
      continue
    }
    endRun()
    parts.push(layoutBlock(node as HtmlElement))
  }
  endRun()
  // Inline content beside blocks is a line of its own: an attribute-less `<div>` around it reads the same.
  const wrapped = parts.some((p) => 'tag' in p) ? parts.map((p): LayoutPart => ('run' in p ? { tag: 'div', says: '', children: [p] } : p)) : parts
  // A block holding only an attribute-less `<div>` (or a list item its `<p>`) holds what that holds.
  if (wrapped.length === 1 && 'tag' in wrapped[0] && wrapped[0].tag === 'div' && !wrapped[0].says) return wrapped[0].children
  return wrapped
}

function layoutBlock(element: HtmlElement): LayoutBlock {
  let children = layoutParts(element.children)
  if (element.tag === 'li' && children.length === 1 && 'tag' in children[0] && children[0].tag === 'p' && !children[0].says) children = children[0].children
  return { tag: element.tag, says: says(element), children }
}

/** Whitespace, or an empty line: an attribute-less `<div>` or `<p>` holding at most a `<br>` (`<div><br></div>`, `<p></p>`). */
function emptyLine(node: HtmlNode): boolean {
  if (typeof node === 'string') return /^[ \t\r\n\f]*$/.test(node)
  if ((node.tag !== 'div' && node.tag !== 'p') || node.attrs.size) return false
  const inside = node.children.filter((c) => typeof c !== 'string' || !/^[ \t\r\n\f]*$/.test(c))
  return inside.length === 0 || (inside.length === 1 && typeof inside[0] !== 'string' && inside[0].tag === 'br' && !inside[0].children.length)
}

/**
 * A signature's layout, as compared by `sameLayout`: its empty lines at the end left out, as the editor writes none
 * there (`signatureOutput`).
 */
export function layoutOf(html: string): LayoutPart[] {
  const nodes = [...htmlTree(html).children]
  while (nodes.length && emptyLine(nodes[nodes.length - 1])) nodes.pop()
  return layoutParts(nodes)
}

/**
 * Whether two HTML texts lay out alike: the same blocks with the same layout attributes and style declarations (those a
 * signature keeps), the same text in the same styles (bold as `<b>`, `<strong>` or a weight alike), whitespace as a
 * browser collapses it, empty lines at the end aside. What the editor writes back from `value` is compared with it
 * (`onFit`).
 */
export function sameLayout(a: string, b: string): boolean {
  return JSON.stringify(layoutOf(a)) === JSON.stringify(layoutOf(b))
}
