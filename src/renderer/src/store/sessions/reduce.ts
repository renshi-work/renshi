import { openChats } from '../../../../shared/chats'
import type { ChatsEvents } from '../../../../shared/contracts/chats'
import type { SessionsEvents } from '../../../../shared/contracts/sessions'
import type { FindingsEvents } from '../../../../features/findings/shared'
import type { AgentArtifactsEvents } from '../../../../features/agent-artifacts/shared'
import type { ProjectFilesEvents } from '../../../../features/project-files/shared'
import type { BrowsersEvents } from '../../../../features/browsers/shared'
import type { WireEvent } from '../../../../shared/ipc-contract'
import type { ChatId } from '../../../../shared/core/ids'
import type { ChatData, SessionData, SessionMeta } from '../../../../shared/core/sessions'
import type { AttachablesEvents } from '../../../../shared/contracts/attachables'

export type { ChatData, ChatId, SessionData, SessionMeta }

/** The events the store reads off `app:event` (`appEvents`): the sessions', chats', Attachables', findings', agent artifacts', project files' and browsers' contract events. */
export type StoreEvent =
  | WireEvent<'sessions', SessionsEvents>
  | WireEvent<'chats', ChatsEvents>
  | WireEvent<'findings', FindingsEvents>
  | WireEvent<'agentArtifacts', AgentArtifactsEvents>
  | WireEvent<'projectFiles', ProjectFilesEvents>
  | WireEvent<'browsers', BrowsersEvents>
  | WireEvent<'attachables', AttachablesEvents>

/**
 * The sessions as the renderer holds them: every session's meta for the sidebar, palette and apps, and the one session
 * on screen with its chats' state. Pure: nothing here touches `window` (src/renderer/src/store/sessions/store.ts does).
 */
export interface SessionsState {
  list: SessionMeta[]
  /** The session on screen, once main sent it (null while it loads, and away from sessions). */
  open: SessionData | null
}

export const NO_SESSIONS: SessionsState = { list: [], open: null }

/**
 * The state after one of main's events. A session's meta reaches the list whatever the session; everything else only
 * counts for the session on screen, and per-chat events only for chats whose state is loaded. Chats an event does not
 * touch keep their object. Events that are not about sessions' state leave it as it is.
 */
export function reduce(state: SessionsState, e: StoreEvent): SessionsState {
  if (e.type === 'sessions:meta') {
    const exists = state.list.some((s) => s.id === e.meta.id)
    // A draft (its first message not sent) is no session yet: shown while on screen, never listed.
    const list = e.meta.draft ? state.list : exists ? state.list.map((s) => (s.id === e.meta.id ? e.meta : s)) : [e.meta, ...state.list]
    const d = state.open
    if (!d || d.meta.id !== e.meta.id) return { ...state, list }
    // A closed or deleted chat's state goes; a new chat's is fetched (`missingChats`, chats:get).
    const open = new Set(openChats(e.meta).map((c) => c.id))
    const chats = Object.fromEntries(Object.entries(d.chats).filter(([id]) => open.has(id as ChatId))) as SessionData['chats']
    return { list, open: { ...d, meta: e.meta, chats } }
  }
  if (e.type === 'sessions:deleted') return { ...state, list: state.list.filter((s) => s.id !== e.sessionId) }
  const d = state.open
  if (!d || !('sessionId' in e) || d.meta.id !== e.sessionId) return state
  /** `d` with one open chat's state updated (events of chats not loaded are dropped). */
  const withChat = (chatId: ChatId, update: (chat: ChatData) => ChatData) => {
    const chat = d.chats[chatId]
    return chat ? { ...d, chats: { ...d.chats, [chatId]: update(chat) } } : d
  }
  const next = ((): SessionData => {
    switch (e.type) {
      case 'chats:item':
        return withChat(e.chatId, (c) => {
          const index = c.items.findIndex((i) => i.id === e.item.id)
          const items = index === -1 ? [...c.items, e.item] : c.items.map((i, n) => (n === index ? e.item : i))
          return { ...c, items }
        })
      case 'chats:state':
        return withChat(e.chatId, () => e.state)
      case 'findings:added':
        return { ...d, findings: [...d.findings, e.finding] }
      case 'chats:permission':
        return withChat(e.chatId, (c) => ({ ...c, permissions: [...c.permissions, e.request] }))
      case 'chats:permissionResolved':
        return withChat(e.chatId, (c) => ({ ...c, permissions: c.permissions.filter((p) => p.id !== e.requestId) }))
      case 'chats:queue':
        return withChat(e.chatId, (c) => ({ ...c, queue: e.queue, queuePaused: e.paused }))
      case 'chats:background':
        return withChat(e.chatId, (c) => ({ ...c, background: e.tasks }))
      case 'browsers:state':
        return { ...d, browsers: { ...d.browsers, [e.browserId]: e.state } }
      case 'attachables:changed': {
        const chats = { ...d.chats }
        // A chat whose list is the same keeps its object (its Chat re-renders only when its own state changed).
        for (const id of Object.keys(chats) as ChatId[]) {
          const attached = e.attached[id]
          if (attached && !sameIds(attached, chats[id].attached)) chats[id] = { ...chats[id], attached }
        }
        return { ...d, artifacts: e.artifacts, chats }
      }
      case 'agentArtifacts:changed':
        return { ...d, agentArtifacts: e.agentArtifacts, comments: e.comments }
      case 'projectFiles:commentsChanged':
        return { ...d, fileComments: e.comments }
      // Not state (`agentArtifacts:show`: SessionView shows the artifact), and other features' events on the raw
      // stream (`downloads:changed`…), which carry a session id too.
      default:
        return d
    }
  })()
  return next === d ? state : { ...state, open: next }
}

/** Open chats of the session on screen whose state is not loaded: opened or reopened after the session was. */
export function missingChats(state: SessionsState): ChatId[] {
  const d = state.open
  return d ? openChats(d.meta).filter((c) => !d.chats[c.id]).map((c) => c.id) : []
}

/** The state with a chat's state main sent (chats:get), when its session is still on screen and the chat still missing. */
export function withChatState(state: SessionsState, sessionId: string, chatId: ChatId, chat: ChatData): SessionsState {
  const d = state.open
  if (!d || d.meta.id !== sessionId || d.chats[chatId]) return state
  return { ...state, open: { ...d, chats: { ...d.chats, [chatId]: chat } } }
}

const sameIds = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((id, i) => id === b[i])
