import type { FirstLaunch, UnreadableKeys } from '../shared'
import { createStore, useStore } from '@/lib/store'
import { ignore } from '@/lib/report'
import { vqaImportClient } from './client'

/**
 * The first-launch screen: main's answer (null until it came) and whether the screen is over. A failed ask counts as
 * nothing to do, so the app is never held behind it.
 */
const launch = createStore<{ launch: FirstLaunch | null; closed: boolean }>({ launch: null, closed: false }, (store) => {
  vqaImportClient
    .firstLaunch()
    .then((answer) => store.set({ launch: answer, closed: !answer.show }))
    .catch(() => store.set({ launch: null, closed: true }))
})

/** 'waiting' until main answered, 'open' while the screen shows, then 'closed' for the rest of the launch. */
export function useFirstLaunchPhase(): 'waiting' | 'open' | 'closed' {
  return useStore(launch, (s) => (s.closed ? 'closed' : s.launch ? 'open' : 'waiting'))
}

export const useFirstLaunch = () => useStore(launch, (s) => s.launch)

/** The screen is over: main remembers it, and the app shows. */
export function closeFirstLaunch() {
  launch.set({ ...launch.get(), closed: true })
  vqaImportClient.finish().catch(ignore)
}

const EMPTY: UnreadableKeys = { agents: [], apps: [], canBringOver: false }

// The keys Settings asks for again, asked of main on first use and kept live by its `changed` events.
const unreadable = createStore<UnreadableKeys>(EMPTY, (store) => {
  let heard = false
  vqaImportClient.on('changed', ({ keys }) => {
    heard = true
    store.set(keys)
  })
  vqaImportClient
    .unreadable()
    .then((keys) => heard || store.set(keys))
    .catch(ignore)
})

/** The saved keys Renshi cannot decrypt (agents' `provider:connection:field`, apps' `<holder>:<NAME>`), live. */
export function useUnreadableKeys(): UnreadableKeys {
  return useStore(unreadable, (s) => s)
}
