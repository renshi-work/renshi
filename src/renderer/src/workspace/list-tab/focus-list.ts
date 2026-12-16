/** Where the keyboard goes in a list: the row of its one tab stop, else its selected or first row. */
const ROWS = ['[role="treeitem"][tabindex="0"]', '[data-item-strip] [role="tab"][tabindex="0"]', 'button[aria-current]']

/**
 * The focus goes to the list under `root`, once it is drawn there: the file it was in is gone, or the button that brought
 * it back. `id`: the item just left, whose row comes first.
 */
export function focusList(root: Element | null | undefined, id?: string) {
  // A tree's rows are named by their item: Files' by the path, ItemTree's as it makes them.
  const left = id === undefined ? [] : [id, `a:${id}`].map((key) => `[role="treeitem"][data-key="${CSS.escape(key)}"]`)
  requestAnimationFrame(() => {
    for (const row of [...left, ...ROWS]) {
      const element = root?.querySelector<HTMLElement>(row)
      if (element?.checkVisibility({ visibilityProperty: true })) return element.focus()
    }
  })
}

/** The focus goes to what moves the list or brings it back, where that now is. False: there is none. */
export function focusListPlace(root: Element | null | undefined): boolean {
  // A button's own transition keeps it visible for a moment in a list set aside.
  const button = [...(root?.querySelectorAll<HTMLElement>('[data-list-place]') ?? [])].find((element) => !element.closest('[data-list-aside]') && element.checkVisibility({ visibilityProperty: true }))
  button?.focus()
  return !!button
}

/** The workspace around an element, the one on screen when left out: where `focusList` looks. */
export const workspaceOf = (element: Element | null = document.activeElement) => element?.closest('[data-workspace]') ?? document.querySelector('[data-workspace]')
