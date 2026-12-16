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

/** How far below the top of what was pressed (the window, an app's page) a list opens with no button to open at. */
const BELOW_TOP = 48

/**
 * The button pressed, or the corner of the menu picked from; without one, what has the focus. `centered`: no button
 * was pressed, open across `rect`'s middle.
 *
 * An app's page (its iframe has the focus): the user's presses and keys there never reach this window, and the
 * iframe is as big as the window (`frame/geometry.ts`), so its place, the page's box on screen, is where they were.
 */
export function lastPress(): { rect: DOMRect; element: HTMLElement; centered?: boolean } {
  const element = document.activeElement as HTMLElement
  if (element instanceof HTMLIFrameElement && element.parentElement) {
    const page = element.parentElement.getBoundingClientRect()
    return { rect: new DOMRect(page.left, page.top + BELOW_TOP, page.width, 0), element, centered: true }
  }
  if (last) return last
  if (element === document.body) return { rect: new DOMRect(0, BELOW_TOP, window.innerWidth, 0), element, centered: true }
  return { rect: element.getBoundingClientRect(), element }
}
