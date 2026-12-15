import { describe, expect, it } from 'vitest'
import { getSchema } from '@tiptap/react'
import { Node } from '@tiptap/pm/model'
import { EditorState, TextSelection } from '@tiptap/pm/state'
import { CellSelection } from '@tiptap/pm/tables'
import { StarterKit } from '@tiptap/starter-kit'
import { Table, TableCell, TableHeader, TableRow } from '@tiptap/extension-table'
import { MarkdownManager } from '@tiptap/markdown'
import { MarkdownImage, MarkdownParagraph } from './markdown-image'
import {
  appendColumn,
  appendRow,
  canRun,
  cellAt,
  cellBelow,
  columnOfHandle,
  collapseCellSelectionAt,
  columnAlign,
  deleteColumn,
  deleteRow,
  filterTableActions,
  insertColumn,
  insertRow,
  moveColumn,
  moveRow,
  resetColumnWidth,
  selectRow,
  setColumnAlign,
  tableActions,
  tableCommand,
  toggleHeaderRow,
  type TableOp
} from './note-table'

const extensions = [StarterKit.configure({ paragraph: false }), MarkdownParagraph, Table, TableRow, TableHeader, TableCell, MarkdownImage]
const schema = getSchema(extensions)
const markdown = new MarkdownManager({ extensions, markedOptions: { gfm: true } })

const TABLE = '| A | B | C |\n| --- | --- | --- |\n| a1 | b1 | c1 |\n| a2 | b2 | c2 |'

/** A state holding `md` with the caret at the start of the cell whose text is `caret` (the first cell if none). */
function stateOf(md: string, caret?: string): EditorState {
  const doc = Node.fromJSON(schema, markdown.parse(md))
  let state = EditorState.create({ doc, schema })
  let at = -1
  doc.descendants((node, pos) => {
    if (at < 0 && node.type.spec.tableRole?.includes('cell') && (caret === undefined || node.textContent === caret)) at = pos + 2
  })
  if (at >= 0) state = state.apply(state.tr.setSelection(TextSelection.create(doc, at)))
  return state
}

/** The state after `op`, failing when it does not apply. */
function run(state: EditorState, op: TableOp): EditorState {
  let next = state
  const ok = tableCommand(op)(state, (tr) => {
    next = state.apply(tr)
  })
  expect(ok).toBe(true)
  return next
}

/** Rows of cell texts, a header cell written `#text`. */
function grid(state: EditorState): string[][] {
  const rows: string[][] = []
  state.doc.descendants((node) => {
    if (node.type.spec.tableRole === 'row') {
      const row: string[] = []
      node.forEach((cell) => row.push((cell.type.name === 'tableHeader' ? '#' : '') + cell.textContent))
      rows.push(row)
      return false
    }
    return true
  })
  return rows
}

const md = (state: EditorState) => markdown.serialize(state.doc.toJSON()).trim().replace(/ +/g, ' ')
const ref = (state: EditorState) => cellAt(state)!

