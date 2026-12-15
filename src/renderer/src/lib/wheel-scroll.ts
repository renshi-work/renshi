/**
 * How far a wheel turn scrolls a row that only scrolls sideways (the chat pills): a mouse wheel turns vertically, so its
 * vertical delta moves the row; a trackpad's sideways swipe already scrolls it. `null`: nothing to do (no overflow, or
 * the swipe is mostly sideways), the browser keeps the event.
 */
export function wheelToScroll(deltaX: number, deltaY: number, overflows: boolean): number | null {
  if (!overflows || deltaY === 0 || Math.abs(deltaX) >= Math.abs(deltaY)) return null
  return deltaY
}
