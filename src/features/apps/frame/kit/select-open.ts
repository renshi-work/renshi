/**
 * How a Select in a page's frame stays open (Radix Select 2.4.1's behaviour, `select.tsx`). Radix closes on any window
 * `resize`, and a page's frame is resized by Renshi itself (lifted over the window when the list opens): that close is
 * dropped (`keepsSelectOpen`). The release of the press that opened the list is judged against its trigger
 * (`heldInPlace`): the lift moves a tall frame's viewport origin, so Radix's own measure (`pageX/pageY`) reads a press
 * held still as a drag, while the trigger stays under the pointer on screen.
 * A `popper` list follows its trigger by itself; an `item-aligned` one, placed once, keeps the offset from its trigger it
 * had at opening (`listShift`), inside the viewport: the pane moved, the window resized, a tall frame lifted.
 */
export function keepsSelectOpen(next: boolean, eventType: string | undefined): boolean {
  return !next && eventType === 'resize'
}

export interface Point {
  x: number
  y: number
}

/** Radix's own bound: a release this close to the opening press is the same press, not a drag. */
export const PRESS_SLOP = 10

/** Whether the release of the opening press is where it was pressed: both measured from the trigger's top-left then. */
export function heldInPlace(press: Point, release: Point): boolean {
  return Math.abs(release.x - press.x) <= PRESS_SLOP && Math.abs(release.y - press.y) <= PRESS_SLOP
}

/** Radix's margin between an item-aligned list and the viewport's edges. */
export const VIEWPORT_MARGIN = 10

/**
 * The `translate` an item-aligned list needs now, or null when its trigger is gone (the list closes). `offset`: the
 * list's top-left minus its trigger's at opening; `trigger`: the trigger's top-left now; `placed`: the list's top-left
 * now, without the shift (where Radix put it, which it may redo); `size` the list's, `viewport` the frame's. The list
 * stays inside the viewport, `VIEWPORT_MARGIN` from its edges (where it fits).
 */
export function listShift(offset: Point, trigger: Point | null, placed: Point, size: { width: number; height: number }, viewport: { width: number; height: number }): Point | null {
  if (!trigger) return null
  const inside = (at: number, length: number, room: number) => Math.max(VIEWPORT_MARGIN, Math.min(at, room - length - VIEWPORT_MARGIN))
  const x = inside(trigger.x + offset.x, size.width, viewport.width)
  const y = inside(trigger.y + offset.y, size.height, viewport.height)
  const round = (n: number) => Math.round(n * 100) / 100 || 0
  return { x: round(x - placed.x), y: round(y - placed.y) }
}
