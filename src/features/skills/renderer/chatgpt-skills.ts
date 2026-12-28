import { chatgptSkillsClient } from './client'
import { createStore, useStore } from '@/lib/store'
import { ignore, report } from '@/lib/report'
import type { ChatgptSkillsView } from '../shared'

/** A list older than this is read again when Settings → Skills opens. */
const STALE_AFTER = 10 * 60_000

/**
 * The ChatGPT account's skills and where their reading stands, as main has them: `list()` on first use, then every
 * `changed`. Null until the first answer.
 */
const chatgptSkills = createStore<ChatgptSkillsView | null>(null, (store) => {
  let heard = false
  chatgptSkillsClient().on('changed', (view) => {
    heard = true
    store.set(view)
  })
  chatgptSkillsClient()
    .list()
    // An event that came first is newer than this answer.
    .then((view) => heard || store.set(view))
    .catch(ignore)
})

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

/** Settings → Skills opened: a list read more than ten minutes ago (or never) is read again, without waiting. */
export function refreshStaleChatgptSkills(now = Date.now()) {
  const status = chatgptSkills.get()?.status
  if (!status || status.state === 'signed-out' || status.state === 'reading') return
  if (status.readAt === undefined || now - status.readAt > STALE_AFTER) refresh().catch(ignore)
}
