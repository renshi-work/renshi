import type { TreeItem } from './item-tree'

/**
 * Where a list tab's list sits (pure; `use-list-layout.ts` keeps the choice). Artifacts and Uploads share one choice: a
 * tree on the side or a strip on top, and whether it is hidden. Files has a tree on the side, hidden or not, on its own.
 */

/** How a list tab lays out its list: a tree on the side, or a strip of pills on top. */
export type ListLayout = 'tree' | 'strip'

/** The saved choice: hidden, a list keeps the side it comes back on. */
export interface ListChoice {
  layout: ListLayout
  hidden: boolean
}

/** What Artifacts or Uploads shows: an item on its own, its list as laid out, or the open item with the list hidden. */
export type ListShape = 'single' | ListLayout | 'hidden'

/** Which list the shortcut and the palette act on: the one Artifacts and Uploads share, or Files'. */
export type ListTarget = 'items' | 'files'

/** What the shortcut and the palette do to that list. */
export type ListToggle = 'side' | 'top' | 'hide' | 'show'

export const LIST_TOGGLE_LABELS: Record<ListToggle, string> = {
  side: 'List on the side',
  top: 'List on top',
  hide: 'Hide the list',
  show: 'Show the list'
}

/** Below this workspace width the tree cannot sit next to the page: the strip is forced. */
export const STRIP_BELOW = 500

const HIDDEN = ':hidden'

/** The choice as saved ('tree', 'strip', or either with ':hidden'); anything else is the tree. */
export function parseListChoice(raw: string | null): ListChoice {
  const hidden = !!raw?.endsWith(HIDDEN)
  return { layout: raw === 'strip' || raw === `strip${HIDDEN}` ? 'strip' : 'tree', hidden }
}

export const listChoiceText = ({ layout, hidden }: ListChoice): string => (hidden ? `${layout}${HIDDEN}` : layout)

/** Whether there is a list to lay out: a lone item that is not a folder shows on its own. */
export const hasItemList = (items: Pick<TreeItem, 'folder'>[]) => items.length > 1 || items.some((i) => i.folder)

/**
 * What a list tab shows: a lone item that is not a folder on its own (no list), else the saved choice, except that a
 * narrow workspace (under `STRIP_BELOW`) always gets the strip. `toggle`: the list can be moved or hidden, so it carries
 * its layout menu.
 */
export function listLayout({ saved, narrow, items }: { saved: ListChoice; narrow: boolean; items: Pick<TreeItem, 'folder'>[] }): {
  shape: ListShape
  toggle: boolean
} {
  if (items.length === 1 && !items[0].folder) return { shape: 'single', toggle: false }
  return { shape: narrow ? 'strip' : saved.hidden ? 'hidden' : saved.layout, toggle: hasItemList(items) && !narrow }
}

/** What the shortcut does now: a hidden list comes back where it was; else Files' hides, the others' changes side. */
export function listToggle(target: ListTarget, state: { items: ListChoice; filesHidden: boolean }): ListToggle {
  if (target === 'files') return state.filesHidden ? 'show' : 'hide'
  if (state.items.hidden) return 'show'
  return state.items.layout === 'tree' ? 'top' : 'side'
}
