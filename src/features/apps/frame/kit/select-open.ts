/**
 * Whether a Select's `onOpenChange(next)` is the user's or the frame's. Radix Select closes on any window `resize`, and
 * a page's frame is resized by Renshi itself (lifted over the window when the list opens, re-placed with its pane):
 * that close is dropped, so the list stays open. `eventType` is the type of the event being dispatched, if any.
 */
export function keepsSelectOpen(next: boolean, eventType: string | undefined): boolean {
  return !next && eventType === 'resize'
}
