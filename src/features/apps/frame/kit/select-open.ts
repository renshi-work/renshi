/**
 * When a Select in a page's frame closes. Radix Select closes on any window `resize`, and a page's frame is resized by
 * Renshi itself (lifted over the window when the list opens, which keeps the page where it was): that close is dropped
 * (`keepsSelectOpen`). What the resize close was for, a list left away from its trigger, is checked instead: a list
 * placed over its trigger (`item-aligned`, placed once) closes when the trigger moves (`closesOnMove`); a `popper` list
 * follows its trigger by itself.
 */
export function keepsSelectOpen(next: boolean, eventType: string | undefined): boolean {
  return !next && eventType === 'resize'
}

export interface Box {
  x: number
  y: number
  width: number
  height: number
}

/** Whether an open list must close now: an item-aligned one whose trigger moved or resized since it opened, or is gone. */
export function closesOnMove(itemAligned: boolean, atOpen: Box, now: Box | null): boolean {
  if (!itemAligned) return false
  if (!now) return true
  const near = (a: number, b: number) => Math.abs(a - b) < 0.5
  return !(near(atOpen.x, now.x) && near(atOpen.y, now.y) && near(atOpen.width, now.width) && near(atOpen.height, now.height))
}
