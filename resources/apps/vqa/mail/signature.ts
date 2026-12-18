import { FIRST_ACCOUNT, SIGNATURE_BLOCK_ATTRIBUTE, SIGNATURE_NAME_ATTRIBUTE, type AccountId, type MailboxSignatures, type Prefs, type SignatureChoice } from './types'
import { cidOf, cidUrl, DATA_PICTURE, decodeEntities, escapeHtml, hrefOf } from './text'

/**
 * A mailbox's signatures (`docs/architecture/mail-signatures-plan.md`): where each mailbox keeps them in `Prefs`, the
 * block a message holds one in, v1's text made HTML, and the cleaner a signature goes through at each save. Pure, so
 * server.ts, the pages and the tests read it alike. What reads and writes the database: `signature-store.ts`.
 */

/** A mailbox's signatures and default, from `Prefs` (the first mailbox's are its top fields, as its name is). */
export function signaturesOf(prefs: Pick<Prefs, 'signatures' | 'defaultSignature' | 'accounts'>, account: AccountId): MailboxSignatures {
  const own = account === FIRST_ACCOUNT ? prefs : prefs.accounts?.[account]
  const signatures = own?.signatures ?? []
  const chosen = own?.defaultSignature
  const defaultSignature = signatures.some((s) => s.id === chosen) ? chosen : signatures[0]?.id
  return { signatures, ...(defaultSignature && { defaultSignature }) }
}

/** An `AccountView`'s signature fields: the names in order (no HTML), and the default's id. */
export function signatureFields(list: MailboxSignatures): { signatures: SignatureChoice[]; defaultSignature?: string } {
  return { signatures: list.signatures.map(({ id, name }) => ({ id, name })), ...(list.defaultSignature && { defaultSignature: list.defaultSignature }) }
}

/** v1's plain-text signature as a signature's HTML: its lines escaped, joined by `<br>`, in one paragraph. */
export function textSignatureHtml(text: string): string {
  const trimmed = text.replace(/\r\n?/g, '\n').trim()
  return trimmed ? `<p>${escapeHtml(trimmed).replace(/\n/g, '<br>')}</p>` : ''
}

/**
 * The block a message holds its signature in (SDK 1.6 `RichTextSignatures`): `inner` exactly as given, the id and the
 * name as attributes. The editor writes the same.
 */
export function signatureBlockHtml(id: string, name: string, inner: string): string {
  return `<div ${SIGNATURE_BLOCK_ATTRIBUTE}="${escapeHtml(id)}" ${SIGNATURE_NAME_ATTRIBUTE}="${escapeHtml(name)}">${inner}</div>`
}

/** What `cleanSignature` keeps and says. */
export interface CleanedSignature {
  html: string
  /** What went, one line each for the user: "a script (sigmaker.example/track.js)", "a form with a “Subscribe” field". */
  removed: string[]
}

/** How `cleanSignature` treats pictures. */
export interface CleanOptions {
  /**
   * `save` (Settings): `cid:` pictures of the mailbox's (`pictures`) and `https:` ones not fetched yet are kept, `data:`
   * ones made the mailbox's by `own` (else their alt as text). `send`: only `cid:` pictures of `pictures` (the draft's).
   */
  for: 'save' | 'send'
  /** The Content-IDs a picture may name. */
  pictures: ReadonlySet<string>
  /** `save`: keeps a `data:` picture (its type and base64) and gives the `cid:` address its text writes, else undefined. */
  own?: (type: string, base64: string) => string | undefined
}

/** What a saved signature may weigh once cleaned (its pictures are `cid:`, kept apart): `saveSignature` refuses more. */
export const MAX_SIGNATURE_BYTES = 100 * 1024

/** The migrated v1 signature's id and name. */
export const V1_SIGNATURE = { id: 'v1', name: 'Signature' } as const

