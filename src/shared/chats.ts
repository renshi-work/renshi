import type { AgentArtifact } from '../features/agent-artifacts/shared'
import type { Finding } from '../features/findings/shared'
import { movesWithSession, type Attachable } from './attachables'
import type { ChatId } from './core/ids'
import type { ChatMeta, SessionMeta, SessionStatus } from './core/sessions'
import type { TranscriptItem } from './core/transcript'

/** Open chats per session; closed ones do not count. */
export const MAX_OPEN_CHATS = 6

/** A chat's state as its status icon reads it (`chatActivity`), or a session's summed up (`sessionStatus`). */
export interface ChatActivity {
  status: SessionStatus
  /** An agent is blocked on a permission prompt. */
  waiting?: boolean
  /** What it waits for: leave to use a tool, or the user's answer. */
  waitingFor?: 'approval' | 'question'
  /** An agent finished a turn while the user was looking elsewhere. */
  unread?: boolean
}

/** The session's open chats, by slot. */
export function openChats(meta: SessionMeta): ChatMeta[] {
  return meta.chats.filter((c) => !c.closedAt).sort((a, b) => a.slot - b.slot)
}

/** A chat named for a list of every session's chats: the session's title, "Session › Chat" when it has several open. */
export function chatTargetName(meta: SessionMeta, chat: Pick<ChatMeta, 'name'>): string {
  return meta.chats.filter((c) => !c.closedAt).length > 1 ? `${meta.title} › ${chat.name}` : meta.title
}

/**
 * Two or more open chats each drive one of the session's browsers: only then do the chat badges need their
 * colours, to tell at a glance which chat works in which browser. Otherwise every badge is neutral.
 */
export function chatsShareBrowsers(meta: SessionMeta): boolean {
  const open = new Set(openChats(meta).map((c) => c.id))
  const drivers = new Set((meta.browsers ?? []).flatMap((b) => (b.driver && open.has(b.driver) ? [b.driver] : [])))
  return drivers.size > 1
}

/** Whether an open chat can be closed, among `openCount` open chats: the last one stays, and so does one whose agent is working. */
export const chatClosable = (chat: Pick<ChatMeta, 'status'>, openCount: number): boolean => openCount > 1 && chat.status !== 'running'

/** What the session bar's chat side shows. */
export interface ChatBarLayout {
  /** The open chats as pills: from two chats on (one chat has no pill). */
  pills: boolean
  /** The "+ New chat" button, by name: with one chat. */
  newChat: boolean
  /** The bare + after the pills: from two chats on (at the limit it says why on a click). */
  plus: boolean
  /** The open chats are at `MAX_OPEN_CHATS`. */
  full: boolean
  /** The Closed chats button: whenever chats were closed. */
  closedChats: boolean
}

export function chatBarLayout(open: readonly ChatMeta[], closed: readonly ChatMeta[]): ChatBarLayout {
  const several = open.length > 1
  return { pills: several, newChat: !several, plus: several, full: open.length >= MAX_OPEN_CHATS, closedChats: closed.length > 0 }
}

/** The session's closed chats, most recently closed first. */
export function closedChats(meta: SessionMeta): ChatMeta[] {
  return meta.chats.filter((c) => c.closedAt).sort((a, b) => (b.closedAt ?? 0) - (a.closedAt ?? 0))
}

/** The session's other open chats, by slot. */
export function otherChats(meta: SessionMeta, chatId: ChatId): ChatMeta[] {
  return openChats(meta).filter((c) => c.id !== chatId)
}

/** The open chat `offset` places from `chatId` in slot order, wrapping around (`chatId` itself with one chat). */
export function neighbourChat(meta: SessionMeta, chatId: ChatId, offset: number): ChatMeta | undefined {
  const chats = openChats(meta)
  if (!chats.length) return undefined
  const at = chats.findIndex((c) => c.id === chatId)
  if (at === -1) return chats[0]
  return chats[(at + offset + chats.length) % chats.length]
}

/** The chat shown with the session (its first open chat if the saved one is gone). */
export function activeChat(meta: SessionMeta): ChatMeta {
  return meta.chats.find((c) => c.id === meta.activeChat && !c.closedAt) ?? openChats(meta)[0] ?? meta.chats[0]
}

/** The worst of its chats' states: waiting > running > error, and unread when any is. */
export function sessionStatus(meta: SessionMeta): Required<Omit<ChatActivity, 'waitingFor'>> {
  const chats = openChats(meta)
  const status: SessionStatus = chats.some((c) => c.status === 'running')
    ? 'running'
    : chats.some((c) => c.status === 'error')
      ? 'error'
      : 'idle'
  return { status, waiting: chats.some((c) => c.waiting), unread: chats.some((c) => c.unread) }
}

