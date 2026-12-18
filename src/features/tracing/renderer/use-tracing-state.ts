import type { TracingState } from '../shared'
import { createStore, useStore } from '@/lib/store'
import { ignore } from '@/lib/report'
import { tracingClient } from './client'

// Main's tracing state (is the tool set up, which keys are saved, the last send), asked on first use and kept live by
// its `changed` events (an event that came first wins over the answer to the first ask).
const store = createStore<TracingState | null>(null, (store) => {
  let heard = false
  tracingClient.on('changed', ({ state }) => {
    heard = true
    store.set(state)
  })
  void tracingClient.state().then((state) => heard || store.set(state)).catch(ignore)
})

/** Tracing's state (features/tracing/main), live. Null until main answered. */
export function useTracingState(): TracingState | null {
  return useStore(store, (s) => s)
}
