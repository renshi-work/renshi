import { mergeAttributes } from '@tiptap/react'
import { Image, type ImageOptions } from '@tiptap/extension-image'
import { Paragraph } from '@tiptap/extension-paragraph'

/*
 * Images in markdown: `![alt](src)` is an inline node wherever it sits (alone on its line, in a sentence, in a
 * table cell). Without a node for it the markdown parser left its alt text loose in the document, which
 * ProseMirror refuses (the page crashed).
 */

export interface MarkdownImageOptions extends ImageOptions {
  /** Where the image loads from; the file keeps `src` as written. */
  resolveSrc?: (src: string) => string
}

export const MarkdownImage = Image.extend<MarkdownImageOptions>({
  addOptions() {
    return { ...this.parent!(), inline: true, resolveSrc: undefined }
  },
  renderHTML({ HTMLAttributes }) {
    const src: unknown = HTMLAttributes.src
    const shown = typeof src === 'string' && this.options.resolveSrc ? { src: this.options.resolveSrc(src) } : {}
    return ['img', mergeAttributes(this.options.HTMLAttributes, HTMLAttributes, shown)]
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
