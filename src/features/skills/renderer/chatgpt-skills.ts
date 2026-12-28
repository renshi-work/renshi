import { chatgptSkillsClient } from './client'
import { createStore, useStore } from '@/lib/store'
import { ignore, report } from '@/lib/report'
import type { ChatgptSkillsView } from '../shared'

/** Main's `changed` events heard so far: an answer to a `list()` made before the last one is older than it. */
let heard = 0

/**
 * The ChatGPT account's skills and where their reading stands, as main has them: `list()` on first use, then every
 * `changed`. Null until the first answer.
 */
const chatgptSkills = createStore<ChatgptSkillsView | null>(null, (store) => {
  chatgptSkillsClient().on('changed', (view) => {
    heard++
    store.set(view)
  })
  list()
})

/** Main's view now; main reads an old copy again meanwhile (and keeps its pause after a failure). */
function list() {
  const before = heard
  chatgptSkillsClient()
    .list()
    // An event that came first is newer than this answer.
    .then((view) => heard === before && chatgptSkills.set(view))
    .catch(ignore)
}

/** The view, re-rendering when it changes. */
export const useChatgptSkills = (): ChatgptSkillsView | null => useStore(chatgptSkills, (s) => s)

/** The view now, for code outside React. */
export const readChatgptSkills = (): ChatgptSkillsView | null => chatgptSkills.get()

/** Asks main to read the account again; the line says "Reading" at once, main's `changed` says the rest. */
function refresh(): Promise<void> {
  chatgptSkills.set((view) => (view && view.status.state !== 'signed-out' ? { ...view, status: { state: 'reading', readAt: view.status.readAt } } : view))
  const call = chatgptSkillsClient().refresh()
  // The call itself failed (no read began): main's own state again.
  call.catch(() =>
    chatgptSkillsClient()
      .list()
      .then((view) => chatgptSkills.set(view))
      .catch(ignore)
  )
  return call
}

/** Refresh, Try again: a call that fails is a toast. */
export const refreshChatgptSkills = () => report(refresh(), 'Could not read the ChatGPT skills')

/** Settings → Skills opened: main's view again, main reading an old copy again by itself (its `list()`). */
export const listChatgptSkills = list
