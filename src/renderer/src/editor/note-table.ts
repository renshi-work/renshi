import { Fragment, type Node as PmNode } from '@tiptap/pm/model'
import { TextSelection, type Command, type EditorState, type Transaction } from '@tiptap/pm/state'
import type { EditorView } from '@tiptap/pm/view'
import { CellSelection, TableMap, addColumn, columnResizingPluginKey, addRow, cellAround, removeColumn, removeRow, rowIsHeader, tableNodeTypes, type TableRect } from '@tiptap/pm/tables'
import {
  ArrowDownIcon,
  ArrowLeftIcon,
  ArrowRightIcon,
  ArrowUpIcon,
  MoveDownIcon,
  MoveLeftIcon,
  MoveRightIcon,
  MoveUpIcon,
  PanelTopIcon,
  TextAlignCenterIcon,
  TextAlignEndIcon,
  TextAlignStartIcon,
  Trash2Icon,
  type LucideIcon
} from 'lucide-react'

/**
 * Table editing for NoteEditor: every action is one `TableOp` on a transaction, so the grip menus, the "/" list and the
 * keys each make one step of undo, and a dry run on a throwaway transaction says whether it applies. Rows and columns
 * are addressed by their table's position and their index, which stay valid while the text inside cells changes.
 */

export type ColumnAlign = 'left' | 'center' | 'right'
/** NoteEditor's content type: markdown (artifacts) cannot keep a header-less table or column widths. */
export type TableMode = 'json' | 'markdown'

/** A change to a table, applied to `tr`; false (and `tr` untouched) when it does not apply. */
export type TableOp = (tr: Transaction) => boolean

/** A cell by its table's position (before the table node), its row and its column. */
export interface CellRef {
  table: number
  row: number
  col: number
}

interface TableAt {
  pos: number
  start: number
  node: PmNode
  map: TableMap
}

function tableAt(doc: PmNode, pos: number): TableAt | null {
  const node = pos >= 0 && pos < doc.content.size ? doc.nodeAt(pos) : null
  if (!node || node.type.spec.tableRole !== 'table') return null
  return { pos, start: pos + 1, node, map: TableMap.get(node) }
}

const rectOf = (t: TableAt): TableRect => ({ left: 0, top: 0, right: t.map.width, bottom: t.map.height, tableStart: t.start, map: t.map, table: t.node })

/** The cell holding the caret (the head of a cell selection), or null outside tables. */
export function cellAt(state: EditorState): CellRef | null {
  const sel = state.selection
  const $cell = sel instanceof CellSelection ? sel.$headCell : cellAround(sel.$head)
  if (!$cell) return null
  const start = $cell.start(-1)
  const rect = TableMap.get($cell.node(-1)).findCell($cell.pos - start)
  return { table: start - 1, row: rect.top, col: rect.left }
}

/** The table's size, or null when there is no table at `pos`. */
export function tableSize(doc: PmNode, pos: number): { rows: number; cols: number } | null {
  const t = tableAt(doc, pos)
  return t && { rows: t.map.height, cols: t.map.width }
}

const hasMergedCells = (t: TableAt) => {
  let merged = false
  t.node.descendants((cell) => {
    if ((cell.attrs.colspan as number) > 1 || (cell.attrs.rowspan as number) > 1) merged = true
    return !merged && cell.type.spec.tableRole === 'row'
  })
  return merged
}

/** Positions (in the document) of the distinct cells of a column. */
function columnCells(t: TableAt, col: number): number[] {
  const seen = new Set<number>()
  for (let row = 0; row < t.map.height; row++) seen.add(t.map.map[row * t.map.width + col])
  return [...seen].map((p) => t.start + p)
}

/** The table's header row is its first row made only of header cells. */
export const hasHeaderRow = (doc: PmNode, pos: number) => {
  const t = tableAt(doc, pos)
  return !!t && rowIsHeader(t.map, t.node, 0)
}

/**
 * The header is always the first row: when the table had one, row 0 becomes header cells and any other row made
 * only of header cells becomes ordinary (a moved or inserted header). Rows with one header cell (a header column) stay.
 */
