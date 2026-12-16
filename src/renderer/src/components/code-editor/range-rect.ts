import type { EditorView } from '@codemirror/view'

/** Top and bottom of a position on screen: measured where it is drawn, worked out from its line elsewhere. */
export function rowAt(view: EditorView, pos: number, side: 1 | -1 = 1): { top: number; bottom: number; left: number | null } {
  const coords = view.coordsAtPos(pos, side)
  if (coords) return coords
  const line = view.lineBlockAt(pos)
  return { top: view.documentTop + line.top, bottom: view.documentTop + line.bottom, left: null }
}

/** The box around a range, in the window: its own width on one row, the text's over several. May lie outside the pane. */
export function rangeRect(view: EditorView, from: number, to: number): DOMRect {
  const start = rowAt(view, from)
  const end = from === to ? start : rowAt(view, to, -1)
  const top = Math.min(start.top, end.top)
  const bottom = Math.max(start.bottom, end.bottom)
  const text = view.contentDOM.getBoundingClientRect()
  const oneRow = start.left !== null && end.left !== null && start.top === end.top
  const left = oneRow ? Math.min(start.left!, end.left!) : text.left
  const right = oneRow ? Math.max(start.left!, end.left!) : text.right
  return new DOMRect(left, top, right - left, bottom - top)
}
