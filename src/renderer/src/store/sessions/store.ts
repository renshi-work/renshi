import { createStore } from '@/lib/store'
import { appEvents, chatsClient, sessionsClient } from '@/lib/clients'
import { ignore, showError } from '@/lib/report'
import { missingChats, NO_SESSIONS, reduce, withChatState, type ChatId, type SessionsState, type StoreEvent } from './reduce'

/**
 * The renderer's sessions (`SessionsState`): main's events applied by `reduce`, the list asked of main and the open
 * session loaded by `openSession`. Started on first use (a hook or `sessionsLoaded`), listening to main from then on.
 */
let loaded: Promise<void> | undefined
export const sessionStore = createStore<SessionsState>(NO_SESSIONS, (store) => {
  loaded = sessionsClient.list().then((list) => store.set((s) => ({ ...s, list })))
  // The raw stream: the sessions', chats' and Attachables' events, in the order main sent them.
  appEvents((e) => store.set((s) => reduce(s, e as StoreEvent)))
  store.subscribe(fetchMissingChats)
})

/** Resolves once the session list is in (the launch splash waits for it). */
export function sessionsLoaded(): Promise<void> {
  sessionStore.get()
  return loaded!
}

/** The session being opened or open; a late answer for another one is dropped. */
let opening: string | null = null

/**
 * Puts a session on screen: main makes it the active one (and `chatId` its active chat), then sends it. Rejects when
 * it cannot be opened (deleted meanwhile, main failing), unless the user already went to another one.
 */
export async function openSession(id: string, chatId?: ChatId): Promise<void> {
  opening = id
  sessionStore.set((s) => (s.open ? { ...s, open: null } : s))
  try {
    await sessionsClient.activate(id)
    // A notification about one chat opens that chat (a closed one falls back to the active chat).
    if (chatId) await chatsClient.activate(chatId).catch(ignore)
    const session = await sessionsClient.get(id)
    if (!session) throw new Error('This session no longer exists.')
    // Ignore a stale answer when the user already switched again.
    if (opening === id) sessionStore.set((s) => ({ ...s, open: session }))
  } catch (err) {
    if (opening !== id) return
    opening = null
    throw err
  }
}

/** No session on screen any more. */
export function closeSession(): void {
  opening = null
  sessionStore.set((s) => (s.open ? { ...s, open: null } : s))
  sessionsClient.activate(null).catch(ignore)
}

// Chats opened after the session was loaded (a new or reopened chat) arrive in `meta` without their state: fetched.
// A change of the missing set drops the answers asked for the previous one and asks again. A failed answer is asked
// again after 1 s, 2 s and 4 s, then the user is told.
const RETRIES_MS = [1000, 2000, 4000]
let asked = ''
let stale = { current: false }
function fetchMissingChats() {
  const { open } = sessionStore.get()
  const missing = missingChats(sessionStore.get())
  const key = open && missing.length ? `${open.meta.id}\n${missing.join('\n')}` : ''
  if (key === asked) return
  asked = key
  stale.current = true
  if (!open || !key) return
  const answers = { current: false }
  stale = answers
  const sessionId = open.meta.id
  const fetch = (chatId: ChatId, attempt: number) => {
    chatsClient.get(chatId).then(
      (chat) => {
        if (answers.current || !chat) return
        sessionStore.set((s) => withChatState(s, sessionId, chatId, chat))
      },
      (err: unknown) => {
        if (answers.current) return
        const wait = RETRIES_MS[attempt]
        if (wait !== undefined) {
          setTimeout(() => {
            if (!answers.current) fetch(chatId, attempt + 1)
          }, wait)
          return
        }
        const name = sessionStore.get().open?.meta.chats.find((c) => c.id === chatId)?.name ?? 'the chat'
        showError(`Could not load ${name}`, err)
      }
    )
  }
  for (const chatId of missing) fetch(chatId, 0)
}
