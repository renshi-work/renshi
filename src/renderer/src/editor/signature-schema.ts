import { Extension, Node, type Extensions } from '@tiptap/react'
import { Table, TableCell, TableHeader, TableRow } from '@tiptap/extension-table'
import { BLOCK_TAGS, cleanStyle } from './html-tree'
import { MarkdownParagraph } from './markdown-image'

/*
 * `mode: 'signature'` (`docs/architecture/mail-signatures-plan.md`): an email signature as Gmail, Outlook or a generator
 * writes one, editable in place. Mail's marks, plus what the cleaner keeps (`signature.ts` of Mail): tables with their
 * layout attributes, `style` on blocks, spans, links and pictures, a styled `<div>` holding blocks, and a line as a
 * `<div>` (mail programs' lines) where an email's text would have a `<p>`. A caret sits in a cell; Tab goes to the next.
 */

/** A block's style, reduced to what a signature keeps. `without`: properties another attribute of the node holds. */
const styleAttribute = (without: string[] = []) => ({
  default: null,
  parseHTML: (element: HTMLElement) => cleanStyle(element.getAttribute('style'), without) || null,
  renderHTML: (attrs: Record<string, unknown>) => (attrs.style ? { style: attrs.style } : {})
})

/** An attribute kept as written. */
const plainAttribute = (name: string) => ({
  default: null,
  parseHTML: (element: HTMLElement) => element.getAttribute(name)?.trim() || null,
  renderHTML: (attrs: Record<string, unknown>) => (attrs[name] ? { [name]: attrs[name] } : {})
})

/** Whether an element holds blocks (then a `<div>` is a box of blocks, else a line). */
const holdsBlocks = (element: HTMLElement) => [...element.children].some((child) => BLOCK_TAGS.has(child.localName))

/**
 * A line: a paragraph written `<div>` unless it was read from a `<p>` (`tag`), so a signature's lines stay its own and
 * what is typed in it is mail programs' line, as text in a cell is. The default block of a signature.
 */
export const SignatureParagraph = MarkdownParagraph.extend({
  addAttributes() {
    return { ...this.parent?.(), tag: { default: 'div', rendered: false, parseHTML: (element: HTMLElement) => (element.localName === 'p' ? 'p' : 'div') } }
  },
  parseHTML() {
    return [{ tag: 'p' }, { tag: 'div', getAttrs: (element: HTMLElement) => (holdsBlocks(element) ? false : null) }]
  },
  renderHTML({ node, HTMLAttributes }) {
    return [node.attrs.tag === 'p' ? 'p' : 'div', HTMLAttributes, 0]
  }
})

/** A `<div>` holding blocks: a box with its own style (a signature's column, its border). */
export const SignatureBox = Node.create({
  name: 'signatureBox',
  group: 'block',
  content: 'block+',
  parseHTML() {
    return [{ tag: 'div', getAttrs: (element: HTMLElement) => (holdsBlocks(element) ? null : false) }]
  },
  renderHTML({ HTMLAttributes }) {
    return ['div', HTMLAttributes, 0]
  }
})

/** A layout table as written: no column group nor width of the editor's own, its attributes as they came. */
const SignatureTable = Table.extend({
  renderHTML({ HTMLAttributes }) {
    return ['table', HTMLAttributes, ['tbody', 0]]
  }
}).configure({ resizable: false, View: null, allowTableNodeSelection: false })

const span = (name: string) => ({
  default: 1,
  parseHTML: (element: HTMLElement) => Math.max(1, Math.min(1000, Number(element.getAttribute(name)) || 1)),
  renderHTML: (attrs: Record<string, unknown>) => ((attrs[name] as number) > 1 ? { [name]: attrs[name] } : {})
})
/** A cell's spans (prosemirror-tables needs them, and `colwidth`, never written); its alignment is `align` as written. */
const cellAttributes = () => ({ colspan: span('colspan'), rowspan: span('rowspan'), colwidth: { default: null, rendered: false, parseHTML: () => null } })
const SignatureCell = TableCell.extend({ addAttributes: cellAttributes })
const SignatureHeader = TableHeader.extend({ addAttributes: cellAttributes })

const BLOCKS = ['paragraph', 'heading', 'blockquote', 'bulletList', 'orderedList', 'listItem', 'horizontalRule', 'signatureBox']
const TABLE_PARTS = ['table', 'tableRow', 'tableCell', 'tableHeader']

/** What each node and mark keeps of the cleaner's attributes: `style` everywhere, a table's layout attributes. */
const SignatureAttributes = Extension.create({
  name: 'signatureAttributes',
  addGlobalAttributes: () => [
    { types: [...BLOCKS, ...TABLE_PARTS], attributes: { style: styleAttribute(), align: plainAttribute('align'), dir: plainAttribute('dir'), title: plainAttribute('title') } },
    {
      types: TABLE_PARTS,
      attributes: Object.fromEntries(['width', 'height', 'valign', 'bgcolor', 'border', 'cellpadding', 'cellspacing'].map((name) => [name, plainAttribute(name)]))
    },
    { types: ['link'], attributes: { style: styleAttribute() } },
    // A span's colour and size are `Color`'s and `FontSize`'s (the formatting row's); the rest of its style stays.
    { types: ['textStyle'], attributes: { style: styleAttribute(['color', 'font-size']) } }
  ]
})

/** The nodes a signature adds to mail's (its paragraph is `SignatureParagraph`, in `noteBlocks`). */
export const signatureBlocks = (): Extensions => [SignatureBox, SignatureTable, TableRow, SignatureHeader, SignatureCell, SignatureAttributes]
