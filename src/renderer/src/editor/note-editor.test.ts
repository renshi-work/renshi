import { describe, expect, it } from 'vitest'
import { getSchema } from '@tiptap/react'
import { Node } from '@tiptap/pm/model'
import { EditorState, Plugin, TextSelection, type Command, type Transaction } from '@tiptap/pm/state'
import { sinkListItem } from '@tiptap/pm/schema-list'
import { closeHistory, history, undo } from '@tiptap/pm/history'
import { StarterKit } from '@tiptap/starter-kit'
import { Table, TableCell, TableHeader, TableRow } from '@tiptap/extension-table'
import { MarkdownManager } from '@tiptap/markdown'
import { MarkdownParagraph } from './markdown-image'
import { enterInMarkdownCell, filterNoteBlocks, indentListItem, keepInListItem, slashCommandKey, slashItems, slashTableTr } from './note-editor'
import { cellAt, insertRow } from './note-table'
import { noteBlocks } from './note-schema'

const extensions = [StarterKit.configure({ paragraph: false }), MarkdownParagraph, Table, TableRow, TableHeader, TableCell]
const schema = getSchema(extensions)
const markdown = new MarkdownManager({ extensions, markedOptions: { gfm: true } })
const TABLE = 'Intro\n\n| A | B |\n| --- | --- |\n| a1 | b1 |\n| a2 | b2 |'

/** A state holding `md`, caret at the end of the textblock whose text is `at`; `slashOpen` fakes the "/" menu open. */
function stateOf(md: string, at: string, slashOpen: string | false = false): EditorState {
  const doc = Node.fromJSON(schema, markdown.parse(md))
  const plugins = [history(), ...(slashOpen ? [new Plugin({ key: slashCommandKey, state: { init: () => ({ active: true, query: slashOpen }), apply: (_, v) => v } })] : [])]
  let pos = -1
  doc.descendants((node, p) => {
    if (pos < 0 && node.isTextblock && node.textContent === at) pos = p + 1 + node.content.size
  })
  const state = EditorState.create({ doc, schema, plugins })
  return state.apply(state.tr.setSelection(TextSelection.create(doc, pos)))
}

const rows = (state: EditorState) => {
  let n = 0
  state.doc.descendants((node) => {
    if (node.type.name === 'tableRow') n++
  })
  return n
}

describe('the "/" menu', () => {
  it.each(['ta', 'grid', 'rows', 'columns'])('"%s" finds Table', (query) => {
    expect(filterNoteBlocks(query).map((b) => b.id)).toContain('table')
  })

  it('offers no to-do, code or table in an email, whose schema has none of them', () => {
    expect(filterNoteBlocks('', 'mail').map((b) => b.id)).toEqual(['text', 'h1', 'h2', 'h3', 'bullet', 'numbered', 'quote', 'divider'])
    expect(filterNoteBlocks('ta', 'mail')).toEqual([])
    const nodes = Object.keys(getSchema(noteBlocks('html', undefined, 'mail')).nodes)
    for (const name of ['codeBlock', 'taskList', 'taskItem', 'table']) expect(nodes).not.toContain(name)
    const marks = Object.keys(getSchema(noteBlocks('html', undefined, 'mail')).marks)
    expect(marks).toContain('textStyle')
    expect(marks).not.toContain('code')
  })

  it('lists the blocks outside a table and the table actions in a cell', () => {
    expect(slashItems(stateOf(TABLE, 'Intro'), '', 'json').map((i) => i.id)).toContain('table')
    const inCell = slashItems(stateOf(TABLE, 'b1'), '', 'json').map((i) => i.id)
    expect(inCell).toContain('row-below')
    expect(inCell).not.toContain('table')
    expect(slashItems(stateOf(TABLE, 'a1'), 'ins', 'markdown').map((i) => i.id)).toEqual(['row-above', 'row-below', 'col-left', 'col-right'])
  })

  it('a table action from "/" removes the typed text and adds the row, one step of undo', () => {
    let state = stateOf(TABLE, 'b1')
    state = state.apply(state.tr.insertText('/ins'))
    const from = state.selection.from - 4
    const tr = slashTableTr(state, { from, to: state.selection.from }, insertRow(cellAt(state)!, 'below'))!
    // As after a pause between typing and picking: the action starts its own step.
    const after = state.apply(closeHistory(tr))
    expect(rows(after)).toBe(4)
    expect(after.doc.textContent).not.toContain('/ins')
    let undone = after
    undo(after, (t) => {
      undone = after.apply(t)
    })
    expect(rows(undone)).toBe(3)
    expect(undone.doc.textContent).toContain('b1/ins')
  })
})