function fixHeaderRow(tr: Transaction, pos: number, hadHeader: boolean) {
  const t = tableAt(tr.doc, pos)
  if (!t || !hadHeader) return
  const types = tableNodeTypes(t.node.type.schema)
  t.node.forEach((row, rowOffset, index) => {
    let allHeader = row.childCount > 0
    row.forEach((cell) => {
      if (cell.type !== types.header_cell) allHeader = false
    })
    if (index > 0 && !allHeader) return
    const type = index === 0 ? types.header_cell : types.cell
    row.forEach((cell, cellOffset) => {
      if (cell.type !== type) tr.setNodeMarkup(t.start + rowOffset + 1 + cellOffset, type, cell.attrs, cell.marks)
    })
  })
}

/** Puts the caret at the start of a cell (clamped to the table). */
function caretIn(tr: Transaction, pos: number, row: number, col: number) {
  const t = tableAt(tr.doc, pos)
  if (!t) return
  const r = Math.max(0, Math.min(row, t.map.height - 1))
  const c = Math.max(0, Math.min(col, t.map.width - 1))
  tr.setSelection(TextSelection.near(tr.doc.resolve(t.start + t.map.positionAt(r, c, t.node) + 1)))
}

/** Each column's alignment: its first cell that has one (what GFM keeps, one per column). */
function columnAligns(t: TableAt): (ColumnAlign | null)[] {
  return Array.from({ length: t.map.width }, (_, col) => {
    for (const p of columnCells(t, col)) {
      const align = t.node.nodeAt(p - t.start)?.attrs.align as ColumnAlign | null | undefined
      if (align) return align
    }
    return null
  })
}

/** Inserts an empty row above or below `ref`'s row, aligned like its columns, caret in it under `ref`. */
export const insertRow =
  (ref: CellRef, side: 'above' | 'below'): TableOp =>
  (tr) => {
    const t = tableAt(tr.doc, ref.table)
    if (!t || ref.row < 0 || ref.row >= t.map.height) return false
    const hadHeader = rowIsHeader(t.map, t.node, 0)
    const aligns = columnAligns(t)
    const at = side === 'above' ? ref.row : ref.row + 1
    addRow(tr, rectOf(t), at)
    const after = tableAt(tr.doc, ref.table)
    if (after) {
      aligns.forEach((align, col) => {
        const p = after.start + after.map.positionAt(at, col, after.node)
        const cell = tr.doc.nodeAt(p)
        if (cell && align && cell.attrs.align !== align) tr.setNodeMarkup(p, undefined, { ...cell.attrs, align })
      })
    }
    fixHeaderRow(tr, ref.table, hadHeader)
    caretIn(tr, ref.table, at, ref.col)
    return true
  }

/** Inserts an empty column left or right of `ref`'s column, caret in its first cell. */
export const insertColumn =
  (ref: CellRef, side: 'left' | 'right'): TableOp =>
  (tr) => {
    const t = tableAt(tr.doc, ref.table)
    if (!t || ref.col < 0 || ref.col >= t.map.width) return false
    const at = side === 'left' ? ref.col : ref.col + 1
    addColumn(tr, rectOf(t), at)
    caretIn(tr, ref.table, 0, at)
    return true
  }

/** A row at the end (the add-row bar), caret in its first cell. */
export const appendRow =
  (table: number): TableOp =>
  (tr) => {
    const size = tableSize(tr.doc, table)
    return !!size && insertRow({ table, row: size.rows - 1, col: 0 }, 'below')(tr)
  }

/** A column at the end (the add-column bar), caret in its first cell. */
export const appendColumn =
  (table: number): TableOp =>
  (tr) => {
    const size = tableSize(tr.doc, table)
    return !!size && insertColumn({ table, row: 0, col: size.cols - 1 }, 'right')(tr)
  }

function deleteWholeTable(tr: Transaction, t: TableAt) {
  tr.delete(t.pos, t.pos + t.node.nodeSize)
  tr.setSelection(TextSelection.near(tr.doc.resolve(Math.min(t.pos, tr.doc.content.size))))
}

