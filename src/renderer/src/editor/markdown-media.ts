import { Extension } from '@tiptap/react'
import { keepSpaces } from './markdown-link'
import { mediaKindOfAddress } from '../../../shared/core/media'
import type { MediaAttrs } from './media-view'
import { cleanStyle } from './html-tree'

/*
 * Media tags in markdown: `<img>`, `<picture>`, `<video>` and `<audio>` are read as media nodes (markdown-image.ts) that
 * keep their source text, so saving writes them back as they were. Without this the editor dropped them at the next edit.
 * Read with regular expressions and no DOM: nothing a tag names can load while it is parsed.
 */

/** A media node's attributes: what shows (media-view.ts) and what is saved. */
export interface MediaNodeAttrs extends MediaAttrs {
  /** The source text it was read from, saved back as it is; null for media that was pasted or typed. */
  raw?: string | null
}

const ATTRS = String.raw`(?:"[^"]*"|'[^']*'|[^'">])*`
/** One media element: a tag alone, or up to its end tag. A player whose end tag is missing counts alone. */
const MEDIA = String.raw`(?:<img\b${ATTRS}>|<(?<tag>video|audio|picture)\b${ATTRS}>(?:(?!<\k<tag>\b)[\s\S])*?<\/\k<tag>\s*>|<(?:video|audio)\b${ATTRS}>)`
const INLINE = new RegExp(`^${MEDIA}`, 'i')
const WHOLE = new RegExp(`^\\s*${MEDIA}\\s*$`, 'i')
const BLOCK = new RegExp(`^ {0,3}(?<media>${MEDIA})[ \\t]*(?<end>\\n+|$)`, 'i')
const OPENING = new RegExp(String.raw`<(img|video|audio|source)\b(${ATTRS})>`, 'gi')
const ATTRIBUTE = /([^\s"'<>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00a0' }
const decode = (text: string) =>
  text.replace(/&(?:#(\d{1,7})|#x([\da-f]{1,6})|(\w+));/gi, (all, dec?: string, hex?: string, name?: string) => {
    if (name) return ENTITIES[name.toLowerCase()] ?? all
    const code = dec ? Number(dec) : parseInt(hex!, 16)
    return code <= 0x10ffff ? String.fromCodePoint(code) : all
  })

/** A tag's attributes by lower-case name, their entities read. */
export function attributes(text: string): Map<string, string> {
  const found = new Map<string, string>()
  for (const [, name, double, single, bare] of text.matchAll(ATTRIBUTE)) {
    const key = name.toLowerCase()
    if (!found.has(key)) found.set(key, decode(double ?? single ?? bare ?? ''))
  }
  return found
}

/** What a media element says, from its source text; null unless that is exactly one media element. */
export function mediaFromHtml(html: string): MediaNodeAttrs | null {
  if (!WHOLE.test(html)) return null
  const tags = [...html.matchAll(OPENING)].map(([, tag, text]) => ({ tag: tag.toLowerCase(), attrs: attributes(text) }))
  const player = /^\s*<(video|audio)\b/i.exec(html)?.[1].toLowerCase() as 'video' | 'audio' | undefined
  // A picture's other sources are for other screens; its image says what it shows.
  const own = tags.find((t) => t.tag === (player ?? 'img'))?.attrs
  const get = (name: string) => own?.get(name) || null
  const image = {
    kind: player ?? ('image' as const),
    src: get('src'),
    alt: get('alt') ?? get('aria-label'),
    title: get('title'),
    width: get('width'),
    height: get('height'),
    style: cleanStyle(get('style')) || null
  }
  if (!player) return image
  const sources = tags.flatMap((t) => (t.tag === 'source' && t.attrs.get('src')) || [])
  return { ...image, sources: sources.length ? sources : null, poster: get('poster'), loop: !!own?.has('loop'), muted: !!own?.has('muted') }
}

const encode = (text: string) => text.replace(/\s+/g, ' ').replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

/** A media element written from what the node knows, and nothing else its source may have held. */
export function mediaToHtml(attrs: MediaAttrs): string {
  const kind = attrs.kind ?? mediaKindOfAddress(attrs.src ?? '') ?? 'image'
  const values: Record<string, string | null | undefined> = {
    src: attrs.src && keepSpaces(attrs.src),
    [kind === 'image' ? 'alt' : 'aria-label']: attrs.alt,
    title: attrs.title,
    width: attrs.width,
    height: attrs.height,
    style: attrs.style && cleanStyle(attrs.style),
    poster: attrs.poster && keepSpaces(attrs.poster)
  }
  const written = Object.entries(values).flatMap(([name, value]) => (value ? [` ${name}="${encode(value)}"`] : []))
  if (kind === 'image') return `<img${written.join('')}>`
  const flags = ['controls', ...(attrs.loop ? ['loop'] : []), ...(attrs.muted ? ['muted'] : [])].map((flag) => ` ${flag}`)
  const sources = (attrs.sources ?? []).map((src) => `<source src="${encode(keepSpaces(src))}">`)
  return `<${kind}${[...written, ...flags].join('')}>${sources.join('')}</${kind}>`
}

const fromSource = (raw: string) => ({ ...mediaFromHtml(raw), raw })

export const InlineMedia = Extension.create({
  name: 'inlineMedia',
  markdownTokenizer: {
    name: 'inlineMedia',
    level: 'inline',
    start: (src) => src.search(/<(?:img|video|audio|picture)\b/i),
    tokenize: (src) => {
      const raw = INLINE.exec(src)?.[0]
      return raw ? { type: 'inlineMedia', raw } : undefined
    }
  },
  parseMarkdown: (token, helpers) => helpers.createNode('image', fromSource(token.raw ?? ''))
})

export const BlockMedia = Extension.create({
  name: 'blockMedia',
  markdownTokenizer: {
    name: 'blockMedia',
    level: 'block',
    // Never inside a paragraph: the media in it is inline.
    start: () => -1,
    tokenize: (src) => {
      const match = BLOCK.exec(src)
      if (!match) return undefined
      const { media, end } = match.groups!
      // `<video …></video>` with text on the next line is a paragraph; a tag alone on its line would be an HTML block to
      // markdown, which takes the lines after it in.
      const alone = media.includes('\n') || !/<\/\w+\s*>$/.test(media)
      return end.length === 1 && !alone && src.length > match[0].length ? undefined : { type: 'blockMedia', raw: match[0] }
    }
  },
  parseMarkdown: (token, helpers) => helpers.createNode('paragraph', undefined, [helpers.createNode('image', fromSource((token.raw ?? '').trim()))])
})