describe('table commands', () => {
  it('finds the caret cell', () => {
    expect(cellAt(stateOf(TABLE, 'b2'))).toEqual({ table: 0, row: 2, col: 1 })
    expect(cellAt(stateOf('Text'))).toBeNull()
  })

  it('inserts a row below, caret in it, aligned like its columns', () => {
    let s = stateOf(TABLE.replace('| --- | --- | --- |', '| --- | :---: | --- |'), 'b1')
    s = run(s, insertRow(ref(s), 'below'))
    expect(grid(s)).toEqual([['#A', '#B', '#C'], ['a1', 'b1', 'c1'], ['', '', ''], ['a2', 'b2', 'c2']])
    expect(cellAt(s)).toEqual({ table: 0, row: 2, col: 1 })
    expect(s.doc.nodeAt(s.selection.$from.before(-1 + s.selection.$from.depth))?.attrs.align).toBe('center')
  })

  it('inserts above the header: the new first row is the header, the old one a body row', () => {
    let s = stateOf(TABLE, 'A')
    s = run(s, insertRow(ref(s), 'above'))
    expect(grid(s)[0]).toEqual(['#', '#', '#'])
    expect(grid(s)[1]).toEqual(['A', 'B', 'C'])
  })

  it('inserts a column left and right, caret in its first cell', () => {
    let s = stateOf(TABLE, 'b2')
    s = run(s, insertColumn(ref(s), 'left'))
    expect(grid(s)[0]).toEqual(['#A', '#', '#B', '#C'])
    expect(cellAt(s)).toEqual({ table: 0, row: 0, col: 1 })
    s = run(s, insertColumn({ table: 0, row: 0, col: 3 }, 'right'))
    expect(grid(s)[2]).toEqual(['a2', '', 'b2', 'c2', ''])
  })

  it('appends a row and a column', () => {
    let s = run(stateOf(TABLE), appendRow(0))
    expect(grid(s)).toHaveLength(4)
    expect(cellAt(s)).toEqual({ table: 0, row: 3, col: 0 })
    s = run(s, appendColumn(0))
    expect(grid(s)[0]).toHaveLength(4)
  })

  it('deletes a row and a column; the header row moves to the next row', () => {
    let s = stateOf(TABLE, 'A')
    s = run(s, deleteRow(ref(s)))
    expect(grid(s)).toEqual([['#a1', '#b1', '#c1'], ['a2', 'b2', 'c2']])
    s = run(s, deleteColumn({ table: 0, row: 0, col: 1 }))
    expect(md(s)).toBe('| a1 | c1 |\n| --- | --- |\n| a2 | c2 |')
  })

  it('deleting the only row or column deletes the table', () => {
    let s = stateOf('Before\n\n| A |\n| --- |\n| a |\n\nAfter', 'A')
    s = run(s, deleteColumn(ref(s)))
    expect(md(s)).toBe('Before\n\nAfter')
    s = stateOf('| A | B |\n| --- | --- |', 'A')
    s = run(s, deleteRow(ref(s)))
    expect(grid(s)).toEqual([])
  })

  it('moves rows, keeping the header on the first row', () => {
    let s = stateOf(TABLE)
    s = run(s, moveRow(0, 2, 1))
    expect(grid(s)).toEqual([['#A', '#B', '#C'], ['a2', 'b2', 'c2'], ['a1', 'b1', 'c1']])
    expect(s.selection).toBeInstanceOf(CellSelection)
    s = run(s, moveRow(0, 0, 2))
    expect(grid(s)).toEqual([['#a2', '#b2', '#c2'], ['a1', 'b1', 'c1'], ['A', 'B', 'C']])
    s = run(s, moveRow(0, 1, 0))
    expect(grid(s)[0]).toEqual(['#a1', '#b1', '#c1'])
    expect(grid(s)[1]).toEqual(['a2', 'b2', 'c2'])
  })

  it('moves a column with its alignment, in markdown too', () => {
    let s = stateOf(TABLE.replace('| --- | --- | --- |', '| --- | --- | ---: |'))
    s = run(s, moveColumn(0, 2, 0))
    expect(md(s)).toBe('| C | A | B |\n| ---: | --- | --- |\n| c1 | a1 | b1 |\n| c2 | a2 | b2 |')
    expect(s.selection).toBeInstanceOf(CellSelection)
  })

  it('does not move out of the table, onto itself or across merged cells', () => {
    const s = stateOf(TABLE)
    expect(canRun(s, moveRow(0, 0, -1))).toBe(false)
    expect(canRun(s, moveRow(0, 2, 3))).toBe(false)
    expect(canRun(s, moveColumn(0, 1, 1))).toBe(false)
    const cell = (text: string, attrs = {}) => ({ type: 'tableCell', attrs, content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] })
    const doc = Node.fromJSON(schema, {
      type: 'doc',
      content: [{ type: 'table', content: [{ type: 'tableRow', content: [cell('a', { colspan: 2 })] }, { type: 'tableRow', content: [cell('b'), cell('c')] }] }]
    })
    const merged = EditorState.create({ doc, schema })
    expect(canRun(merged, moveRow(0, 1, 2))).toBe(false)
  })

  it('aligns the whole column and writes it to markdown', () => {
    let s = stateOf(TABLE)
    s = run(s, setColumnAlign(0, 1, 'center'))
    expect(columnAlign(s.doc, 0, 1)).toBe('center')
    expect(md(s).split('\n')[1]).toBe('| --- | :---: | --- |')
    s = run(s, setColumnAlign(0, 1, null))
    expect(md(s).split('\n')[1]).toBe('| --- | --- | --- |')
  })

  it('toggles the header row', () => {
    let s = run(stateOf(TABLE), toggleHeaderRow(0))
    expect(grid(s)[0]).toEqual(['A', 'B', 'C'])
    s = run(s, toggleHeaderRow(0))
    expect(grid(s)[0]).toEqual(['#A', '#B', '#C'])
  })

  it('resets a column width only when it has one', () => {
    const s = stateOf(TABLE)
    expect(canRun(s, resetColumnWidth(0, 1))).toBe(false)
    const tr = s.tr
    s.doc.descendants((node, pos) => {
      if (node.type.name === 'tableCell' || node.type.name === 'tableHeader') tr.setNodeMarkup(pos, undefined, { ...node.attrs, colwidth: [120] })
    })
    let wide = s.apply(tr)
    wide = run(wide, resetColumnWidth(0, 1))
    const widths: unknown[] = []
    wide.doc.descendants((node) => {
      if (node.type.name === 'tableCell') widths.push(node.attrs.colwidth)
    })
    expect(widths).toEqual([[120], null, [120], [120], null, [120]])
  })

  it('resets the column whose right border is the handle cell', () => {
    const s = stateOf(TABLE)
    const tr = s.tr
    const cells: number[] = []
    s.doc.descendants((node, pos) => {
      if (node.type.spec.tableRole?.includes('cell')) {
        cells.push(pos)
        tr.setNodeMarkup(pos, undefined, { ...node.attrs, colwidth: [100] })
      }
    })
    const wide = s.apply(tr)
    // cells[4]: b1, the second column's cell in the first body row.
    expect(columnOfHandle(wide.doc, cells[4])).toEqual({ table: 0, col: 1 })
    const at = columnOfHandle(wide.doc, cells[4])!
    const reset = run(wide, resetColumnWidth(at.table, at.col))
    const widths: unknown[] = []
    reset.doc.descendants((node) => {
      if (node.type.spec.tableRole?.includes('cell')) widths.push(node.attrs.colwidth)
    })
    expect(widths).toEqual([[100], null, [100], [100], null, [100], [100], null, [100]])
    expect(columnOfHandle(wide.doc, -1)).toBeNull()
  })

  it('a click in a cell collapses a cell selection there', () => {
    const s = run(stateOf(TABLE), selectRow(0, 1))
    let b2 = -1
    s.doc.descendants((node, pos) => {
      if (node.type.spec.tableRole === 'cell' && node.textContent === 'b2') b2 = pos + 2
    })
    const next = run(s, collapseCellSelectionAt(b2))
    expect(next.selection).toBeInstanceOf(TextSelection)
    expect(cellAt(next)).toEqual({ table: 0, row: 2, col: 1 })
    expect(canRun(next, collapseCellSelectionAt(b2))).toBe(false)
  })

  it('Enter in a cell goes to the cell below, adding a row from the last one', () => {
    let s = stateOf(TABLE, 'b1')
    s = run(s, cellBelow(ref(s)))
    expect(cellAt(s)).toEqual({ table: 0, row: 2, col: 1 })
    s = run(s, cellBelow(ref(s)))
    expect(grid(s)).toHaveLength(4)
    expect(cellAt(s)).toEqual({ table: 0, row: 3, col: 1 })
  })
})

