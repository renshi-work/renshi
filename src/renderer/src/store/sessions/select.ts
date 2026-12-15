import { activeChat, otherChats, sessionMovable, sessionStarted } from '../../../../shared/chats'
import type { ChatMeta } from '../../../../shared/core/sessions'
import type { ChatId } from '../../../../shared/core/ids'
import type { PermissionRequest } from '../../../../shared/core/transcript'
import type { ChatData, SessionData, SessionMeta, SessionsState } from './reduce'

// Narrow, pure reads of the session on screen. `s.open` is a new object on every streamed item: a component that only
// needs one of these re-renders when it changes, not per item. Each returns a part of the state or a primitive.

/** `next`, with the objects of `last` wherever they hold the same values (main's meta is plain data). */
function share<T>(last: T, next: T): T {
  if (Object.is(last, next)) return last
  if (Array.isArray(last) && Array.isArray(next)) {
    const items = next.map((v: unknown, i) => share(last[i], v))
    return (items.length === last.length && items.every((v, i) => v === last[i]) ? last : items) as T
  }
  if (isPlain(last) && isPlain(next)) {
    const keys = Object.keys(next)
    const out = Object.fromEntries(keys.map((k) => [k, share(last[k], next[k])]))
    return (keys.length === Object.keys(last).length && keys.every((k) => out[k] === last[k]) ? last : out) as T
  }
  return next
}
const isPlain = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && Object.getPrototypeOf(v) === Object.prototype

/**
 * A session's meta as the screens read it: without the chats' context usage, which moves after each assistant message
 * and which only the ring reads (`contextUsageKey`), and with `last`'s objects wherever nothing changed. Main sends a
 * new meta for any change; this is what keeps the sidebar, the session view and its chats from rendering again for it.
 */
export function shareMeta(last: SessionMeta | undefined, next: SessionMeta): SessionMeta {
  const plain = { ...next, chats: next.chats.map(({ contextUsage: _, ...chat }) => chat) }
  return last ? share(last, plain) : plain
}

// Each meta main sent, shared once (the selectors run on every store change), and the last of each session.
const sharedMeta = new WeakMap<SessionMeta, SessionMeta>()
const lastMeta = new Map<string, SessionMeta>()
function stableMeta(meta: SessionMeta): SessionMeta {
  let shared = sharedMeta.get(meta)
  if (!shared) {
    shared = shareMeta(lastMeta.get(meta.id), meta)
    sharedMeta.set(meta, shared)
    lastMeta.set(meta.id, shared)
  }
  return shared
}
const sharedLists = new WeakMap<SessionMeta[], SessionMeta[]>()
let lastList: SessionMeta[] = []

/** Every session's meta (`shareMeta`): the same list while no session changed but for its context usage. */
export function selectSessionList(s: SessionsState): SessionMeta[] {
  let list = sharedLists.get(s.list)
  if (!list) {
    const next = s.list.map(stableMeta)
    list = next.length === lastList.length && next.every((m, i) => m === lastList[i]) ? lastList : next
    sharedLists.set(s.list, list)
    lastList = list
  }
  return list
}

/** The session on screen's meta (null away from sessions, `shareMeta`): changes on `sessions:meta`, not on items. */
export const selectOpenMeta = (s: SessionsState): SessionMeta | null => (s.open ? stableMeta(s.open.meta) : null)

/** A chat's context usage as `used/window` ('' before the first), for the ring: the one part `shareMeta` leaves out. */
export const contextUsageKey =
  (chatId: ChatId) =>
  (s: SessionsState): string => {
    const usage = s.open?.meta.chats.find((c) => c.id === chatId)?.contextUsage
    return usage ? `${usage.used}/${usage.window}` : ''
  }

/** Its browsers' live state (`browsers:state`). */
export const selectBrowsers = (s: SessionsState): SessionData['browsers'] | undefined => s.open?.browsers

/** Whether its environment and branch can still change (`sessionMovable`), as a boolean. */
export const selectMovable = (s: SessionsState): boolean => !!s.open && sessionMovable(s.open)

/** Whether its conversation has started (`sessionStarted`), as a boolean. */
export const selectStarted = (s: SessionsState): boolean => !!s.open && sessionStarted(s.open)

/** What a chat holds besides its transcript. */
export type ChatPart = Exclude<keyof ChatData, 'items'>

/**
 * One part of a chat's state (undefined until the chat is loaded). The reducer keeps each part's object when it does
 * not touch it, so a streamed item (`items` only) leaves them all as they were: the composer reads these, not the chat.
 */
export const selectChatPart =
  <K extends ChatPart>(chatId: ChatId, part: K) =>
  (s: SessionsState): ChatData[K] | undefined =>
    s.open?.chats[chatId]?.[part]

/** A chat other than the active one, blocked on the user, with the request it waits on. */
export interface Waiting {
  chat: ChatMeta
  request: PermissionRequest
}

/** The other open chats blocked on the user: questions and keys in every mode, approvals except in Full access. */
export function waitingElsewhere(meta: SessionMeta, chats: SessionData['chats']): Waiting[] {
  return otherChats(meta, activeChat(meta).id).flatMap((c) => waitingOn(c, chats))
}

function waitingOn(c: ChatMeta, chats: SessionData['chats']): Waiting[] {
  const request = chats[c.id]?.permissions.find((p) => p.questions || p.appKey || c.permissionMode !== 'bypass')
  return request ? [{ chat: c, request }] : []
}

/** Every open chat blocked on the user, the active one first (`waitingElsewhere`'s rule): the browser's full screen hides them all. */
export function waitingChats(meta: SessionMeta, chats: SessionData['chats']): Waiting[] {
  const active = activeChat(meta)
  return [active, ...otherChats(meta, active.id)].flatMap((c) => waitingOn(c, chats))
}

/** `waitingChats` as a primitive, for `useStore`. */
export function waitingChatsKey(s: SessionsState): string {
  return s.open ? waitingChats(s.open.meta, s.open.chats).map((w) => `${w.chat.id}:${w.request.id}`).join('|') : ''
}

/** `waitingElsewhere` as a primitive (`chatId:requestId` joined), for `useStore`: the list itself is derived from it. */
export function waitingKey(s: SessionsState): string {
  return s.open ? waitingElsewhere(s.open.meta, s.open.chats).map((w) => `${w.chat.id}:${w.request.id}`).join('|') : ''
}

/**
 * Every open chat's pending requests (`chatId:requestId,…` joined), for `useStore`: the browsers' waiting dots read
 * their drivers' permissions, which a streamed item leaves as they were.
 */
export function permissionsKey(s: SessionsState): string {
  if (!s.open) return ''
  return Object.entries(s.open.chats)
    .filter(([, chat]) => chat?.permissions.length)
    .map(([id, chat]) => `${id}:${chat!.permissions.map((p) => p.id).join(',')}`)
    .join('|')
}

/**
 * Every loaded chat's attached ids in the session on screen, as one key (a line per chat: its id, a tab, the ids in
 * order): a string, so a hook re-renders only when an attachment comes or goes. Empty with no session open.
 */
export function attachedKey(s: SessionsState): string {
  return Object.entries(s.open?.chats ?? {})
    .map(([id, c]) => `${id}\t${c.attached.join(' ')}`)
    .join('\n')
}

/** The chats and their attached ids, from `attachedKey`. */
export const parseAttachedKey = (key: string): { id: ChatId; attached: string[] }[] =>
  key
    ? key.split('\n').map((line) => {
        const [id, ids] = line.split('\t')
        return { id: id as ChatId, attached: ids ? ids.split(' ') : [] }
      })
    : []
