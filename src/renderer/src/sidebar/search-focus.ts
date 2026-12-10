/**
 * The sidebar's search field, for the shortcut that puts the cursor in it (`searchSessions`, a menu command App runs).
 * The field may not be mounted yet (Settings shows its own sidebar): the request waits for it.
 */
let field: HTMLInputElement | null = null
let pending = false

/** After the render that showed the sidebar, so the field can take the focus. */
const focusSoon = (el: HTMLInputElement) =>
  requestAnimationFrame(() => {
    el.focus()
    el.select()
  })

/** The field mounting (or null, unmounting): a request made before it gets the focus. */
export function registerSearchField(el: HTMLInputElement | null): void {
  field = el
  if (el && pending) {
    pending = false
    focusSoon(el)
  }
}

/** Puts the cursor in the field, selecting what it holds. */
export function focusSessionSearch(): void {
  if (field) focusSoon(field)
  else pending = true
}
