/**
 * Mail written by strangers, made safe to show. Pure: the page parses the HTML with DOMParser (an inert document: nothing
 * loads, nothing runs) and `sanitize` walks it through the few members of a node it needs (`SafeNode`), so the tests
 * walk a tree of their own. What stays: the text and its layout, `data:` images, links to http(s) and mailto. What goes:
 * scripts, frames, plugins, forms and their controls, `<base>`, `<meta>`, `<link>`, `on*` attributes, `javascript:` and
 * every other address a link may not open; remote images, backgrounds and CSS `url(…)` until the user shows them.
 */

/** The members of a DOM node `sanitize` reads (a real `Node` has them). */
export interface SafeNode {
  nodeType: number
  nodeName: string
  childNodes: ArrayLike<SafeNode>
  remove(): void
}

/** The members of a DOM element `sanitize` reads and writes. */
export interface SafeElement extends SafeNode {
  readonly attributes: ArrayLike<{ name: string; value: string }>
  textContent: string | null
  getAttribute(name: string): string | null
  setAttribute(name: string, value: string): void
  removeAttribute(name: string): void
  /** Its children in its place (`never`: a DOM element takes its own kind of node). */
  replaceWith(...nodes: never[]): void
}

const ELEMENT = 1
const TEXT = 3

/** Gone with everything in them. */
const DROPPED = new Set([
  'script', 'noembed', 'iframe', 'frame', 'frameset', 'object', 'embed', 'applet', 'param', 'base', 'meta', 'link', 'title',
  'input', 'button', 'select', 'textarea', 'option', 'optgroup', 'datalist', 'keygen', 'output', 'svg', 'math', 'template',
  'portal', 'dialog', 'canvas'
])
/** Gone, their content kept in their place. */
const UNWRAPPED = new Set(['form', 'noscript'])
/** Attributes no email needs, that act or load. */
const ATTRS_DROPPED = new Set(['formaction', 'action', 'srcdoc', 'ping', 'target', 'http-equiv', 'autofocus', 'contenteditable', 'cite', 'longdesc', 'data', 'codebase', 'manifest', 'xmlns:xlink', 'is', 'nonce', 'popover', 'popovertarget'])
/** Attributes that load a picture (or a video's). */
const IMAGE_ATTRS = new Set(['src', 'background', 'poster', 'lowsrc', 'dynsrc'])

/** A URL with what browsers ignore taken out (spaces, controls), for its scheme. */
const bare = (url: string) => url.replace(/[\u0000- \u007f-\u009f]/g, '')

/** "https", "mailto", "javascript"…, lower case; undefined for a relative address. */
export function schemeOf(url: string): string | undefined {
  return /^([a-z][a-z0-9+.-]*):/i.exec(bare(url))?.[1].toLowerCase()
}

const isRemote = (url: string) => {
  const scheme = schemeOf(url)
  return scheme === 'http' || scheme === 'https' || (!scheme && bare(url).startsWith('//'))
}

/** A remote address as the frame may load it: the CSP takes `https:` images only. */
const secure = (url: string) => {
  const t = url.trim()
  return t.startsWith('//') ? `https:${t}` : t.replace(/^http:/i, 'https:')
}

/** What a link may open: http(s) and mailto, an anchor of the message; else nothing (it shows as text). */
export function linkHref(href: string): string | undefined {
  const t = href.trim()
  if (!t) return undefined
  if (t.startsWith('#')) return t
  const scheme = schemeOf(t)
  if (scheme === 'http' || scheme === 'https' || scheme === 'mailto') return t
  if (!scheme && bare(t).startsWith('//')) return `https:${t}`
  return undefined
}

/**
 * A picture's address: a `data:` image stays, a remote one only when images are shown (`blocked` otherwise), anything
 * else (`cid:` not found, relative, `javascript:`) goes.
 */