/** What a status icon shows, most urgent first: an agent asking for an approval, one asking the user a question, one
 * stopped with an error, one at work, one that finished while the user looked elsewhere; else nothing. */
export type Activity = 'waiting' | 'question' | 'error' | 'working' | 'finished' | 'none'

const ACTIVITY_RANK: Activity[] = ['waiting', 'question', 'error', 'working', 'finished', 'none']

/** A chat's status icon. */
export function chatActivity(chat: ChatActivity): Activity {
  if (chat.waiting) return chat.waitingFor === 'question' ? 'question' : 'waiting'
  if (chat.status === 'error') return 'error'
  if (chat.status === 'running') return 'working'
  return chat.unread ? 'finished' : 'none'
}

/** A session's status icon: the most urgent of its open chats', so a working chat never hides another's error. */
export function sessionActivity(meta: SessionMeta): Activity {
  const shown = new Set(openChats(meta).map(chatActivity))
  return ACTIVITY_RANK.find((a) => shown.has(a)) ?? 'none'
}

/** How long a session stays quiet before it settles by itself. */
export const SETTLE_AFTER_MS = 14 * 24 * 60 * 60 * 1000

/** An open chat of the session works or waits for the user. */
export function sessionBusy(meta: SessionMeta): boolean {
  return openChats(meta).some((c) => c.status === 'running' || c.waiting)
}

/**
 * The session needs the user: an open chat's agent waits for an approval or an answer, or stopped with an error. The
 * one rule behind the project chip's dot, the hidden sidebar's dot and the settle guard (`settleRefusal`).
 */
export function needsYou(meta: Pick<SessionMeta, 'chats'>): boolean {
  return meta.chats.some((c) => !c.closedAt && (c.waiting || c.status === 'error'))
}

/**
 * Why the session cannot be settled now (by hand, by itself or when its pull request closes), or undefined when it
 * can: an agent works, it needs the user (`needsYou`), or a queue still holds messages (paused, or about to send).
 */
export function settleRefusal(meta: SessionMeta): string | undefined {
  if (needsYou(meta)) return 'Answer the agent before settling this session.'
  if (sessionBusy(meta)) return 'Wait for the agent to finish before settling this session.'
  if (openChats(meta).some((c) => c.queued)) return 'Send or clear the queued messages before settling this session.'
  return undefined
}

/**
 * The automatic settle rule checked at launch and hourly: nothing happened in the session for `SETTLE_AFTER_MS`; never
 * while an open chat is unread or `settleRefusal` refuses. (A pull request settles it when main sees it merged or
 * closed: `Session.pullRequestSeen`.)
 */
export function shouldAutoSettle(meta: SessionMeta, now: number): boolean {
  if (meta.settledAt || settleRefusal(meta) || openChats(meta).some((c) => c.unread)) return false
  return now - (meta.activityAt ?? meta.updatedAt) >= SETTLE_AFTER_MS
}

/** An agent of the session is working. */
export function sessionRunning(meta: SessionMeta): boolean {
  return meta.chats.some((c) => !c.closedAt && c.status === 'running')
}

/**
 * A chat's generated name: the keys of the app items its first message carried, else its words, else "Chat n".
 */
export function autoChatName(slot: number, { keys = [], prompt }: { keys?: string[]; prompt?: string } = {}): string {
  if (keys.length) return keys.length === 1 ? keys[0] : `${keys[0]} +${keys.length - 1}`
  const text = prompt?.replace(/\s+/g, ' ').trim()
  return text ? text.slice(0, 48) : `Chat ${slot}`
}

/** The lowest slot no chat of the session holds (closed chats keep theirs); past 6 when all are taken. */
export function nextSlot(chats: Pick<ChatMeta, 'slot'>[]): number {
  const taken = new Set(chats.map((c) => c.slot))
  let slot = 1
  while (taken.has(slot)) slot++
  return slot
}

/**
 * The other sessions working in the project folder with `meta` (neither in a separate copy) whose agent is running or
 * waiting for an answer right now: whom the briefing names, and why the "ask the agent" git actions are hidden.
 */
export function folderPeers(meta: SessionMeta, sessions: SessionMeta[]): SessionMeta[] {
  if (meta.worktree) return []
  return sessions.filter(
    (s) => s.id !== meta.id && !s.worktree && s.cwd === meta.cwd && openChats(s).some((c) => c.status === 'running' || c.waiting)
  )
}

