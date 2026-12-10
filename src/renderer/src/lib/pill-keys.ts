/**
 * The keyboard of a row of pills (the chats', the workspace's): ←/→ move to the previous or next pill, wrapping
 * around, Home and End to the first and last. The index focus moves to, or null for any other key (or no pills).
 */
export function nextPill(index: number, key: string, count: number): number | null {
  if (count < 1) return null
  switch (key) {
    case 'ArrowLeft':
      return (index - 1 + count) % count
    case 'ArrowRight':
      return (index + 1) % count
    case 'Home':
      return 0
    case 'End':
      return count - 1
    default:
      return null
  }
}

/**
 * `nextPill` for a key pressed in a row of pills, only when the pill itself had it: a key from inside a pill's context
 * menu or rename field (portalled or not, React bubbles it to the row) or one something already handled is left alone.
 */
export function pillKeyMove(
  { onPill, handled }: { onPill: boolean; handled: boolean },
  index: number,
  key: string,
  count: number
): number | null {
  if (!onPill || handled || index < 0) return null
  return nextPill(index, key, count)
}

/**
 * The launcher's ↑/↓ (a vertical toolbar): the step through its rows, or 0 for another key, a key from inside a row's
 * menu (New browser's) or one already handled.
 */
export function launcherKeyStep({ onRow, handled }: { onRow: boolean; handled: boolean }, key: string): -1 | 0 | 1 {
  if (!onRow || handled) return 0
  return key === 'ArrowDown' ? 1 : key === 'ArrowUp' ? -1 : 0
}
