import { createStore, useStore } from '@/lib/store'

// The Routines screen, kept while Renshi runs: coming back finds it as it was, with the words not saved yet.

interface RoutinesPlace {
  /** The routine opened last; none yet, or one since deleted: the first of the list. */
  selected: string | null
  /** Its name is a field. */
  renaming: boolean
}

const place = createStore<RoutinesPlace>({ selected: null, renaming: false })

export const useRoutinesPlace = (): RoutinesPlace => useStore(place, (s) => s)

/** Opens a routine in the screen; null: the list alone, in a narrow window. */
export const selectRoutine = (selected: string | null) => place.set((s) => (s.selected === selected && !s.renaming ? s : { selected, renaming: false }))

/** Before the screen is shown: on routine `id`, or where it was, no name being changed. */
export const openRoutines = (id?: string) => selectRoutine(id ?? place.get().selected)

export const renameRoutine = (id: string) => place.set({ selected: id, renaming: true })
export const endRename = () => place.set((s) => ({ ...s, renaming: false }))

interface MessageDraft {
  text: string
  /** The message it was begun from: an agent may have changed it since. */
  from: string
}

/** The messages changed and not saved yet, by routine: going to another routine or screen loses none. */
const drafts = createStore<Record<string, MessageDraft | undefined>>({})

export const useMessageDraft = (id: string): MessageDraft | undefined => useStore(drafts, (s) => s[id])
export const messageDraft = (id: string): string | undefined => drafts.get()[id]?.text
export const keepDraft = (id: string, text: string, saved: string) => drafts.set((s) => ({ ...s, [id]: { text, from: s[id]?.from ?? saved } }))
export const dropDraft = (id: string) => drafts.set((s) => ({ ...s, [id]: undefined }))