/** The tags a signature keeps, as written (`font` and `center` become a `span` and a `div`: `cleanTag`). */
const KEPT = new Set(
  'table thead tbody tfoot tr td th colgroup col p div span br hr a img b strong i em u s sup sub small ul ol li blockquote h1 h2 h3 h4 h5 h6'.split(' ')
)
/** Kept tags that hold nothing, so never left open. */
const VOID = new Set(['br', 'hr', 'img', 'col'])
/** Dropped with everything inside them (up to their closing tag). */
const WITH_CONTENT = new Set(['script', 'style', 'title', 'iframe', 'object', 'applet', 'frameset', 'form', 'noscript', 'template', 'svg', 'math', 'select', 'textarea', 'button'])
/** What each dropped kind is said as; absent: dropped without a word (a document's head, a stray meta). */
const FRAMES = new Set(['iframe', 'frame', 'frameset', 'object', 'embed', 'applet'])
const FIELDS = new Set(['form', 'input', 'select', 'textarea', 'button'])
const STYLE_SHEET = 'a style sheet; the styles written on the elements are kept'

/** Attributes any kept tag may carry (`style` filtered), with what their values may be. */
const COLOR = /^(#[0-9a-f]{3,8}|[a-z]+|rgba?\([\d.,\s%/]+\)|hsla?\([\d.,\s%/a-z]+\))$/i
const SIZE = /^\d{1,5}(\.\d+)?(%|px)?$/
const COUNT = /^\d{1,4}$/
const ATTRIBUTES: Record<string, RegExp> = {
  width: SIZE,
  height: SIZE,
  align: /^(left|right|center|justify|top|middle|bottom)$/i,
  valign: /^(top|middle|bottom|baseline)$/i,
  bgcolor: COLOR,
  border: COUNT,
  cellpadding: COUNT,
  cellspacing: COUNT,
  colspan: COUNT,
  rowspan: COUNT,
  dir: /^(ltr|rtl|auto)$/i,
  title: /^[^<>]*$/
}

/**
 * CSS properties kept, each by its whole name: none that takes a picture (`background-image`, `border-image*`,
 * `list-style-image`, `content`, `cursor`, `mask*`…), so a name the list lacks, prefixed or not, goes.
 */
const SIDES = ['top', 'right', 'bottom', 'left']
const CSS_NAMES = new Set([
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
const DISPLAY = /^(block|inline|inline-block|table|inline-table|table-row|table-cell|table-row-group|table-header-group|table-footer-group|table-column|table-column-group|table-caption|flex|inline-flex|grid|inline-grid|none|list-item)$/i
/** What no kept value holds: an escape or a comment that could hide a name, a rule's or a tag's characters, a script. */
const CSS_UNSAFE = /[\\<>{}@;]|\/\*|javascript:/i
/** The only functions a kept value may call: none of them loads anything (`url`, `image-set`, `cross-fade`… do). */
const CSS_FUNCTIONS = new Set(['rgb', 'rgba', 'hsl', 'hsla', 'calc', 'repeat', 'minmax'])
/** A font family list, its names bare or quoted: with `font`'s, the only values that may hold a quoted string. */
const FONT_FAMILIES = /^\s*(?:"[^"]*"|'[^']*'|[a-z0-9 _-]+)(?:\s*,\s*(?:"[^"]*"|'[^']*'|[a-z0-9 _-]+))*\s*$/i
/** `font`'s shorthand: its bare words (style, weight, size, `/` line height), then a family list as `FONT_FAMILIES`. */
const FONT_SHORTHAND = /^\s*(?:[a-z0-9.%/+-]+\s+)+(?:"[^"]*"|'[^']*'|[a-z0-9 _-]+)(?:\s*,\s*(?:"[^"]*"|'[^']*'|[a-z0-9 _-]+))*\s*$/i

/** Whether a kept property's value loads nothing: no function but `CSS_FUNCTIONS`, no quoted string but a font's names (`font-family`, `font`). */
export function safeCssValue(property: string, value: string): boolean {
  if (CSS_UNSAFE.test(value)) return false
  for (const [, name] of value.matchAll(/([a-z0-9_-]*)\s*\(/gi)) if (!CSS_FUNCTIONS.has(name.toLowerCase())) return false
  if (/["']/.test(value)) return (property === 'font-family' && FONT_FAMILIES.test(value)) || (property === 'font' && FONT_SHORTHAND.test(value))
  return true
}

/** A tag's attributes, in order, their values decoded (`null`: written without one). */
function attributesOf(attrs: string): [string, string | null][] {
  const found: [string, string | null][] = []
  for (const m of attrs.matchAll(/([^\s"'<>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g)) {
    const raw = m[2] ?? m[3] ?? m[4]
    found.push([m[1].toLowerCase(), raw === undefined ? null : decodeEntities(raw)])
  }
  return found
}

const attributeIn = (list: [string, string | null][], name: string) => list.find(([n]) => n === name)?.[1] ?? undefined

/** A `style` value reduced to the properties a signature keeps, written `name: value` and joined by "; ". */
export function signatureStyle(style: string): string {
  const kept: string[] = []
  for (const part of style.split(';')) {
    const colon = part.indexOf(':')
    if (colon < 0) continue
    const name = part.slice(0, colon).trim().toLowerCase()
    const value = part.slice(colon + 1).trim()
    if (!value || !CSS_NAMES.has(name) || !safeCssValue(name, value)) continue
    if (name === 'background' && !COLOR.test(value)) continue
    if (name === 'display' && !DISPLAY.test(value)) continue
    kept.push(`${name}: ${value}`)
  }
  return kept.join('; ')
}

/** A script's or frame's address as the user reads it: "host/path", without its query. */
function placeOf(address: string | undefined): string {
  if (!address) return ''
  try {
    const url = new URL(address, 'https://relative.invalid')
    const path = url.pathname === '/' ? '' : url.pathname
    return url.host === 'relative.invalid' ? path.replace(/^\//, '') : `${url.host}${path}`
  } catch {
    return ''
  }
}

const said = (what: string, address: string | undefined) => {
  const place = placeOf(address)
  return place ? `${what} (${place})` : what
}

/** A form field's words: a button's label, else its placeholder, label or name. */
function fieldWords(tag: string, attrs: [string, string | null][], inner = ''): string | undefined {
  if (tag === 'input' && attributeIn(attrs, 'type')?.toLowerCase() === 'hidden') return undefined
  const text = decodeEntities(inner.replace(/<[^>]*>/g, ' '))
    .replace(/\s+/g, ' ')
    .trim()
  const words = [tag === 'button' ? text : '', attributeIn(attrs, 'value'), attributeIn(attrs, 'placeholder'), attributeIn(attrs, 'aria-label'), attributeIn(attrs, 'name')].find((w) => w?.trim())
  return words?.trim().slice(0, 40)
}

/** The first field a form holds that the user would see, in its words. */
function formWords(inner: string): string | undefined {
  const field = /<(input|button|select|textarea)\b((?:[^<>"']|"[^"]*"|'[^']*')*)>(?:([\s\S]*?)<\/\1\s*>)?/gi
  for (const m of inner.matchAll(field)) {
    const words = fieldWords(m[1].toLowerCase(), attributesOf(m[2]), m[3] ?? '')
    if (words) return words
  }
  return undefined
}

const formSaid = (words: string | undefined) => (words ? `a form with a “${words}” field` : 'a form')

/** `font`'s attributes as the `style` of the `span` it becomes. */
const FONT_SIZES = ['10px', '13px', '16px', '18px', '24px', '32px', '48px']
function fontStyle(attrs: [string, string | null][]): string {
  const parts: string[] = []
  const color = attributeIn(attrs, 'color')
  if (color && COLOR.test(color.trim())) parts.push(`color: ${color.trim()}`)
  const size = attributeIn(attrs, 'size')?.trim()
  if (size && /^[1-7]$/.test(size)) parts.push(`font-size: ${FONT_SIZES[Number(size) - 1]}`)
  const face = attributeIn(attrs, 'face')?.trim()
  if (face && !/[;"<>\\]/.test(face)) parts.push(`font-family: ${face}`)
  return parts.join('; ')
}

/**
 * A signature's HTML reduced to its own allow-list (tags, attributes, CSS properties and addresses in the plan), read
 * tag by tag as `mailHtml` is (never a pattern replaced in place), and what was removed, in words, each once. Its tags
 * come out balanced (one left open is closed at the end, a stray closing one dropped), so a message's block around it
 * stays whole. Idempotent: cleaning its output again changes nothing.
 */
export function cleanSignature(html: string, options: CleanOptions): CleanedSignature {
  const removed: string[] = []
  const say = (what: string) => {
    if (!removed.includes(what)) removed.push(what)
  }
  let out = ''
  let at = 0
  const open: string[] = []
  const text = (s: string) => s.replace(/</g, '&lt;').replace(/>/g, '&gt;')
  const tag = /<!--[\s\S]*?(?:-->|$)|<!\[CDATA\[[\s\S]*?(?:\]\]>|$)|<[!?][^>]*>?|<(\/?)([a-z][a-z0-9-]*)((?:[^<>"']|"[^"]*"|'[^']*')*)>/gi
  for (let m = tag.exec(html); m; m = tag.exec(html)) {
    out += text(html.slice(at, m.index))
    at = tag.lastIndex
    const [, slash, rawName, rawAttrs = ''] = m
    if (!rawName) continue
    const name = rawName.toLowerCase()
    const attrs = attributesOf(rawAttrs)
    if (!slash && WITH_CONTENT.has(name)) {
      const close = new RegExp(`</${name}\\s*>`, 'i').exec(html.slice(at))
      const inner = close ? html.slice(at, at + close.index) : html.slice(at)
      at = close ? at + close.index + close[0].length : html.length
      tag.lastIndex = at
      if (name === 'script') say(said('a script', attributeIn(attrs, 'src')))
      else if (name === 'style') say(STYLE_SHEET)
      else if (FRAMES.has(name)) say(said('a frame', attributeIn(attrs, 'src') ?? attributeIn(attrs, 'data')))
      else if (name === 'form') say(formSaid(formWords(inner)))
      else if (FIELDS.has(name)) say(formSaid(fieldWords(name, attrs, inner)))
      else if (name === 'svg') say('a picture drawn in SVG, which mail programs do not show')
      else if (name === 'math') say('a formula')
      continue
    }
    if (slash) {
      const kept = name === 'font' ? 'span' : name === 'center' ? 'div' : name
      const depth = open.lastIndexOf(kept)
      if (!KEPT.has(kept) || VOID.has(kept) || depth < 0) continue
      while (open.length > depth) out += `</${open.pop()}>`
      continue
    }
    if (name === 'link') {
      if (/\bstylesheet\b/i.test(attributeIn(attrs, 'rel') ?? '')) say(STYLE_SHEET)
      continue
    }
    if (FRAMES.has(name)) {
      say(said('a frame', attributeIn(attrs, 'src') ?? attributeIn(attrs, 'data')))
      continue
    }
    if (FIELDS.has(name)) {
      const words = fieldWords(name, attrs)
      if (words !== undefined || attributeIn(attrs, 'type')?.toLowerCase() !== 'hidden') say(formSaid(words))
      continue
    }
    const written = openTag(name, attrs, options, say)
    if (!written) continue
    out += written.html
    if (written.name && !VOID.has(written.name)) open.push(written.name)
  }
  out += text(html.slice(at))
  while (open.length) out += `</${open.pop()}>`
  return { html: out.trim(), removed }
}

/** A kept tag rewritten with its kept attributes, or null when it goes (its text staying, or its alt for a picture). */
function openTag(name: string, attrs: [string, string | null][], options: CleanOptions, say: (what: string) => void): { name?: string; html: string } | null {
  if (attrs.some(([n]) => n.startsWith('on'))) say('event handlers')
  if (name === 'img') return picture(attrs, options, say)
  const kept = name === 'font' ? 'span' : name === 'center' ? 'div' : name
  if (!KEPT.has(kept)) return null
  const written: string[] = []
  const styles: string[] = []
  if (name === 'font') styles.push(signatureStyle(fontStyle(attrs)))
  if (name === 'center') styles.push('text-align: center')
  for (const [n, value] of attrs) {
    if (value === null) continue
    if (n === 'style') styles.push(signatureStyle(value))
    else if (n === 'href' && kept === 'a') {
      const href = hrefOf(value)
      if (/^(https?:|mailto:|tel:)/i.test(href)) written.push(`href="${escapeHtml(href)}"`)
      else if (href && !href.startsWith('#')) {
        const scheme = /^([a-z][a-z0-9+.-]*):/i.exec(href)?.[1]
        say(scheme ? `a link to ${scheme.toLowerCase()}:…` : `a link to “${href.slice(0, 40)}”`)
      }
    } else if (ATTRIBUTES[n]?.test(value.trim())) written.push(`${n}="${escapeHtml(value.trim())}"`)
  }
  if (kept === 'a' && !written.some((w) => w.startsWith('href='))) return null
  const style = styles.filter(Boolean).join('; ')
  if (style) written.push(`style="${escapeHtml(style)}"`)
  return { name: kept, html: `<${kept}${written.map((w) => ` ${w}`).join('')}>` }
}

/**
 * A picture as `cleanSignature` keeps it: `cid:` of `pictures`; `save`: an `http(s):` one not fetched yet, a `data:` one
 * made the mailbox's (`own`). Any other goes, its alt left as text when one could not be kept.
 */
function picture(attrs: [string, string | null][], options: CleanOptions, say: (what: string) => void): { name?: string; html: string } | null {
  const raw = attributeIn(attrs, 'src') ?? ''
  const src = hrefOf(raw)
  const alt = attributeIn(attrs, 'alt') ?? ''
  const altText = { html: escapeHtml(alt.trim()) }
  let address: string | undefined
  const cid = cidOf(src)
  if (cid !== undefined) {
    if (options.pictures.has(cid)) address = cidUrl(cid)
  } else if (/^https?:/i.test(src)) {
    if (options.for === 'save') address = src
  } else if (options.for === 'save' && /^data:/i.test(src)) {
    const found = DATA_PICTURE.exec(raw.trim())
    address = found ? options.own?.(found[1].toLowerCase(), found[2].replace(/\s+/g, '')) : undefined
    if (!address) say(alt.trim() ? `a picture that could not be kept (“${alt.trim().slice(0, 40)}”)` : 'a picture that could not be kept')
  }
  if (!address) return options.for === 'save' && alt.trim() ? altText : null
  const written = [`src="${escapeHtml(address)}"`]
  if (attributeIn(attrs, 'alt') !== undefined) written.push(`alt="${escapeHtml(alt)}"`)
  for (const [n, value] of attrs) {
    if (value === null || n === 'src' || n === 'alt') continue
    if (n === 'style') {
      const style = signatureStyle(value)
      if (style) written.push(`style="${escapeHtml(style)}"`)
    } else if (ATTRIBUTES[n]?.test(value.trim())) written.push(`${n}="${escapeHtml(value.trim())}"`)
  }
  return { name: 'img', html: `<img ${written.join(' ')}>` }
}

/** A `<div>` that is a message's signature block: its id and name. */
function blockOf(attrs: string): { id: string; name: string } | undefined {
  const list = attributesOf(attrs)
  const id = attributeIn(list, SIGNATURE_BLOCK_ATTRIBUTE)
  return id === undefined ? undefined : { id, name: attributeIn(list, SIGNATURE_NAME_ATTRIBUTE) ?? '' }
}

/**
 * A draft's HTML split around its signature block (the last one): the text before and after it, and the block's id,
 * name and inside; `block` absent when it has none. Balanced on `<div>`s, never a pattern replaced in place; a block
 * never closed runs to the end.
 */
export function splitSignatureBlock(html: string): { before: string; after: string; block?: { id: string; name: string; inner: string } } {
  const tag = /<!--[\s\S]*?(?:-->|$)|<!\[CDATA\[[\s\S]*?(?:\]\]>|$)|<[!?][^>]*>?|<(\/?)(div)\b((?:[^<>"']|"[^"]*"|'[^']*')*)>/gi
  /** Each top-level-or-not block found, with where it starts, its inside starts and it ends. */
  let found: { start: number; inner: number; end?: number; close?: number; id: string; name: string } | undefined
  const stack: { block?: typeof found }[] = []
  for (let m = tag.exec(html); m; m = tag.exec(html)) {
    if (!m[2]) continue
    if (!m[1]) {
      const block = blockOf(m[3] ?? '')
      const entry = block ? { start: m.index, inner: tag.lastIndex, ...block } : undefined
      stack.push({ block: entry })
      // The last block opened outside another: a block inside one stays its inside.
      if (entry && !stack.slice(0, -1).some((s) => s.block)) found = entry
      continue
    }
    const closed = stack.pop()
    if (closed?.block) {
      closed.block.close = m.index
      closed.block.end = tag.lastIndex
    }
  }
  if (!found) return { before: html, after: '' }
  const { start, inner, close, end, id, name } = found
  return {
    before: html.slice(0, start),
    after: end === undefined ? '' : html.slice(end),
    block: { id, name, inner: html.slice(inner, close ?? html.length) }
  }
}

/**
 * v1's signature at the end of a draft written before the blocks: `<p class="signature">` (after its empty `<p></p>`,
 * as v1 wrote it), else ''. Such a draft has no block: the agent's `update_draft` keeps this after its text, as written.
 */
export function v1SignatureOf(html: string): string {
  return /(?:<p>\s*<\/p>\s*)?<p\s+class\s*=\s*(?:"signature"|'signature'|signature)\s*>(?:(?!<\/?p\b)[\s\S])*<\/p>\s*$/i.exec(html)?.[0].trim() ?? ''
}

/** What a mailbox keeps of its signatures, v1's text included until migrated. */
type SignatureFields = { signature?: string; signatures?: Prefs['signatures']; defaultSignature?: string }

/** One mailbox's fields migrated: the same object when there is nothing to do. */
function migrated<T extends SignatureFields>(own: T): T {
  if (!('signature' in own)) return own
  const { signature, ...rest } = own
  if (rest.signatures?.length) return rest as T
  const html = textSignatureHtml(signature ?? '')
  if (!html) return rest as T
  return { ...rest, signatures: [{ id: V1_SIGNATURE.id, name: V1_SIGNATURE.name, html }], defaultSignature: V1_SIGNATURE.id } as T
}

/**
 * v1's prefs brought to signatures, once: each mailbox's plain `signature` becomes `signatures: [{ id: 'v1', name:
 * 'Signature', html: textSignatureHtml(text) }]` and its default (none for an empty one), `signature` dropped. Prefs
 * already migrated come back as they are (the same object, so `prefs()` writes only a change).
 */
export function migrateSignatures(prefs: Prefs): Prefs {
  const top = migrated(prefs)
  let accounts = prefs.accounts
  for (const [id, own] of Object.entries(prefs.accounts ?? {})) {
    const next = migrated(own)
    if (next !== own) accounts = { ...accounts, [id]: next }
  }
  if (top === prefs && accounts === prefs.accounts) return prefs
  return { ...top, ...(accounts && { accounts }) }
}
