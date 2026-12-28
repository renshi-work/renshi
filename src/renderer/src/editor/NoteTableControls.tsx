import { useEffect, useReducer, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import type { Editor } from '@tiptap/react'
import type { EditorView } from '@tiptap/pm/view'
import { GripHorizontalIcon, GripVerticalIcon, PlusIcon } from 'lucide-react'
import { appendColumn, appendRow, cellAt, moveColumn, moveRow, selectColumn, selectRow, tableCommand, type TableMode } from './note-table'
import { NoteTableMenu, runTableOp, type GripTarget } from './NoteTableMenu'
import { clipToFrame, dropSlot, endInSight, nearBox, segmentAt, type Segment } from './table-geometry'
import { cn } from '@/lib/utils'

/** How far the pointer may stray from a table and still count as on it (its grips and bars sit outside it). */
const NEAR = 28
/** A press on a grip that moves this far becomes a drag. */
const DRAG_START = 4

/** The position of the table whose DOM (TableView's `.tableWrapper`) is `el`, or -1. */
function tablePosOf(view: EditorView, el: HTMLElement): number {
  let found = -1
  view.state.doc.descendants((node, pos) => {
    if (found >= 0) return false
    if (node.type.name === 'table' && view.nodeDOM(pos) === el) found = pos
    return node.type.name !== 'table'
  })
  return found
}

interface Layout {
  pos: number
  /** The table's visible frame and the whole table, in the overlay's coordinates. */
  frame: { x: Segment; y: Segment }
  table: { x: Segment; y: Segment }
  rows: Segment[]
  cols: Segment[]
}

function measure(view: EditorView, container: HTMLElement, wrapper: HTMLElement): Layout | null {
  const tableEl = wrapper.querySelector('table')
  const pos = tablePosOf(view, wrapper)
  if (!tableEl || pos < 0 || !tableEl.rows.length) return null
  const base = container.getBoundingClientRect()
  const box = (r: DOMRect) => ({ x: { start: r.left - base.left, size: r.width }, y: { start: r.top - base.top, size: r.height } })
  const rows = Array.from(tableEl.rows, (row) => box(row.getBoundingClientRect()).y)
  const cols: Segment[] = []
  for (const cell of Array.from(tableEl.rows[0].cells)) {
    const { x } = box(cell.getBoundingClientRect())
    const span = Math.max(1, cell.colSpan)
    for (let i = 0; i < span; i++) cols.push({ start: x.start + (i * x.size) / span, size: x.size / span })
  }
  return { pos, frame: box(wrapper.getBoundingClientRect()), table: box(tableEl.getBoundingClientRect()), rows, cols }
}

const visible = (l: Layout) => {
  const start = Math.max(l.table.x.start, l.frame.x.start)
  return { start, size: Math.min(l.table.x.start + l.table.x.size, l.frame.x.start + l.frame.x.size) - start }
}

interface Press {
  target: GripTarget
  x: number
  y: number
  moved: boolean
  wasOpen: boolean
}

/**
 * The table's own controls in an editable NoteEditor, drawn over it (never inside ProseMirror's DOM): a grip on the
 * hovered (else the caret's) row and column, which selects it and opens its menu or drags it elsewhere, and bars under
 * and beside the table that add a row or a column at the end. `onBusy` says when a grip's menu or a drag is on, so
 * the selection toolbar keeps out of the way.
 */
export function NoteTableControls({
  editor,
  container,
  mode,
  onBusy
}: {
  editor: Editor
  /** The positioned element around the editor that the controls are drawn in. */
  container: HTMLElement
  mode: TableMode
  onBusy: (busy: boolean) => void
}) {
  const [hover, setHover] = useState<HTMLElement | null>(null)
  const [pointer, setPointer] = useState<{ x: number; y: number } | null>(null)
  const [menu, setMenu] = useState<GripTarget | null>(null)
  const [drag, setDrag] = useState<{ target: GripTarget; at: number; inside: boolean } | null>(null)
  const press = useRef<Press | null>(null)
  const [, remeasure] = useReducer((n: number) => n + 1, 0)

  // The menu open now, for a closing menu to know whether to give the editor its focus back.
  const openMenu = useRef<GripTarget | null>(null)
  useEffect(() => {
    openMenu.current = menu
  }, [menu])

  useEffect(() => {
    editor.on('transaction', remeasure)
    return () => {
      editor.off('transaction', remeasure)
    }
  }, [editor])

  // The pointer is followed in the whole window, not only in the container: the add-column bar sits past the
  // container's right edge (and in a compact editor the add-row bar past its bottom), so leaving the container must
  // not drop the table. Moves away from any table change nothing, so they render nothing.
  const hovered = useRef<HTMLElement | null>(null)
  useEffect(() => {
    const doc = container.ownerDocument
    const set = (next: HTMLElement | null, at: { x: number; y: number } | null) => {
      if (!next && !hovered.current) return
      hovered.current = next
      setHover(next)
      setPointer(next ? at : null)
    }
    const onMove = (e: PointerEvent) => {
      const wrapper = (e.target as Element).closest?.('.tableWrapper')
      const current = hovered.current
      const next =
        wrapper instanceof HTMLElement && container.contains(wrapper)
          ? wrapper
          : current?.isConnected && nearBox(current.getBoundingClientRect(), e.clientX, e.clientY, NEAR)
            ? current
            : null
      set(next, { x: e.clientX, y: e.clientY })
    }
    // Out of the window: `relatedTarget` is null.
    const onOut = (e: MouseEvent) => {
      if (!e.relatedTarget) set(null, null)
    }
    // A table wider than the page scrolls on its own; the page scrolls the overlay along with the text.
    const observer = new ResizeObserver(remeasure)
    observer.observe(container)
    doc.addEventListener('pointermove', onMove)
    doc.addEventListener('mouseout', onOut)
    container.addEventListener('scroll', remeasure, true)
    return () => {
      observer.disconnect()
      doc.removeEventListener('pointermove', onMove)
      doc.removeEventListener('mouseout', onOut)
      container.removeEventListener('scroll', remeasure, true)
    }
  }, [container])

  useEffect(() => onBusy(!!menu || !!drag), [menu, drag, onBusy])
  // Unmounted with a menu open or a drag on (the document turned read-only): the selection toolbar comes back.
  useEffect(() => () => onBusy(false), [onBusy])

  useEffect(() => {
    if (!drag) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.preventDefault()
      press.current = null
      setDrag(null)
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [drag])

  if (!editor.isEditable || !editor.isInitialized) return null
  const view = editor.view
  const caret = cellAt(editor.state)
  const pinned = drag?.target ?? menu
  const wrapper = pinned
    ? (view.nodeDOM(pinned.table) as HTMLElement | null)
    : hover?.isConnected
      ? hover
      : caret
        ? (view.nodeDOM(caret.table) as HTMLElement | null)
        : null
  const layout = wrapper && measure(view, container, wrapper)
  if (!layout) return null
  const base = container.getBoundingClientRect()
  const onThisTable = caret?.table === layout.pos ? caret : null
  const pointed = (segments: Segment[], at: number | null) => (hover === wrapper && at !== null ? segmentAt(segments, at) : -1)
  const pick = (kind: GripTarget['kind'], under: number, fromCaret: number | undefined) =>
    pinned ? (pinned.kind === kind ? pinned.index : -1) : under >= 0 ? under : (fromCaret ?? -1)
  const rowIndex = pick('row', pointed(layout.rows, pointer ? pointer.y - base.top : null), onThisTable?.row)
  const colIndex = pick('column', pointed(layout.cols, pointer ? pointer.x - base.left : null), onThisTable?.col)
  const shown = visible(layout)

  const axisOf = (kind: GripTarget['kind'], e: { clientX: number; clientY: number }) => (kind === 'row' ? e.clientY - base.top : e.clientX - base.left)
  const insideTable = (e: { clientX: number; clientY: number }) => {
    const box = { left: shown.start, right: shown.start + shown.size, top: layout.table.y.start, bottom: layout.table.y.start + layout.table.y.size }
    return nearBox(box, e.clientX - base.left, e.clientY - base.top, NEAR)
  }

  const gripHandlers = (target: GripTarget) => ({
    onPointerDown: (e: ReactPointerEvent) => {
      if (e.button !== 0) return
      // No focus change and no Radix toggle on press: a press may become a drag, the menu opens on release.
      e.preventDefault()
      e.currentTarget.setPointerCapture(e.pointerId)
      const wasOpen = menu?.kind === target.kind && menu.index === target.index
      press.current = { target, x: e.clientX, y: e.clientY, moved: false, wasOpen }
    },
    onPointerMove: (e: ReactPointerEvent) => {
      const p = press.current
      if (!p) return
      if (!p.moved && Math.hypot(e.clientX - p.x, e.clientY - p.y) < DRAG_START) return
      if (!p.moved) setMenu(null)
      p.moved = true
      setDrag({ target, at: axisOf(target.kind, e), inside: insideTable(e) })
    },
    onPointerUp: (e: ReactPointerEvent) => {
      const p = press.current
      press.current = null
      if (!p) return
      if (!p.moved) {
        if (p.wasOpen) return setMenu(null)
        onBusy(true)
        tableCommand(target.kind === 'row' ? selectRow(target.table, target.index) : selectColumn(target.table, target.index))(editor.state, view.dispatch)
        view.focus()
        return setMenu(target)
      }
      setDrag(null)
      if (!insideTable(e)) return
      const segments = target.kind === 'row' ? layout.rows : layout.cols
      const { to } = dropSlot(segments, target.index, axisOf(target.kind, e))
      if (to === target.index) return
      runTableOp(editor, target.kind === 'row' ? moveRow(target.table, target.index, to) : moveColumn(target.table, target.index, to))
    },
    onLostPointerCapture: () => {
      if (press.current?.moved) setDrag(null)
      press.current = null
    }
  })

  const grip = (target: GripTarget, { left, top }: { left: number; top: number }, label: string) => {
    const active = (pinned?.kind === target.kind && pinned.index === target.index) || false
    const Icon = target.kind === 'row' ? GripVerticalIcon : GripHorizontalIcon
    return (
      <NoteTableMenu
        key={`${target.kind}-${target.index}`}
        editor={editor}
        target={target}
        mode={mode}
        open={menu === target}
        onOpenChange={(open) => !open && setMenu(null)}
        onClosed={() => {
          if (!openMenu.current) view.focus()
        }}
      >
        <button
          type="button"
          tabIndex={-1}
          aria-label={label}
          style={{ left, top }}
          {...gripHandlers(target)}
          className={cn(
            'pointer-events-auto absolute z-10 flex animate-in cursor-grab items-center justify-center rounded-sm border bg-background text-muted-foreground shadow-xs duration-120 fade-in-0 hover:text-foreground motion-reduce:animate-none',
            target.kind === 'row' ? 'h-6 w-3.5' : 'h-3.5 w-6',
            active && 'border-primary bg-primary text-primary-foreground hover:text-primary-foreground',
            drag && 'cursor-grabbing'
          )}
        >
          <Icon className="size-3" />
        </button>
      </NoteTableMenu>
    )
  }

  // The same object while it is the open menu's: `open={menu === target}`.
  const target = (kind: GripTarget['kind'], index: number): GripTarget =>
    menu && menu.kind === kind && menu.index === index && menu.table === layout.pos ? menu : { kind, table: layout.pos, index }

  const row = rowIndex >= 0 ? layout.rows[rowIndex] : undefined
  const col = colIndex >= 0 ? layout.cols[colIndex] : undefined
  const colCenter = col && clipToFrame(col, layout.frame.x, 24)
  const tableBottom = layout.table.y.start + layout.table.y.size
  const dragged = drag && (drag.target.kind === 'row' ? layout.rows[drag.target.index] : layout.cols[drag.target.index])
  const slot = drag && dragged && drag.inside ? dropSlot(drag.target.kind === 'row' ? layout.rows : layout.cols, drag.target.index, drag.at) : null

  return (
    <div data-table-controls="" className="pointer-events-none absolute inset-0">
      {row && grip(target('row', rowIndex), { left: layout.frame.x.start - 7, top: row.start + row.size / 2 - 12 }, `Row ${rowIndex + 1}`)}
      {col && colCenter != null && grip(target('column', colIndex), { left: colCenter - 12, top: layout.table.y.start - 7 }, `Column ${colIndex + 1}`)}
      {!drag && (
        <>
          <button
            type="button"
            tabIndex={-1}
            aria-label="Add a row"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => runTableOp(editor, appendRow(layout.pos))}
            style={{ left: shown.start, width: shown.size, top: tableBottom + 4 }}
            className="pointer-events-auto absolute flex h-4 animate-in items-center justify-center rounded-sm bg-muted text-muted-foreground duration-120 fade-in-0 hover:bg-accent hover:text-accent-foreground motion-reduce:animate-none"
          >
            <PlusIcon className="size-3.5" />
          </button>
          {endInSight(layout.table.x, layout.frame.x) && (
            <button
              type="button"
              tabIndex={-1}
              aria-label="Add a column"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => runTableOp(editor, appendColumn(layout.pos))}
              style={{ left: layout.table.x.start + layout.table.x.size + 4, top: layout.table.y.start, height: layout.table.y.size }}
              className="pointer-events-auto absolute flex w-4 animate-in items-center justify-center rounded-sm bg-muted text-muted-foreground duration-120 fade-in-0 hover:bg-accent hover:text-accent-foreground motion-reduce:animate-none"
            >
              <PlusIcon className="size-3.5" />
            </button>
          )}
        </>
      )}
      {drag && dragged && (
        <div
          className="absolute bg-background opacity-60"
          style={drag.target.kind === 'row' ? { left: shown.start, width: shown.size, top: dragged.start, height: dragged.size } : { left: dragged.start, width: dragged.size, top: layout.table.y.start, height: layout.table.y.size }}
        />
      )}
      {slot && slot.to !== drag?.target.index && (
        <div
          className="absolute rounded-full bg-primary"
          style={
            drag?.target.kind === 'row'
              ? { left: shown.start, width: shown.size, top: slot.line - 1, height: 2 }
              : { left: slot.line - 1, width: 2, top: layout.table.y.start, height: layout.table.y.size }
          }
        />
      )}
    </div>
  )
}
