import { type JSONContent } from '@tiptap/react'
import { Image, type ImageOptions } from '@tiptap/extension-image'
import { Paragraph } from '@tiptap/extension-paragraph'
import { Plugin } from '@tiptap/pm/state'
import { keepSpaces, markdownAddress, markdownTitle, oneLine } from './markdown-link'
import { attributes, BlockMedia, InlineMedia, mediaFromHtml, mediaToHtml, type MediaNodeAttrs } from './markdown-media'
import { LOADING_SRC, mediaView, type ResolveSrc } from './media-view'
import { PASTING_ATTRIBUTE } from './pasted-pictures'

/*
 * Images in markdown: `![alt](src)` is an inline node wherever it sits (alone on its line, in a sentence, in a
 * table cell). Without a node for it the markdown parser left its alt text loose in the document, which
 * ProseMirror refuses (the page crashed). Videos and sounds are written the same way, or as a tag (markdown-media.ts);
 * how each shows: media-view.ts. A node keeps its source text, so a save writes back what was there.
 */

export interface MarkdownImageOptions extends ImageOptions {
  /** Where the image loads from, "" for nowhere; the file keeps `src` as written. With it, the node is drawn by `mediaView`. */
  resolveSrc?: ResolveSrc
}

/** What a copy or a drag says a media node is: its source, as a tag. Its `src` is only ever what the gate gave. */
const SOURCE = 'data-renshi-media'

/** An attribute read by the parse rules as a whole, from the element's source. `rendered: false`: not in the page's HTML. */
const attribute = (rendered: boolean) => ({ default: null, rendered, parseHTML: () => null })

