/**
 * How a Select in a page's frame stays open. Radix Select closes on any window `resize`, and a page's frame is resized by
 * Renshi itself (lifted over the window when the list opens): that close is dropped (`keepsSelectOpen`). What the resize
 * close was for, a list left away from its trigger, is handled instead: a `popper` list follows its trigger by itself;
 * an `item-aligned` one, placed once, is shifted so it keeps the offset from its trigger it had at opening
 * (`listShift`). That covers the trigger moving in the frame's viewport for any reason: the pane moved, the window
 * resized, a tall frame lifted (its viewport origin goes from the place's top to the window's: nothing moved on screen,
 * but the list was placed in the old coordinates).
 */
export function keepsSelectOpen(next: boolean, eventType: string | undefined): boolean {
  return !next && eventType === 'resize'
}

export interface Point {
  x: number
  y: number
}

/**
 * The `translate` an item-aligned list needs now, or null when its trigger is gone (the list closes). `offset`: the
 * list's top-left minus its trigger's at opening; `trigger`: the trigger's top-left now; `placed`: the list's top-left
 * now, without the shift (where Radix put it, which it may redo).
 */
export function listShift(offset: Point, trigger: Point | null, placed: Point): Point | null {
  if (!trigger) return null
  const round = (n: number) => Math.round(n * 100) / 100 || 0
  return { x: round(trigger.x + offset.x - placed.x), y: round(trigger.y + offset.y - placed.y) }
}
