/**
 * The maths of a table's grips (NoteTableControls), apart from the DOM so it tests in Node. Every number is in the
 * overlay's coordinates, along one axis: rows along y, columns along x.
 */

/** A row or a column: where it starts and its size. */
export interface Segment {
  start: number
  size: number
}

/** The index of the segment under `at`, or -1. */
export function segmentAt(segments: Segment[], at: number): number {
  return segments.findIndex((s) => at >= s.start && at < s.start + s.size)
}

/**
 * Where a dragged row or column lands: the gap nearest the pointer (0 before the first, `length` after the last),
 * the index it moves to, and where the drop line goes. `to` equals `from` when dropping in its own place.
 */
export function dropSlot(segments: Segment[], from: number, at: number): { to: number; line: number } {
  const slot = segments.filter((s) => s.start + s.size / 2 < at).length
  const last = segments[segments.length - 1]
  const line = slot < segments.length ? segments[slot].start : last.start + last.size
  return { to: slot > from ? slot - 1 : slot, line }
}

/**
 * The grip's centre on a column, kept inside the table's visible frame (a table wider than the page scrolls), or null
 * when the column is scrolled out of sight.
 */
export function clipToFrame(segment: Segment, frame: Segment, grip: number): number | null {
  const start = Math.max(segment.start, frame.start)
  const end = Math.min(segment.start + segment.size, frame.start + frame.size)
  if (end - start < grip) return null
  return (start + end) / 2
}

/** The add-column bar shows only when the table's end is in sight (not scrolled off to the right). */
export const endInSight = (table: Segment, frame: Segment) => table.start + table.size <= frame.start + frame.size + 1

/** A box's edges, in any one set of coordinates. */
export interface Box {
  left: number
  top: number
  right: number
  bottom: number
}

/** Whether (x, y) is inside `box` or less than `margin` away from it (a table's grips and bars sit just outside it). */
export const nearBox = (box: Box, x: number, y: number, margin: number) =>
  x > box.left - margin && x < box.right + margin && y > box.top - margin && y < box.bottom + margin
