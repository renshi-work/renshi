import type { TreeItem } from './item-tree'

/**
 * Where a list tab's list sits (pure; `use-list-layout.ts` keeps the choice). Artifacts and Uploads share one choice,
 * Files has its own: a tree on the side, hidden or not.
 */

/** How a list tab lays out its list: a tree on the side (earlier versions also had a strip on top). */
export type ListLayout = 'tree'

/** The saved choice. */
export interface ListChoice {
  layout: ListLayout
  hidden: boolean
}

/** What Artifacts or Uploads shows: an item on its own, its list on the side, or the open item with the list hidden. */
export type ListShape = 'single' | ListLayout | 'hidden'

/** Which list the shortcut and the palette act on: the one Artifacts and Uploads share, or Files'. */
export type ListTarget = 'items' | 'files'

/** What the shortcut and the palette do to that list. */
export type ListToggle = 'side' | 'hide' | 'show'

export const LIST_TOGGLE_LABELS: Record<ListToggle, string> = {
  side: 'List on the side',
  hide: 'Hide the list',
  show: 'Show the list'
}

/** Below this workspace width the list cannot sit next to the page: it fills the tab, an item opening over it (ListDetail). */
export const STACKED_BELOW = 500

const HIDDEN = ':hidden'

/** The choice as saved ('tree', with ':hidden' while hidden); the strip earlier versions saved reads as the tree. */
export function parseListChoice(raw: string | null): ListChoice {
  return { layout: 'tree', hidden: !!raw?.endsWith(HIDDEN) }
}

export const listChoiceText = ({ layout, hidden }: ListChoice): string => (hidden ? `${layout}${HIDDEN}` : layout)

/** Whether there is a list to lay out: a lone item that is not a folder shows on its own. */
export const hasItemList = (items: Pick<TreeItem, 'folder'>[]) => items.length > 1 || items.some((i) => i.folder)

/**
 * What a list tab shows: a lone item that is not a folder on its own (no list), else the saved choice, except that a
 * narrow workspace (under `STACKED_BELOW`) always gets the list, which stacks there. `toggle`: the list can be hidden,
 * so it carries its layout menu.
 */
export function listLayout({ saved, narrow, items }: { saved: ListChoice; narrow: boolean; items: Pick<TreeItem, 'folder'>[] }): {
  shape: ListShape
  toggle: boolean
} {
  if (items.length === 1 && !items[0].folder) return { shape: 'single', toggle: false }
  return { shape: !narrow && saved.hidden ? 'hidden' : 'tree', toggle: hasItemList(items) && !narrow }
}

/** What the shortcut does now: hides the list, or brings a hidden one back. */
export function listToggle(target: ListTarget, state: { items: ListChoice; filesHidden: boolean }): ListToggle {
  const hidden = target === 'files' ? state.filesHidden : state.items.hidden
  return hidden ? 'show' : 'hide'
}
