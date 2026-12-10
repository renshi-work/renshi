import { createStore, useStore } from '@/lib/store'
import { PREFS, readPref, writePref } from '@/lib/prefs'
import type { ListLayout } from './item-tree'

/**
 * The layout of the Artifacts and Uploads tabs' lists (saved, shared by both and by every session), and whether the
 * session on screen can switch it. Kept in memory too, so the toggle still works when storage is unavailable.
 */
const store = createStore<{ layout: ListLayout; toggleable: boolean }>({ layout: 'tree', toggleable: false }, (store) =>
  store.set((s) => ({ ...s, layout: readPref(PREFS.listLayout, (raw) => (raw === 'strip' ? 'strip' : 'tree'), 'tree') }))
)

export function setListLayout(layout: ListLayout) {
  if (layout === store.get().layout) return
  store.set((s) => ({ ...s, layout }))
  writePref(PREFS.listLayout, layout)
}

/**
 * Whether the session on screen can switch layouts (the list tab it shows, or else Artifacts, has a
 * list, and its workspace is wide enough for the tree): set by WorkspacePanel, read by the palette
 * and the shortcut.
 */
export function setListLayoutToggleable(value: boolean) {
  store.set((s) => (s.toggleable === value ? s : { ...s, toggleable: value }))
}

/** Tree ↔ strip (the toggle's shortcut, the View menu and the palette), where both apply. */
export function toggleListLayout() {
  const { layout, toggleable } = store.get()
  if (toggleable) setListLayout(layout === 'tree' ? 'strip' : 'tree')
}

export function useListLayoutToggleable(): boolean {
  return useStore(store, (s) => s.toggleable)
}

/** The saved layout of the list tabs (the narrow workspace's forced strip is `listLayout`'s call). */
export function useListLayout(): ListLayout {
  return useStore(store, (s) => s.layout)
}
