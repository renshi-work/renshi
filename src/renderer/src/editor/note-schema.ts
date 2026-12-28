import { Extension, type Extensions, type JSONContent } from '@tiptap/react'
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

/** U+00A0: written after the marker of an empty item holding a sub-list, it reads back as that empty item. */
const NO_BREAK_SPACE = ' '

/**
 * What an empty item with nothing under it is written with (TipTap's own, in a sub-list): alone on a list's last line a
 * no-break space reads as a paragraph after the list, and a bare `- ` as the text "- ". Read back as the empty item.
 */
const EMPTY_ITEM_TEXT = '&nbsp;'

/**
 * A list item as read: one whose first line, in the file, is only TipTap's `&nbsp;` is the empty one it stands for.
 * The source line, not the text read: an item saying "&nbsp;" is written `&amp;nbsp;` or `\&nbsp;`, read as the same text.
 */
function emptiedItem(item: JSONContent, raw: string | undefined): JSONContent {
  const line = raw?.split('\n')[0].replace(/^\s*\S+/, '').trim()
  const [first, ...rest] = item.content ?? []
  const only = first?.type === 'paragraph' && first.content?.length === 1 ? first.content[0] : null
  if (line !== EMPTY_ITEM_TEXT || only?.type !== 'text' || only.text !== EMPTY_ITEM_TEXT) return item
  return { ...item, content: [{ ...first, content: [] }, ...rest] }
}

/**
 * An empty item stays so in a markdown file (Tab on a list's first item makes one, holding a sub-list). TipTap wrote
 * `- ` at the top, read back as a paragraph "- ", and `- &nbsp;` in a sub-list, read back as the words "&nbsp;". One
 * holding a sub-list is now written with a no-break space after its marker, one without with `&nbsp;`, read as empty.
 */
const MarkdownListItem = ListItem.extend({
  parseMarkdown(token, helpers) {
    const item = this.parent!(token, helpers)
    return Array.isArray(item) ? item : emptiedItem(item, token.raw)
  },
  renderMarkdown(node, helpers, context) {
    const written = this.parent!(node, helpers, context)
    const [first, ...rest] = node.content ?? []
    if (first?.type !== 'paragraph' || first.content?.length) return written
    const end = written.indexOf('\n')
    const line = end < 0 ? written : written.slice(0, end)
    return `${line.replace(/\s*(&nbsp;)?\s*$/, '')} ${rest.length ? NO_BREAK_SPACE : EMPTY_ITEM_TEXT}${end < 0 ? '' : written.slice(end)}`
  }
})

/**
 * A numbered item whose first line is empty keeps its empty paragraph when read: TipTap's numbered list dropped it
 * (an item must start with one), leaving the item's sub-list in its place. Its `&nbsp;` is the empty item too.
 */
const MarkdownOrderedList = OrderedList.extend({
  parseMarkdown(token, helpers) {
    const list = this.parent!(token, helpers)
    if (Array.isArray(list)) return list
    list.content = (list.content ?? []).map((item, index) => {
      if (item.type !== 'listItem') return item
      const filled = item.content?.[0]?.type === 'paragraph' ? item : { ...item, content: [{ type: 'paragraph' }, ...(item.content ?? [])] }
      return emptiedItem(filled, token.items?.[index]?.raw)
    })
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
