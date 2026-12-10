import { useEffect, useSyncExternalStore } from 'react'

// Overlays drawn inside #root (dialogs scoped to the chat pane) are not in the <body> scan
// below; they hold this while open.
// Not a `createStore` store: the snapshot is read off the DOM (a MutationObserver per subscriber), not held state.
let held = 0
const listeners = new Set<() => void>()

// Radix renders dialogs, menus, popovers and select lists into portals appended
// to <body>. The embedded browser is a native view stacked above the whole
// renderer, so while any such overlay is open the browser has to step aside. Also read outside React (an app's frame:
// keys pressed in Renshi reach a page only while none is open; `aside`: the holds of the pages' own overlays).
export function overlayOpen(aside = 0) {
  if (held > aside) return true
  for (const el of document.body.children) {
    if (el.id === 'root' || el.tagName === 'SCRIPT') continue
    // Floating toolbars that stay in <body> while hidden (the notes' bubble menu) and passing cards
    // (a chat link's) never hide the browser; on a Radix popover the mark is on the content inside
    // the popper's wrapper.
    if (el.hasAttribute('data-overlay-ignore') || el.firstElementChild?.hasAttribute('data-overlay-ignore')) continue
    // Tooltips are small and frequent; hiding the page for them would flicker.
    if (el.querySelector('[data-slot="tooltip-content"]')) continue
    return true
  }
  return false
}

function subscribe(onChange: () => void) {
  const observer = new MutationObserver(onChange)
  observer.observe(document.body, { childList: true })
  listeners.add(onChange)
  return () => {
    observer.disconnect()
    listeners.delete(onChange)
  }
}

export function useOverlayOpen(): boolean {
  return useSyncExternalStore(subscribe, overlayOpen)
}

/** Counts as an open overlay while `open`: for one rendered inside the app (a pane's dialog), not portaled to <body>. */
export function useOverlayHold(open: boolean) {
  useEffect(() => {
    if (!open) return
    held++
    listeners.forEach((l) => l())
    return () => {
      held--
      listeners.forEach((l) => l())
    }
  }, [open])
}
