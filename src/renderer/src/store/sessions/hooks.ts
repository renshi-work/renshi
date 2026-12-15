import { useMemo } from 'react'
import type { ContextUsage } from '../../../../shared/core/agents'
import { useStore } from '@/lib/store'
import type { ChatData, ChatId, SessionData, SessionMeta } from './reduce'
import { attachedKey, contextUsageKey, permissionsKey, selectBrowsers, selectChatPart, selectSessionList, type ChatPart, selectMovable, selectOpenMeta, selectStarted, waitingChats, waitingChatsKey, waitingElsewhere, waitingKey, type Waiting } from './select'
import { sessionStore } from './store'

const NONE: never[] = []

/** Every session's meta, newest first as main sends them (`shareMeta`: without the chats' context usage). */
export const useSessionList = (): SessionMeta[] => useStore(sessionStore, selectSessionList)

/**
 * The session on screen, null while it loads and away from sessions. A new object on every streamed item: prefer the
 * narrow hooks below where they are enough.
 */
export const useOpenSession = (): SessionData | null => useStore(sessionStore, (s) => s.open)

/** The session on screen as it is now, for handlers (read at call time, not subscribed). */
export const readOpenSession = (): SessionData | null => sessionStore.get().open

/**
 * The session on screen's meta (null away from sessions, `shareMeta`): re-renders on `sessions:meta`, not per item nor
 * when only a context usage moved.
 */
export const useOpenMeta = (): SessionMeta | null => useStore(sessionStore, selectOpenMeta)

/** The live state of the session on screen's browsers. */
export const useOpenBrowsers = (): SessionData['browsers'] | undefined => useStore(sessionStore, selectBrowsers)

/** Whether the session on screen can still change environment and branch (`sessionMovable`). */
export const useSessionMovable = (): boolean => useStore(sessionStore, selectMovable)

/** Whether the session on screen's conversation has started (`sessionStarted`): the launcher folds to its rail then. */
export const useSessionStarted = (): boolean => useStore(sessionStore, selectStarted)

/** Whether a chat's state is loaded in the session on screen. */
export const useChatLoaded = (id: ChatId | null): boolean => useStore(sessionStore, (s) => !!id && !!s.open?.chats[id])

/** The other open chats waiting on the user (`waitingElsewhere`), re-derived only when that list or the meta changes. */
export function useWaitingElsewhere(): Waiting[] {
  const key = useStore(sessionStore, waitingKey)
  const meta = useOpenMeta()
  return useMemo(() => {
    const chats = sessionStore.get().open?.chats
    return key && meta && chats ? waitingElsewhere(meta, chats) : NONE
  }, [key, meta])
}

/** Every open chat blocked on the user, the active one first (`waitingChats`). */
export function useWaitingChats(): Waiting[] {
  const key = useStore(sessionStore, waitingChatsKey)
  const meta = useOpenMeta()
  return useMemo(() => {
    const chats = sessionStore.get().open?.chats
    return key && meta && chats ? waitingChats(meta, chats) : NONE
  }, [key, meta])
}

/** One chat's state in the session on screen, undefined until it is loaded. */
export const useChat = (id: ChatId): ChatData | undefined => useStore(sessionStore, (s) => s.open?.chats[id])

/**
 * One part of a chat's state besides its transcript (`selectChatPart`): a streamed item leaves it as it was, so the
 * composer, which reads these and never `items`, does not re-render per item. `fallback` until the chat is loaded.
 */
export function useChatPart<K extends ChatPart>(id: ChatId, part: K, fallback: ChatData[K]): ChatData[K] {
  const select = useMemo(() => selectChatPart(id, part), [id, part])
  return useStore(sessionStore, select) ?? fallback
}

/** A chat's transcript in the session on screen (empty until it is loaded): a new array on each of its items. */
export const useChatItems = (id: ChatId): ChatData['items'] => useStore(sessionStore, (s) => s.open?.chats[id]?.items ?? NONE)

/**
 * What `derive` makes of a chat's transcript. `derive` must return the same object while what it reads is unchanged
 * (`runningSubagentsKeeper`), or the component re-renders on every item.
 */
export const useFromChatItems = <T>(id: ChatId, derive: (items: ChatData['items']) => T): T =>
  useStore(sessionStore, (s) => derive(s.open?.chats[id]?.items ?? NONE))

/** A chat's context usage in the session on screen (the ring's), re-rendering only when it moves. */
export function useContextUsage(id: ChatId): ContextUsage | undefined {
  const key = useStore(sessionStore, useMemo(() => contextUsageKey(id), [id]))
  return useMemo(() => {
    if (!key) return undefined
    const [used, window] = key.split('/').map(Number)
    return { used, window }
  }, [key])
}

/** What the session on screen holds: captures, uploads, downloads, test batches, refs (empty away from a session). */
export const useSessionArtifacts = (): SessionData['artifacts'] => useStore(sessionStore, (s) => s.open?.artifacts ?? NONE)

/** The agent's documents and folders in the session on screen. */
export const useAgentArtifacts = (): NonNullable<SessionData['agentArtifacts']> =>
  useStore(sessionStore, (s) => s.open?.agentArtifacts ?? NONE)

/** The user's comments on the agent's artifacts in the session on screen. */
export const useArtifactComments = (): NonNullable<SessionData['comments']> => useStore(sessionStore, (s) => s.open?.comments ?? NONE)

/** The user's comments on the project's files in the session on screen, by path (`commentCounts` for a tree). */
export const useFileComments = (): NonNullable<SessionData['fileComments']> => useStore(sessionStore, (s) => s.open?.fileComments ?? NONE)

/** Every loaded chat's attached ids in the session on screen, as one key (`attachedKey`; `parseAttachedKey` reads it). */
export { parseAttachedKey } from './select'
export const useAttachedKey = (): string => useStore(sessionStore, attachedKey)

/** The ids attached to a chat's next message in the session on screen (a streamed item keeps the same array). */
export const useChatAttached = (id: ChatId): string[] => useStore(sessionStore, (s) => s.open?.chats[id]?.attached ?? NONE)

/** Each loaded chat's pending requests in the session on screen, re-derived only when one is asked or answered. */
export function useChatPermissions(): Record<ChatId, Pick<ChatData, 'permissions'> | undefined> {
  const key = useStore(sessionStore, permissionsKey)
  return useMemo(() => {
    void key
    const chats = sessionStore.get().open?.chats ?? {}
    return Object.fromEntries(Object.entries(chats).map(([id, c]) => [id, { permissions: c.permissions }])) as Record<ChatId, Pick<ChatData, 'permissions'>>
  }, [key])
}