/** Deletes `ref`'s row; the only row takes the table with it. */
export const deleteRow =
  (ref: CellRef): TableOp =>
  (tr) => {
    const t = tableAt(tr.doc, ref.table)
    if (!t || ref.row < 0 || ref.row >= t.map.height) return false
    if (t.map.height === 1) {
      deleteWholeTable(tr, t)
      return true
    }
    const hadHeader = rowIsHeader(t.map, t.node, 0)
    removeRow(tr, rectOf(t), ref.row)
    fixHeaderRow(tr, ref.table, hadHeader)
    caretIn(tr, ref.table, ref.row, ref.col)
    return true
  }

/** Deletes `ref`'s column; the only column takes the table with it. */
export const deleteColumn =
  (ref: CellRef): TableOp =>
  (tr) => {
    const t = tableAt(tr.doc, ref.table)
    if (!t || ref.col < 0 || ref.col >= t.map.width) return false
    if (t.map.width === 1) {
      deleteWholeTable(tr, t)
      return true
    }
    removeColumn(tr, rectOf(t), ref.col)
    caretIn(tr, ref.table, ref.row, ref.col)
    return true
  }

export const deleteTable =
  (table: number): TableOp =>
  (tr) => {
    const t = tableAt(tr.doc, table)
    if (!t) return false
    deleteWholeTable(tr, t)
    return true
  }

/** Selects a whole row (a cell selection, as a click on its grip does). */
export const selectRow =
  (table: number, row: number): TableOp =>
  (tr) => {
    const t = tableAt(tr.doc, table)
    if (!t || row < 0 || row >= t.map.height) return false
    tr.setSelection(CellSelection.rowSelection(tr.doc.resolve(t.start + t.map.positionAt(row, 0, t.node))))
    return true
  }

export const selectColumn =
  (table: number, col: number): TableOp =>
  (tr) => {
    const t = tableAt(tr.doc, table)
    if (!t || col < 0 || col >= t.map.width) return false
    tr.setSelection(CellSelection.colSelection(tr.doc.resolve(t.start + t.map.positionAt(0, col, t.node))))
    return true
  }

/**
 * Moves a row to another index (the others shift), keeping it selected. Not in a table with merged cells, where a
 * row does not stand alone.
 */
export const moveRow =
  (table: number, from: number, to: number): TableOp =>
  (tr) => {
    const t = tableAt(tr.doc, table)
    if (!t || from === to || from < 0 || to < 0 || from >= t.map.height || to >= t.map.height || hasMergedCells(t)) return false
    const hadHeader = rowIsHeader(t.map, t.node, 0)
    const rows: PmNode[] = []
    t.node.forEach((row) => rows.push(row))
    const [moved] = rows.splice(from, 1)
    rows.splice(to, 0, moved)
    tr.replaceWith(t.pos, t.pos + t.node.nodeSize, t.node.copy(Fragment.from(rows)))
    fixHeaderRow(tr, table, hadHeader)
    selectRow(table, to)(tr)
    return true
  }

/** Moves a column to another index, keeping it selected; not across merged cells. */
export const moveColumn =
  (table: number, from: number, to: number): TableOp =>
  (tr) => {
    const t = tableAt(tr.doc, table)
    if (!t || from === to || from < 0 || to < 0 || from >= t.map.width || to >= t.map.width || hasMergedCells(t)) return false
    const rows: PmNode[] = []
    t.node.forEach((row) => {
      const cells: PmNode[] = []
      row.forEach((cell) => cells.push(cell))
      const [moved] = cells.splice(from, 1)
      cells.splice(to, 0, moved)
      rows.push(row.copy(Fragment.from(cells)))
    })
    tr.replaceWith(t.pos, t.pos + t.node.nodeSize, t.node.copy(Fragment.from(rows)))
    selectColumn(table, to)(tr)
    return true
  }

/** The column's alignment (its first cell that has one), as GFM keeps it. */
export function columnAlign(doc: PmNode, table: number, col: number): ColumnAlign | null {
  const t = tableAt(doc, table)
  return t && col >= 0 && col < t.map.width ? columnAligns(t)[col] : null
}

/** Aligns every cell of a column, header included (null: back to the default). */
export const setColumnAlign =
  (table: number, col: number, align: ColumnAlign | null): TableOp =>
  (tr) => {
    const t = tableAt(tr.doc, table)
    if (!t || col < 0 || col >= t.map.width) return false
    for (const p of columnCells(t, col)) {
      const cell = tr.doc.nodeAt(p)
      if (cell && cell.attrs.align !== align) tr.setNodeMarkup(p, undefined, { ...cell.attrs, align })
    }
    return true
  }