describe('table actions ("/" in a cell)', () => {
  const ids = (s: EditorState, mode: 'json' | 'markdown') => tableActions(s, mode).map((a) => a.id)

  it('lists what applies to the caret cell', () => {
    const first = ids(stateOf(TABLE, 'A'), 'json')
    expect(first).toContain('header-row')
    expect(first).not.toContain('row-up')
    expect(first).not.toContain('col-move-left')
    expect(ids(stateOf(TABLE, 'c2'), 'json')).not.toContain('row-down')
  })

  it('leaves the header row out in markdown', () => {
    expect(ids(stateOf(TABLE, 'A'), 'markdown')).not.toContain('header-row')
  })

  it('leaves out the current alignment', () => {
    const s = run(stateOf(TABLE, 'b1'), setColumnAlign(0, 1, 'right'))
    const actions = ids(stateOf(md(s), 'b1'), 'markdown')
    expect(actions).toContain('align-left')
    expect(actions).not.toContain('align-right')
    expect(ids(stateOf(TABLE, 'b1'), 'markdown')).not.toContain('align-left')
  })

  it('is empty outside a table and filters by words', () => {
    expect(tableActions(stateOf('Text'), 'json')).toEqual([])
    const actions = tableActions(stateOf(TABLE, 'b1'), 'json')
    expect(filterTableActions(actions, 'del').map((a) => a.id)).toEqual(['delete-row', 'delete-column', 'delete-table'])
    expect(filterTableActions(actions, 'add').map((a) => a.id)).toEqual(['row-above', 'row-below', 'col-left', 'col-right'])
  })
})