describe('Enter in a markdown cell', () => {
  it('goes to the cell below', () => {
    const state = stateOf(TABLE, 'b1')
    let next = state
    expect(enterInMarkdownCell(state, (tr) => (next = state.apply(tr)))).toBe(true)
    expect(cellAt(next)).toMatchObject({ row: 2, col: 1 })
  })

  it('is left to the "/" menu while it is open', () => {
    expect(enterInMarkdownCell(stateOf(TABLE, 'b1', 'ins'))).toBe(false)
  })

  it('goes to the cell below when the "/" menu matches nothing, never splitting the cell', () => {
    const state = stateOf(TABLE, 'b1', 'zzz')
    let next = state
    expect(enterInMarkdownCell(state, (tr) => (next = state.apply(tr)))).toBe(true)
    expect(cellAt(next)).toMatchObject({ row: 2, col: 1 })
    expect(rows(next)).toBe(3)
  })

  it('does nothing outside a table', () => {
    expect(enterInMarkdownCell(stateOf(TABLE, 'Intro'))).toBe(false)
  })
})

describe('Tab in a list', () => {
  const blocks = noteBlocks('markdown')
  const mdSchema = getSchema(blocks)
  const md = new MarkdownManager({ extensions: blocks, markedOptions: { gfm: true } })

  /** A state holding `text`, caret `offset` characters into the textblock starting with `at` (-1: its end). */
  function caretIn(text: string, at: string, offset = 0): EditorState {
    const doc = Node.fromJSON(mdSchema, md.parse(text))
    let pos = -1
    doc.descendants((node, p) => {
      if (pos < 0 && node.isTextblock && node.textContent.startsWith(at)) pos = p + 1 + (offset < 0 ? node.content.size : offset)
    })
    const state = EditorState.create({ doc, plugins: [history()] })
    return state.apply(state.tr.setSelection(TextSelection.create(doc, pos)))
  }
  /** What `command` did: its result, the transactions it dispatched and the state after them. */
  function run(command: Command, state: EditorState) {
    const trs: Transaction[] = []
    let next = state
    const ok = command(state, (tr) => {
      trs.push(tr)
      next = next.apply(tr)
    })
    return { ok, trs, next, written: md.serialize(next.doc.toJSON()).replace(/\u00a0/g, '') }
  }

  it.each([
    ['the first item of a list', 'Intro\n\n- **Request:** one\n- two', 'Request', 'Intro\n\n- \n  - **Request:** one\n- two'],
    ['the first item of a sub-list', '- a\n- b\n  - nested\n  - n2', 'nested', '- a\n- b\n  - \n    - nested\n  - n2'],
    ['the first item of a to-do list', '- [ ] t1\n- [ ] t2', 't1', '- [ ] \n  - [ ] t1\n- [ ] t2'],
    ['the first item of a numbered list', '1. one\n2. two', 'one', '1. \n   1. one\n2. two']
  ])('nests %s under a new empty item, caret kept, one step of undo', (_, text, at, after) => {
    for (const offset of [0, 2, -1]) {
      const state = caretIn(text, at, offset)
      const { ok, trs, next, written } = run(indentListItem, state)
      expect(ok).toBe(true)
      expect(trs).toHaveLength(1)
      expect(written).toBe(after)
      expect(next.selection.$from.parent.textContent.startsWith(at)).toBe(true)
      expect(next.selection.$from.parentOffset).toBe(offset < 0 ? next.selection.$from.parent.content.size : offset)
      expect(next.selection.$from.node(next.selection.$from.depth - 1).type.name).toMatch(/^(listItem|taskItem)$/)
      let undone = next
      undo(next, (tr) => (undone = next.apply(tr)))
      expect(undone.doc.eq(state.doc)).toBe(true)
    }
  })

  it('keeps the key in a list item it leaves as it is, so the caret stays in the document', () => {
    // An item the lists' own Tab could nest is theirs (they run first): here it only keeps the key.
    const { ok, trs } = run(indentListItem, caretIn('- a\n- b', 'b'))
    expect(ok).toBe(true)
    expect(trs).toEqual([])
  })

  it.each([
    ['a paragraph', 'Intro\n\n- a', 'Intro'],
    ['a heading', '# Title\n\n- a', 'Title'],
    ['a table cell', '| A | B |\n| --- | --- |\n| a1 | b1 |', 'b1']
  ])('leaves Tab and Shift+Tab alone in %s', (_, text, at) => {
    expect(indentListItem(caretIn(text, at))).toBe(false)
    expect(keepInListItem(caretIn(text, at))).toBe(false)
  })

  it('Shift+Tab keeps the key in a list item', () => {
    expect(keepInListItem(caretIn('- a\n  - b', 'b'))).toBe(true)
    expect(keepInListItem(caretIn('- [ ] t', 't'))).toBe(true)
  })

  it("a later item, caret at its start, still nests under the item above (the list's own Tab)", () => {
    const { ok, written } = run(sinkListItem(mdSchema.nodes.listItem), caretIn('- a\n- **Today:** b', 'Today'))
    expect(ok).toBe(true)
    expect(written).toBe('- a\n  - **Today:** b')
  })
})
