import { createStore, useStore } from '@/lib/store'
import { PREFS, readPref, writePref } from '@/lib/prefs'
import { listChoiceText, listToggle, parseListChoice, type ListChoice, type ListTarget, type ListToggle } from './list-layout'

interface ListLayoutState {
  /** Artifacts and Uploads: one choice for both. */
  items: ListChoice
  filesHidden: boolean
  /** The list the session on screen can move or hide; null: none. */
  target: ListTarget | null
}

/**
 * Where the lists of Artifacts, Uploads and Files sit (saved, shared by every session), and which of them the shortcut
 * acts on. Kept in memory too, so the menu still works when storage is unavailable.
 */
const store = createStore<ListLayoutState>({ items: { layout: 'tree', hidden: false }, filesHidden: false, target: null }, (store) =>
  store.set((s) => ({
    ...s,
    items: readPref(PREFS.listLayout, parseListChoice, s.items),
    filesHidden: readPref(PREFS.filesListHidden, (raw) => raw === 'true', false)
  }))
)

function setItemsChoice(items: ListChoice) {
  store.set((s) => ({ ...s, items }))
  writePref(PREFS.listLayout, listChoiceText(items))
}

function setFilesHidden(filesHidden: boolean) {
  store.set((s) => ({ ...s, filesHidden }))
  writePref(PREFS.filesListHidden, filesHidden ? 'true' : null)
}

/** Puts a list on the side or on top (Files: the side only), hides it, or shows it again where it was. */
export function changeList(target: ListTarget, change: ListToggle) {
  if (target === 'files') return setFilesHidden(change === 'hide')
  const { layout } = store.get().items
  setItemsChoice({ layout: change === 'side' ? 'tree' : change === 'top' ? 'strip' : layout, hidden: change === 'hide' })
}

/**
 * The list of the session on screen that can move or hide (the list tab it shows, or else Artifacts, has a
 * list, and its workspace is wide enough for the tree): set by WorkspacePanel, read by the palette
 * and the shortcut.
 */
export function setListTarget(target: ListTarget | null) {
  store.set((s) => (s.target === target ? s : { ...s, target }))
}

/** What the shortcut, the View menu and the palette's row do (`listToggle`), where there is a list to act on. */
export function toggleList() {
  const { target, ...state } = store.get()
  if (target) changeList(target, listToggle(target, state))
}

/** What `toggleList` would do now; null when it would do nothing. */
export function useListToggle(): ListToggle | null {
  return useStore(store, (s) => s.target && listToggle(s.target, s))
}

/** The saved place of the list Artifacts and Uploads share (the narrow workspace's forced strip is `listLayout`'s call). */
export function useListChoice(): ListChoice {
  return useStore(store, (s) => s.items)
}

/** Whether Files' list is hidden (not applied under 500 px: ListDetail). */
export function useFilesListHidden(): boolean {
  return useStore(store, (s) => s.filesHidden)
}