/** Media a link's words can hold as it is: its brackets and backticks in pairs, not nested nor escaped. */
const IN_LINK = /^(?:\[(?:`[^`\\]+`|\\(?:[^[\]`\\]|\\(?!\]))|[^[\]`\\])*\]|`[^`]+`|[^[\]`])*$/

/** A media tag without what would end the words of the link around it. */
const inLink = (tag: string) => tag.replace(/[[\]`]/g, (c) => `&#${c.charCodeAt(0)};`)

/** `attrs.link`: the link around the node (`liftMediaMarks`). */
function toMarkdown(attrs: MediaNodeAttrs & { link?: { href?: string; title?: string | null } }): string {
  const simple = (!attrs.kind || attrs.kind === 'image') && !attrs.width && !attrs.height && !attrs.style
  const alt = (attrs.alt ?? '').replace(/\s+/g, ' ').replace(/([\\[\]])/g, '\\$1')
  const media = attrs.raw ?? (simple ? `![${alt}](${markdownAddress(attrs.src ?? '')}${markdownTitle(attrs.title)})` : mediaToHtml(attrs))
  return attrs.link ? `[${IN_LINK.test(media) ? media : inLink(media.startsWith('<') ? media : mediaToHtml(attrs))}](${markdownAddress(attrs.link.href ?? '')}${markdownTitle(attrs.link.title)})` : media
}

/**
 * The document as it is serialized: a media node's marks taken off it, its link kept as its own. TipTap's serializer opens
 * and closes marks around text only, and left a stray `[` or `**` beside an image a mark covers.
 * Its source goes on one line wherever markdown would not read several back as one node (`keepsLines`).
 */
export function liftMediaMarks(node: JSONContent): JSONContent {
  return lift(node, false, false)
}

/** A tag's attribute, and the `<…>` address of `![a](<b c.png>)`: what is before the value, then the value. */
const ATTRIBUTE = /([^\s"'<>/=]+\s*=\s*["'])((?<=")[^"]*|(?<=')[^']*)/g
const ADDRESS = /((?<!\\)\]\(\s*<)([^<>\n]*)/

/** A media node's source, its addresses (and nothing around them) safe from a table cell's spaces. */
const inCell = (raw: string) =>
  raw.startsWith('<')
    ? raw.replace(ATTRIBUTE, (all, before: string, value: string) => (/^(?:src|poster)\s*=/i.test(before) ? before + keepSpaces(value) : all))
    : raw.replace(ADDRESS, (_, before: string, address: string) => before + keepSpaces(address))

/** `lines`: a media node here may be written over several lines. `cell`: in a table cell, where TipTap makes spaces in a row one. */
function lift(node: JSONContent, lines: boolean, cell: boolean): JSONContent {
  if (node.type === 'image') {
    const { marks, ...rest } = node
    const written = node.attrs?.raw as string | null | undefined
    const raw = cell && written ? inCell(written) : written
    return { ...rest, attrs: { ...node.attrs, raw: raw && !lines ? oneLine(raw) : raw, link: marks?.find((m) => m.type === 'link')?.attrs } }
  }
  const cells = cell || node.type === 'tableCell' || node.type === 'tableHeader'
  return node.content ? { ...node, content: node.content.map((child, i) => lift(child, node.type === 'paragraph' ? lines : keepsLines(child, node, i), cells)) } : node
}

/**
 * Media alone in its paragraph reads back as a block, whatever its lines hold. Not beside text or inside a link, where a
 * blank line or a tag on its own line ends the paragraph; nor in a heading, a table cell or a list item's first line.
 */
function keepsLines(block: JSONContent, parent: JSONContent, index: number): boolean {
  const alone = block.type === 'paragraph' && block.content?.length === 1 && !block.content[0].marks?.some((m) => m.type === 'link')
  if (parent.type === 'doc' || parent.type === 'blockquote') return alone
  return alone && index > 0 && (parent.type === 'listItem' || parent.type === 'taskItem')
}

const IMG_TAG = /<img\b(?:"[^"]*"|'[^']*'|[^'">])*>/gi

/**
 * The editor's HTML as its owner saves it (an app's text, `editor.getHTML()`): each media node as its source says it. The
 * editor's own has the address the gate gave, a picture's bytes when the app fetched it.
 */
export const writtenHtml = (html: string) => html.replace(IMG_TAG, (tag) => attributes(tag).get(SOURCE) ?? tag)

export const MarkdownImage = Image.extend<MarkdownImageOptions>({
  addOptions() {
    return { ...this.parent!(), inline: true, resolveSrc: undefined }
  },
  addExtensions() {
    return [InlineMedia, BlockMedia]
  },
  addAttributes() {
    return {
      src: attribute(true),
      alt: attribute(true),
      title: attribute(true),
      width: attribute(true),
      height: attribute(true),
      style: attribute(true),
      raw: attribute(false),
      kind: attribute(false),
      sources: attribute(false),
      poster: attribute(false),
      loop: attribute(false),
      muted: attribute(false)
    }
  },
  parseHTML() {
    const read = (html: string | null) => {
      const attrs = mediaFromHtml(html ?? '')
      return attrs && (attrs.src || attrs.sources) ? { ...attrs } : false
    }
    return [
      { tag: `[${SOURCE}]`, getAttrs: (el) => read(el.getAttribute(SOURCE)) },
      ...['img', 'picture', 'video', 'audio'].map((tag) => ({ tag, getAttrs: (el: HTMLElement) => read(el.outerHTML) }))
    ]
  },
  renderHTML({ node, HTMLAttributes }) {
    const attrs = node.attrs as MediaNodeAttrs
    const src = attrs.src ?? ''
    const image = !attrs.kind || attrs.kind === 'image'
    // Never an address the gate refused: this is what a copy or a drag carries. null leaves the attribute out.
    const resolved = image && (this.options.resolveSrc ? this.options.resolveSrc(src) : src)
    const shown = (resolved !== LOADING_SRC && resolved) || null
    // What an <img> says by itself needs nothing more; a pasted `data:` image is only taken when it is one of ours.
    const plain = shown === src && !/^\s*data:/i.test(src) && !attrs.raw?.startsWith('<')
    const source = plain ? {} : { [SOURCE]: attrs.raw?.startsWith('<') ? attrs.raw : mediaToHtml(attrs) }
    return ['img', { ...this.options.HTMLAttributes, ...HTMLAttributes, src: shown, ...source }]
  },
  addNodeView() {
    return this.options.resolveSrc ? mediaView(this.options.resolveSrc) : null
  },
  addProseMirrorPlugins() {
    return [
      new Plugin({
        props: {
          // Another page's `data:` image would put all its bytes in the file; one being copied (`keepsPasted`) is swapped.
          transformPastedHTML: (html) => html.replace(IMG_TAG, (tag) => (/\ssrc\s*=\s*["']?\s*data:/i.test(tag) && !tag.includes(SOURCE) && !tag.includes(PASTING_ATTRIBUTE) ? '' : tag))
        }
      })
    ]
  },
  onBeforeCreate() {
    // `Markdown` is listed before this extension: its manager is there.
    const manager = this.editor.markdown
    if (!manager) return
    const serialize = manager.serialize.bind(manager)
    manager.serialize = (content) => serialize(liftMediaMarks(content))
  },
  // A reference image (`![a][1]`) is written with its address: the editor drops the line that defines `[1]`.
  parseMarkdown: (token, helpers) =>
    helpers.createNode('image', {
      src: token.href as string,
      title: token.title as string | null,
      alt: token.text,
      raw: token.raw && /\]\([^]*\)$/.test(token.raw) ? token.raw : null
    }),
  renderMarkdown: (node) => toMarkdown(node.attrs ?? {})
})

/** StarterKit's paragraph, keeping an image alone on its line inside the paragraph (TipTap's takes it out as a block). */
export const MarkdownParagraph = Paragraph.extend({
  parseMarkdown(token, helpers) {
    const tokens = token.tokens ?? []
    if (tokens.length === 1 && tokens[0].type === 'image') return helpers.createNode('paragraph', undefined, helpers.parseInline(tokens))
    return this.parent!(token, helpers)
  }
})
