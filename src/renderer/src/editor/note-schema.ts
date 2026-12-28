import { Extension, type Extensions } from '@tiptap/react'
import { Code } from '@tiptap/extension-code'
import { CodeBlock } from '@tiptap/extension-code-block'
import { ListItem, OrderedList, TaskItem, TaskList } from '@tiptap/extension-list'
import { Table, TableCell, TableHeader, TableRow } from '@tiptap/extension-table'
import { Markdown } from '@tiptap/markdown'
import { DOMParser, type ParseOptions } from '@tiptap/pm/model'
import { Plugin } from '@tiptap/pm/state'
import { StarterKit } from '@tiptap/starter-kit'
import { Color, FontSize, TextStyle } from '@tiptap/extension-text-style'
import { MarkdownImage, MarkdownParagraph } from './markdown-image'
import { MarkdownLink } from './markdown-link'
import type { ResolveSrc } from './media-view'
import { SignatureBlock } from './signature-block'
import { signatureBlocks, SignatureParagraph } from './signature-schema'

/**
 * StarterKit's code block, whole in markdown: TipTap dropped one whose fence is indented (in a numbered list), and wrote
 * code holding a fence of its own between fences as short, which end at the first.
 */
const MarkdownCodeBlock = CodeBlock.extend({
  parseMarkdown(token, helpers) {
    return this.parent!({ ...token, raw: token.raw?.trimStart() }, helpers)
  },
  renderMarkdown(node, helpers) {
    const code = node.content ? helpers.renderChildren(node.content) : ''
    const fence = '`'.repeat(Math.max(3, ...(code.match(/`{3,}/g) ?? []).map((run) => run.length + 1)))
    return `${fence}${(node.attrs?.language as string | null) ?? ''}\n${code}\n${fence}`
  }
})

/** U+00A0: written after an empty item's marker, it reads back as an empty item, where a bare marker does not. */
const NO_BREAK_SPACE = '\u00a0'

/**
 * An item whose first line is empty and holds a sub-list (Tab on a list's first item makes one) stays so in a markdown
 * file: TipTap wrote `- ` at the top (read back as a paragraph "- ") and `- &nbsp;` in a sub-list (read back as the
 * words "&nbsp;"). The marker followed by a no-break space reads back as the empty item, in both.
 */
const MarkdownListItem = ListItem.extend({
  renderMarkdown(node, helpers, context) {
    const written = this.parent!(node, helpers, context)
    const [first, ...rest] = node.content ?? []
    if (first?.type !== 'paragraph' || first.content?.length || !rest.length) return written
    const end = written.indexOf('\n')
    const line = end < 0 ? written : written.slice(0, end)
    return `${line.replace(/\s*(&nbsp;)?\s*$/, '')} ${NO_BREAK_SPACE}${end < 0 ? '' : written.slice(end)}`
  }
})

/**
 * A numbered item whose first line is empty keeps its empty paragraph when read: TipTap's numbered list dropped it
 * (an item must start with one), leaving the item's sub-list in its place.
 */
const MarkdownOrderedList = OrderedList.extend({
  parseMarkdown(token, helpers) {
    const list = this.parent!(token, helpers)
    if (Array.isArray(list)) return list
    for (const item of list.content ?? []) {
      if (item.type === 'listItem' && item.content?.[0]?.type !== 'paragraph') item.content = [{ type: 'paragraph' }, ...(item.content ?? [])]
    }
    return list
  }
})

/** Code that can be bold or a link too, as in markdown: TipTap's took those off as soon as its paragraph was typed in. */
const MarkdownCode = Code.extend({ excludes: '' })

/** Reads the page's own text, keeping its line breaks. */
class LinesParser extends DOMParser {
  parse(dom: Node, options: ParseOptions = {}) {
    return super.parse(dom, { ...options, preserveWhitespace: options.preserveWhitespace && 'full' })
  }
  parseSlice(dom: Node, options: ParseOptions = {}) {
    return super.parseSlice(dom, { ...options, preserveWhitespace: options.preserveWhitespace && 'full' })
  }
}

/**
 * A paragraph wrapped over several lines stays so when it is typed in. ProseMirror reads what was typed back from the
 * page, and made each of the paragraph's line breaks a hard one (two spaces at the end of every line).
 */
const SoftLineBreaks = Extension.create({
  name: 'softLineBreaks',
  addProseMirrorPlugins() {
    const { schema } = this.editor
    return [new Plugin({ props: { domParser: new LinesParser(schema, DOMParser.fromSchema(schema).rules) } })]
  }
})

/**
 * What an editor is for: a note or document (`notes`), an email (`mail`: no code, table or to-do; size and colour; its
 * signature as one block), or an email signature (`signature`: mail's marks, with the tables, styles and sized pictures
 * a pasted signature carries: signature-schema.ts).
 */
export type NoteMode = 'notes' | 'mail' | 'signature'

/** Whether a mode writes an email's text (mail's marks, no code or to-do; ⇧⌘V pastes plain text). */
export const isEmailMode = (mode: NoteMode) => mode === 'mail' || mode === 'signature'

/** The blocks and marks of NoteEditor: what a note's JSON, a markdown file and an app's HTML can hold. */
export function noteBlocks(contentType: 'json' | 'markdown' | 'html', imageSrc?: ResolveSrc, mode: NoteMode = 'notes'): Extensions {
  const markdown = contentType === 'markdown'
  const mail = isEmailMode(mode)
  return [
    StarterKit.configure({
      paragraph: false,
      codeBlock: false,
      ...((markdown || mail) && { code: false }),
      // All of markdown's, though the "/" menu and the shortcuts shown offer three.
      heading: { levels: [1, 2, 3, 4, 5, 6] },
      link: false,
      listItem: false,
      orderedList: false,
      dropcursor: { width: 2, class: 'note-dropcursor' },
      // Nothing is written after an email's signature.
      ...(mode === 'mail' && { trailingNode: { notAfter: ['paragraph', 'signatureBlock'] } })
    }),
    MarkdownListItem,
    MarkdownOrderedList,
    MarkdownLink.configure({ openOnClick: false, autolink: true, defaultProtocol: 'https' }),
    mode === 'signature' ? SignatureParagraph : MarkdownParagraph,
    ...(mode === 'signature' ? signatureBlocks() : []),
    ...(mode === 'mail' && contentType === 'html' ? [SignatureBlock.configure({ resolveSrc: imageSrc })] : []),
    ...(mail
      ? // An email's text: its size and colour as inline styles (`<span style>`), which every mail reader shows.
        [TextStyle, Color, FontSize]
      : [
          MarkdownCodeBlock,
          TaskList,
          TaskItem.configure({ nested: true }),
          // Widths only where they are kept (a note's JSON, an app's HTML), never in a markdown file. The last column
          // takes what is left, so a table never grows past the page.
          Table.configure({ resizable: !markdown, lastColumnResizable: false }),
          TableRow,
          TableHeader,
          TableCell
        ]),
    ...(markdown ? [MarkdownCode, SoftLineBreaks, Markdown.configure({ markedOptions: { gfm: true } })] : []),
    ...(contentType === 'json' ? [] : [MarkdownImage.configure({ resolveSrc: imageSrc })])
  ]
}
