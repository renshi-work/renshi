import type { DictationState } from '../shared'
import { createStore, useStore } from '@/lib/store'
import { ignore } from '@/lib/report'
import { dictationClient } from './client'

// Main's dictation state (Apple Speech, the models on this computer, the engine in use), asked on first use and kept
// live by its `changed` events (an event that came first wins over the answer to the first ask).
export const dictationStateStore = createStore<DictationState | null>(null, (store) => {
  let heard = false
  dictationClient.on('changed', ({ state }) => {
    heard = true
    store.set(state)
  })
  void dictationClient.get().then((state) => heard || store.set(state)).catch(ignore)
})

/** Dictation's state (features/dictation/main), live. Null until main answered. */
export function useDictationState(): DictationState | null {
  return useStore(dictationStateStore, (s) => s)
}