export function imageUrl(url: string, show: boolean): { url?: string; blocked: boolean } {
  const t = url.trim()
  if (/^data:image\//i.test(bare(t))) return { url: t, blocked: false }
  if (isRemote(t)) return show ? { url: secure(t), blocked: false } : { blocked: true }
  return { blocked: false }
}

/** A `srcset`'s candidates as the browser reads them (HTML's parsing): the address up to a space, its descriptors to a comma. */
export function srcsetCandidates(value: string): { url: string; descriptors: string[] }[] {
  const out: { url: string; descriptors: string[] }[] = []
  let at = 0
  while (at < value.length) {
    while (at < value.length && /[\s,]/.test(value[at])) at++
    if (at >= value.length) break
    let end = at
    while (end < value.length && !/\s/.test(value[end])) end++
    let url = value.slice(at, end)
    at = end
    let descriptors: string[] = []
    if (/,+$/.test(url)) url = url.replace(/,+$/, '')
    else {
      let stop = value.indexOf(',', at)
      if (stop < 0) stop = value.length
      descriptors = value.slice(at, stop).trim().split(/\s+/).filter(Boolean)
      at = stop + 1
    }
    if (url) out.push({ url, descriptors })
  }
  return out
}

/** A `srcset`: its candidates whose pictures may load; one with anything but a width or density goes. */
export function cleanSrcset(value: string, show: boolean): { value?: string; blocked: number } {
  let blocked = 0
  const kept: string[] = []
  for (const { url, descriptors } of srcsetCandidates(value)) {
    const r = imageUrl(url, show)
    if (r.blocked) blocked++
    if (!r.url || !descriptors.every((d) => /^\d+(\.\d+)?[wx]$/.test(d))) continue
    kept.push([r.url, ...descriptors].join(' '))
  }
  return { ...(kept.length && { value: kept.join(', ') }), blocked }
}

/** CSS's escapes undone, so what is checked is what the browser reads. */
function unescapeCss(css: string): string {
  return css.replace(/\\([0-9a-f]{1,6})[ \t\n\f]?|\\([^\n0-9a-f])/gi, (_, hex: string | undefined, char: string | undefined) => {
    if (char !== undefined) return char
    const code = parseInt(hex!, 16)
    return code > 0 && code < 0x110000 && (code < 0xd800 || code > 0xdfff) ? String.fromCodePoint(code) : '�'
  })
}

/**
 * A style sheet or a `style` attribute: no `@import`, nothing scripted (`expression()`, `behavior`, `-moz-binding`), no
 * `image-set()`, no rule on the shadow root's host, nothing fixed or sticky (it would cover the message, as webmail
 * drops it), and each `url(…)` kept only as `imageUrl` allows (else `none`).
 */
export function cleanCss(css: string, show: boolean): { css: string; blocked: number } {
  let blocked = 0
  const out = unescapeCss(css.replace(/\/\*[\s\S]*?\*\//g, ''))
    .replace(/@import\b[^;]*;?/gi, () => {
      // Never fetched, shown or not: a remote style sheet is a tracker as much as a picture.
      if (!show) blocked++
      return ''
    })
    .replace(/(?:behavior|-moz-binding)\s*:[^;}]*/gi, '')
    .replace(/expression\s*\(/gi, 'invalid(')
    .replace(/(?:-webkit-)?image-set\s*\(/gi, 'invalid(')
    // The box the message sits in is the page's: a rule on it (`:host`) never matches.
    .replace(/:host(?:-context)?\b/gi, ':not(*)')
    .replace(/position\s*:\s*(?:-webkit-)?(?:fixed|sticky)\b/gi, 'position: static')
    .replace(/url\(([^)]*)\)?/gi, (_, inner: string) => {
      const r = imageUrl(inner.trim().replace(/^(['"])([\s\S]*)\1$/, '$2').replace(/^['"]/, ''), show)
      if (r.blocked) blocked++
      return r.url ? `url("${r.url.replace(/["\\\n\r]/g, (c) => `\\${c.charCodeAt(0).toString(16)} `)}")` : 'none'
    })
  return { css: out, blocked }
}

export interface Sanitized {
  /** Remote pictures and styles left out: "Remote images are not loaded" shows when any. */
  blocked: number
  /** The message's style sheets, cleaned, to put beside it. */
  styles: string[]
}

/**
 * Makes a parsed message safe in place (`root`: its `<html>` or any element): see the file's head. `<style>` elements are
 * taken out and given back cleaned (`styles`). `show`: remote pictures load.
 */
export function sanitize(root: SafeElement, show: boolean): Sanitized {
  const result: Sanitized = { blocked: 0, styles: [] }
  cleanElement(root, show, result)
  walk(root, show, result)
  return result
}

function walk(parent: SafeElement, show: boolean, result: Sanitized) {
  for (const node of Array.from(parent.childNodes)) {
    if (node.nodeType === TEXT) continue
    if (node.nodeType !== ELEMENT) {
      // Comments (Outlook's conditional ones), processing instructions: nothing to show.
      node.remove()
      continue
    }
    const el = node as SafeElement
    const name = el.nodeName.toLowerCase()
    if (name === 'style') {
      const { css, blocked } = cleanCss(el.textContent ?? '', show)
      result.styles.push(css)
      result.blocked += blocked
      el.remove()
      continue
    }
    if (DROPPED.has(name) || name.includes(':')) {
      el.remove()
      continue
    }
    cleanElement(el, show, result)
    walk(el, show, result)
    if (UNWRAPPED.has(name)) el.replaceWith(...(Array.from(el.childNodes) as never[]))
  }
}

function cleanElement(el: SafeElement, show: boolean, result: Sanitized) {
  const name = el.nodeName.toLowerCase()
  const link = name === 'a' || name === 'area'
  for (const { name: attr, value } of Array.from(el.attributes).map((a) => ({ name: a.name, value: a.value }))) {
    const n = attr.toLowerCase()
    if (n.startsWith('on') || ATTRS_DROPPED.has(n)) {
      el.removeAttribute(attr)
    } else if (n === 'style') {
      const { css, blocked } = cleanCss(value, show)
      result.blocked += blocked
      el.setAttribute(attr, css)
    } else if (n === 'href' || n === 'xlink:href') {
      const href = link && n === 'href' ? linkHref(value) : undefined
      if (href) el.setAttribute(attr, href)
      else el.removeAttribute(attr)
    } else if (IMAGE_ATTRS.has(n)) {
      const r = imageUrl(value, show)
      if (r.blocked) {
        result.blocked++
        if (name === 'img') el.setAttribute('data-blocked', '')
      }
      if (r.url) el.setAttribute(attr, r.url)
      else el.removeAttribute(attr)
    } else if (n === 'srcset' || n === 'imagesrcset') {
      const r = cleanSrcset(value, show)
      result.blocked += r.blocked
      if (r.value) el.setAttribute(attr, r.value)
      else el.removeAttribute(attr)
    } else if (/^(?:javascript|vbscript|data):/i.test(bare(value)) && n !== 'alt' && n !== 'title') {
      el.removeAttribute(attr)
    }
  }
  if (link) el.setAttribute('rel', 'noopener noreferrer')
}

/** HTML that sets its own look (colours, tables, a style sheet): shown on white, as its sender drew it. */
export function isDesigned(html: string): boolean {
  return /<style\b|\bbgcolor\s*=|background(?:-color)?\s*:|<table\b/i.test(html)
}

/** A text's quoted tail ("On … wrote:" and what follows, or trailing "> " lines), behind the "…" toggle. */
export function splitQuotedText(text: string): { text: string; quoted?: string } {
  const lines = text.replace(/\r\n?/g, '\n').split('\n')
  const intro = /^\s*(?:On|Le|Am|El|Il|Op|Em)\s.{4,300}(?:wrote|a écrit|schrieb|escribió|ha scritto|schreef|escreveu)\s*:\s*$/i
  for (let i = 0; i < lines.length; i++) {
    let start = -1
    // A client may break "On …, Name <address> wrote:" over two or three lines.
    for (let j = i; j < Math.min(lines.length, i + 3) && start < 0; j++) if (intro.test(lines.slice(i, j + 1).join(' '))) start = i
    if (start < 0 && /^\s*-{2,}\s*Original Message\s*-{2,}\s*$/i.test(lines[i])) start = i
    if (start < 0 && /^\s*>/.test(lines[i]) && lines.slice(i).every((l) => !l.trim() || /^\s*>/.test(l))) start = i
    if (start < 0) continue
    const before = lines.slice(0, start).join('\n').trimEnd()
    if (!before.trim()) return { text }
    return { text: before, quoted: lines.slice(start).join('\n').trim() }
  }
  return { text }
}

/** A text cut into its words and its links (http(s), www., addresses), for text-only mail. */
export function linkParts(text: string): { text: string; href?: string }[] {
  const parts: { text: string; href?: string }[] = []
  const pattern = /\bhttps?:\/\/[^\s<>"]+|\bwww\.[^\s<>"]+|[\w.+-]+@[\w-]+(?:\.[\w-]+)+/gi
  let last = 0
  for (const match of text.matchAll(pattern)) {
    let found = match[0]
    // A sentence's end is not the link's.
    const tail = /[.,;:!?)\]'’]+$/.exec(found)?.[0] ?? ''
    if (tail && !(tail.endsWith(')') && found.includes('('))) found = found.slice(0, found.length - tail.length)
    const at = match.index
    if (at > last) parts.push({ text: text.slice(last, at) })
    const href = /^www\./i.test(found) ? `https://${found}` : found.includes('@') && !/^https?:/i.test(found) ? `mailto:${found}` : found
    parts.push({ text: found, href })
    last = at + found.length
  }
  if (last < text.length) parts.push({ text: text.slice(last) })
  return parts
}
