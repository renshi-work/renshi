import type { KeyboardEvent } from 'react'

/**
 * Shift+F10 or the Menu key on a focused row opens its context menu under the row's first line. Chromium only does
 * it by itself off macOS, and then where it likes (the Menu key on its key up on Windows): the row does it everywhere.
 */
export function menuFromKeys(e: KeyboardEvent<HTMLElement>) {
  if (e.key !== 'ContextMenu' && !(e.shiftKey && e.key === 'F10')) return
  e.preventDefault()
  const box = e.currentTarget.getBoundingClientRect()
  e.currentTarget.dispatchEvent(
    new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: box.left + 10, clientY: box.top + 28 })
  )
}
