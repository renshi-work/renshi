/**
 * Where the user last pressed something, for what opens in answer without knowing its button: an app's code calls
 * `startSession` from any button or menu of its own.
 */

let last: { rect: DOMRect; element: HTMLElement } | null = null

// A menu's items and Enter on a button end in a click too. Any other key makes the last click old.
window.addEventListener('keydown', () => (last = null), true)
window.addEventListener(
  'click',
  (e) => {
    if (!(e.target instanceof Element)) return
    const menu = e.target.closest('[role=menu]')?.getBoundingClientRect()
    const element = e.target.closest<HTMLElement>('button, a, [role=button]') ?? (e.target as HTMLElement)
    // A menu is gone by then: the corner it opened at.
    last = { rect: menu ? new DOMRect(menu.left, menu.top) : element.getBoundingClientRect(), element }
  },
  true
)

/** The button pressed, or the corner of the menu picked from; without one, what has the focus. */
export function lastPress(): { rect: DOMRect; element: HTMLElement } {
  if (last) return last
  const element = document.activeElement as HTMLElement
  const rect = element === document.body ? new DOMRect(window.innerWidth / 2, 48) : element.getBoundingClientRect()
  return { rect, element }
}