/** The title of a session nobody named yet: the first message's words replace it. */
export const NEW_SESSION_TITLE = 'New session'

/** What Create app titled its session while it made one before any message: such sessions are still untitled. */
export const NEW_APP_TITLE = 'New app'

/** A title nobody chose: "New session" or "New app". */
export const isPlaceholderTitle = (title: string) => title === NEW_SESSION_TITLE || title === NEW_APP_TITLE

/** The conversation started (open or closed chat): its profile is fixed from then on. */
export const chatStarted = (meta: ChatMeta, data: { items: TranscriptItem[] } | undefined): boolean =>
  !!meta.providerSessionId || !!data?.items.some((i) => i.kind === 'user')

/**
 * An open chat nothing was said in yet: not started, nothing attached to its next message, not sending. The chat
 * tabs' + shows such a chat rather than making another, and closing one deletes it (main's `Session.closeChat`,
 * unless the renderer says it holds a draft): it never piles up under Closed chats. `workItems`: started on a ticket
 * in the Inbox vQA had. A branched chat is never empty (it holds another chat's turns): see `chatUnsentBranch`.
 */
export const chatEmpty = (meta: ChatMeta, data: { items: TranscriptItem[]; attached?: string[] } | undefined): boolean =>
  !meta.closedAt &&
  !meta.branch &&
  !chatStarted(meta, data) &&
  !('workItems' in meta) &&
  !data?.attached?.length &&
  meta.status !== 'running'

/**
 * An open chat made from another one ("New chat from here", Edit) that nothing was sent in yet: its transcript holds
 * only the copied turns (variables entered for the agent, which carried on, count as sent). Closing one deletes it, draft or not (main's `Session.closeChat`): the draft is the edited
 * copy of a message still in the source chat, so closing it is the cancel.
 */
export const chatUnsentBranch = (meta: ChatMeta, data: { items: TranscriptItem[] } | undefined): boolean =>
  !meta.closedAt &&
  !!meta.branch &&
  meta.status !== 'running' &&
  !(data?.items ?? []).slice(meta.branch.items).some((i) => i.kind === 'user' || (i.kind === 'notice' && i.resumed))

type SessionState = {
  meta: SessionMeta
  findings: Finding[]
  artifacts: Attachable[]
  agentArtifacts: AgentArtifact[]
  fileComments?: unknown[]
  chats: Record<ChatId, { items: TranscriptItem[] } | undefined>
}

/**
 * A session nothing happened in yet (computed, never stored): one chat that has not started, nothing captured,
 * uploaded, downloaded or written, the title untouched, no browser but private ones. `quickStart` reopens it rather than
 * making another, and a launch deletes it (main's `Session.blank` also wants empty notes, and the launch a clean worktree).
 */
export const sessionBlank = (data: SessionState): boolean => sessionMovable(data) && !data.artifacts.length

/**
 * The conversation has started: a chat's agent ran, or a user message is in a loaded chat. Not the same as no longer
 * `sessionMovable` (a renamed session, one started on a work item, a finding): those have not started.
 */
export function sessionStarted(data: Pick<SessionState, 'meta' | 'chats'>): boolean {
  return (
    data.meta.chats.some((c) => !!c.providerSessionId) ||
    Object.values(data.chats).some((c) => c?.items.some((i) => i.kind === 'user'))
  )
}

/**
 * Its environment and folder can still change (`sessions:reconfigure`): a blank session, or one whose first message,
 * not sent yet, holds apps' items (Start session), which move with it; a draft until it is sent.
 */
export function sessionMovable(data: SessionState): boolean {
  const { meta } = data
  // A draft has no folder or branch yet, whatever is attached: only its creation holds its place still.
  if (meta.draft) return meta.chats.every((c) => c.status !== 'running')
  return (
    isPlaceholderTitle(meta.title) &&
    meta.chats.length === 1 &&
    // `workItems`: started on a ticket in the Inbox vQA had, so a launch never deletes it.
    meta.chats.every((c) => !c.closedAt && !c.providerSessionId && !('workItems' in c) && c.status !== 'running') &&
    !Object.values(data.chats).some((c) => c?.items.some((i) => i.kind === 'user')) &&
    !data.findings.length &&
    data.artifacts.every((a) => movesWithSession(a) && !a.sent) &&
    !data.agentArtifacts.length &&
    // Comments on this folder's files: another folder would lose them.
    !data.fileComments?.length &&
    // So would the files the user edited in it.
    !meta.filesEdited &&
    (meta.browsers ?? []).every((b) => b.kind === 'private')
  )
}