/** Turns the first row into header cells or back (Notes only: a markdown table always has its header). */
export const toggleHeaderRow =
  (table: number): TableOp =>
  (tr) => {
    const t = tableAt(tr.doc, table)
    if (!t) return false
    const types = tableNodeTypes(t.node.type.schema)
    const type = rowIsHeader(t.map, t.node, 0) ? types.cell : types.header_cell
    const row = t.node.child(0)
    row.forEach((cell, offset) => {
      if (cell.type !== type) tr.setNodeMarkup(t.start + 1 + offset, type, cell.attrs, cell.marks)
    })
    return true
  }

/** Forgets a column's width (a double-click on its border); false when it has none. */
export const resetColumnWidth =
  (table: number, col: number): TableOp =>
  (tr) => {
    const t = tableAt(tr.doc, table)
    if (!t || col < 0 || col >= t.map.width) return false
    let changed = false
    for (const p of columnCells(t, col)) {
      const cell = tr.doc.nodeAt(p)
      const widths = cell?.attrs.colwidth as (number | null)[] | null
      if (!cell || !widths) continue
      const index = col - t.map.findCell(p - t.start).left
      if (!widths[index]) continue
      const next = widths.map((w, i) => (i === index ? 0 : w))
      tr.setNodeMarkup(p, undefined, { ...cell.attrs, colwidth: next.some((w) => w) ? next : null })
      changed = true
    }
    return changed
  }

/** Enter in a markdown cell: the cell below, after adding a row when the caret is in the last one. */
export const cellBelow =
  (ref: CellRef): TableOp =>
  (tr) => {
    const size = tableSize(tr.doc, ref.table)
    if (!size) return false
    if (ref.row === size.rows - 1) return insertRow(ref, 'below')(tr)
    caretIn(tr, ref.table, ref.row + 1, ref.col)
    return true
  }

/** A `TableOp` as a ProseMirror command (its dry run, without `dispatch`, applies it to a throwaway transaction). */
export const tableCommand =
  (op: TableOp): Command =>
  (state, dispatch) => {
    const tr = state.tr
    if (!op(tr)) return false
    dispatch?.(tr.scrollIntoView())
    return true
  }

/** Whether an action applies now. */
export const canRun = (state: EditorState, op: TableOp) => op(state.tr)

/** An action on the caret's row, column or table, for the "/" list typed in a cell. */
export interface TableAction {
  id: string
  title: string
  icon: LucideIcon
  keywords: string[]
  op: TableOp
  destructive?: boolean
}

/** What can be done from the caret's cell, in menu order, leaving out what does not apply (or the file cannot keep). */
export function tableActions(state: EditorState, mode: TableMode): TableAction[] {
  const ref = cellAt(state)
  if (!ref) return []
  const { table, row, col } = ref
  const aligns: [ColumnAlign, string, LucideIcon][] = [
    ['left', 'Align left', TextAlignStartIcon],
    ['center', 'Align center', TextAlignCenterIcon],
    ['right', 'Align right', TextAlignEndIcon]
  ]
  const current = columnAlign(state.doc, table, col) ?? 'left'
  const header = hasHeaderRow(state.doc, table)
  const all: (TableAction | false)[] = [
    { id: 'row-above', title: 'Insert row above', icon: ArrowUpIcon, keywords: ['add'], op: insertRow(ref, 'above') },
    { id: 'row-below', title: 'Insert row below', icon: ArrowDownIcon, keywords: ['add'], op: insertRow(ref, 'below') },
    { id: 'col-left', title: 'Insert column left', icon: ArrowLeftIcon, keywords: ['add'], op: insertColumn(ref, 'left') },
    { id: 'col-right', title: 'Insert column right', icon: ArrowRightIcon, keywords: ['add'], op: insertColumn(ref, 'right') },
    { id: 'row-up', title: 'Move row up', icon: MoveUpIcon, keywords: [], op: moveRow(table, row, row - 1) },
    { id: 'row-down', title: 'Move row down', icon: MoveDownIcon, keywords: [], op: moveRow(table, row, row + 1) },
    { id: 'col-move-left', title: 'Move column left', icon: MoveLeftIcon, keywords: [], op: moveColumn(table, col, col - 1) },
    { id: 'col-move-right', title: 'Move column right', icon: MoveRightIcon, keywords: [], op: moveColumn(table, col, col + 1) },
    ...aligns.map(([align, title, icon]): TableAction | false => align !== current && { id: `align-${align}`, title, icon, keywords: ['alignment'], op: setColumnAlign(table, col, align === 'left' ? null : align) }),
    mode === 'json' && { id: 'header-row', title: header ? 'Remove header row' : 'Header row', icon: PanelTopIcon, keywords: ['heading', 'title'], op: toggleHeaderRow(table) },
    { id: 'delete-row', title: 'Delete row', icon: Trash2Icon, keywords: ['remove'], op: deleteRow(ref), destructive: true },
    { id: 'delete-column', title: 'Delete column', icon: Trash2Icon, keywords: ['remove'], op: deleteColumn(ref), destructive: true },
    { id: 'delete-table', title: 'Delete table', icon: Trash2Icon, keywords: ['remove'], op: deleteTable(table), destructive: true }
  ]
  return all.filter((a): a is TableAction => !!a && canRun(state, a.op))
}

