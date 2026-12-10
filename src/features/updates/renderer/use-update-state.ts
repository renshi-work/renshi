import type { UpdateState } from '../shared'
import { createStore, useStore } from '@/lib/store'
import { updatesClient } from './client'
import { ignore } from '@/lib/report'

// The app's update state, asked of main on first use and kept live by its `changed` events (an event that came first
// wins over the answer to the first ask).
const store = createStore<UpdateState | null>(null, (store) => {
  let heard = false
  updatesClient.on('changed', ({ update }) => {
    heard = true
    store.set(update)
  })
  void updatesClient.get().then((update) => heard || store.set(update)).catch(ignore)
})

/** The app's update state (features/updates/main), live. Null until main answered. */
export function useUpdateState(): UpdateState | null {
  return useStore(store, (s) => s)
}
