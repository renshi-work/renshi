import { mergeAttributes } from '@tiptap/react'
import { Image, type ImageOptions } from '@tiptap/extension-image'
import { Paragraph } from '@tiptap/extension-paragraph'
import { mediaView, type ResolveSrc } from './media-view'

/*
 * Images in markdown: `![alt](src)` is an inline node wherever it sits (alone on its line, in a sentence, in a
 * table cell). Without a node for it the markdown parser left its alt text loose in the document, which
 * ProseMirror refuses (the page crashed). Videos and sounds are written the same way; how each shows: media-view.ts.
 */

export interface MarkdownImageOptions extends ImageOptions {
  /** Where the image loads from, "" for nowhere; the file keeps `src` as written. With it, the node is drawn by `mediaView`. */
  resolveSrc?: ResolveSrc
}

export const MarkdownImage = Image.extend<MarkdownImageOptions>({
  addOptions() {
    return { ...this.parent!(), inline: true, resolveSrc: undefined }
  },
  renderHTML({ HTMLAttributes }) {
    const src: unknown = HTMLAttributes.src
    // Never an address the gate refused: this is what a copy or a drag carries. null leaves the attribute out.
    const shown = typeof src === 'string' && this.options.resolveSrc ? { src: this.options.resolveSrc(src) || null } : {}
    return ['img', mergeAttributes(this.options.HTMLAttributes, HTMLAttributes, shown)]
  },
  addNodeView() {
    return this.options.resolveSrc ? mediaView(this.options.resolveSrc) : null
  }
})

/** StarterKit's paragraph, keeping an image alone on its line inside the paragraph (TipTap's takes it out as a block). */
export const MarkdownParagraph = Paragraph.extend({
  parseMarkdown(token, helpers) {
    const tokens = token.tokens ?? []
    if (tokens.length === 1 && tokens[0].type === 'image') return helpers.createNode('paragraph', undefined, helpers.parseInline(tokens))
    return this.parent!(token, helpers)
  }
})
