import { describe, expect, it } from 'vitest'
import { getSchema } from '@tiptap/react'
import { Node } from '@tiptap/pm/model'
import { EditorState, Plugin, TextSelection } from '@tiptap/pm/state'
import { closeHistory, history, undo } from '@tiptap/pm/history'
import { StarterKit } from '@tiptap/starter-kit'
import { Table, TableCell, TableHeader, TableRow } from '@tiptap/extension-table'
import { MarkdownManager } from '@tiptap/markdown'
import { MarkdownParagraph } from './markdown-image'
import { enterInMarkdownCell, filterNoteBlocks, slashCommandKey, slashItems, slashTableTr } from './note-editor'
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
