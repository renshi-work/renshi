import { createStore, useStore } from '@/lib/store'
import { ignore } from '@/lib/report'
import { NO_ROUTINES, type RoutinesState } from '../shared'
import { routinesClient } from './client'

// The routines and their runs (main keeps them: ../main/center.ts): asked of main on first use and kept live by its
// `changed` events (an event that came first wins over the answer). `loaded`: main has answered, so none means none.
const store = createStore<RoutinesState & { loaded?: true }>(NO_ROUTINES, (store) => {
  let heard = false
  routinesClient.on('changed', ({ state }) => {
    heard = true
    store.set({ ...state, loaded: true })
  })
  void routinesClient.state().then((state) => heard || store.set({ ...state, loaded: true })).catch(ignore)
})

export const routines = (): RoutinesState => store.get()
export const useRoutines = (): RoutinesState => useStore(store, (s) => s)
export const useRoutinesLoaded = (): boolean => useStore(store, (s) => !!s.loaded)
/** One routine, live; undefined once deleted. */
export const useRoutine = (id: string) => useStore(store, (s) => s.routines.find((r) => r.id === id))