/** The actions matching what was typed after "/", titles first, then other words. */
export function filterTableActions(actions: TableAction[], query: string): TableAction[] {
  const q = query.trim().toLowerCase()
  if (!q) return actions
  const byTitle = actions.filter((a) => a.title.toLowerCase().split(' ').some((w) => w.startsWith(q)) || a.title.toLowerCase().startsWith(q))
  const byKeyword = actions.filter((a) => !byTitle.includes(a) && a.keywords.some((k) => k.startsWith(q)))
  return [...byTitle, ...byKeyword]
}

/** The column whose right border belongs to the cell at `cellPos` (a resize handle's cell), or null. */
export function columnOfHandle(doc: PmNode, cellPos: number): { table: number; col: number } | null {
  const $cell = cellPos >= 0 && cellPos < doc.content.size ? cellAround(doc.resolve(cellPos + 1)) : null
  if (!$cell) return null
  const start = $cell.start(-1)
  return { table: start - 1, col: TableMap.get($cell.node(-1)).findCell($cell.pos - start).right - 1 }
}

/**
 * A double-click on a column's border forgets its width. The border is prosemirror-tables' active resize handle (the
 * handle itself takes no pointer events, so the click lands on the cell). TipTap's TableView then sets a `min-width`
 * on the column but leaves its old `width`, so that goes here.
 */
export function resetColumnWidthAtHandle(view: EditorView): boolean {
  const handle = (columnResizingPluginKey.getState(view.state) as { activeHandle?: number } | undefined)?.activeHandle ?? -1
  const at = columnOfHandle(view.state.doc, handle)
  if (!at || !tableCommand(resetColumnWidth(at.table, at.col))(view.state, view.dispatch)) return false
  const col = (view.nodeDOM(at.table) as HTMLElement | null)?.querySelectorAll('col')[at.col]
  col?.style.removeProperty('width')
  return true
}

/** Puts the caret at `pos` when cells are selected and `pos` is in a cell; false otherwise. */
export const collapseCellSelectionAt =
  (pos: number): TableOp =>
  (tr) => {
    if (!(tr.selection instanceof CellSelection) || !cellAround(tr.doc.resolve(pos))) return false
    tr.setSelection(TextSelection.near(tr.doc.resolve(pos)))
    return true
  }

/**
 * A plain click while cells are selected (after a grip's click or drag) puts the caret where it lands. ProseMirror
 * would wait for the browser to move its selection, which it does not when the click falls where it already was.
 * Returns false so the click goes on as usual (a drag from there still selects cells).
 */
export function collapseCellSelection(view: EditorView, event: MouseEvent): boolean {
  if (!(view.state.selection instanceof CellSelection) || event.button !== 0 || event.shiftKey) return false
  const at = view.posAtCoords({ left: event.clientX, top: event.clientY })
  if (at) tableCommand(collapseCellSelectionAt(at.pos))(view.state, view.dispatch)
  return false
}
