import { activeChat, openChats } from '../../../shared/chats'
import type { ChatMeta, SessionMeta } from '../../../shared/core/sessions'
import type { ShownActivity } from '@/lib/activity'

/** A chat's queue still sends its messages on its own: between two of them the chat counts as working. */
const queueRuns = (chat: ChatMeta) => !!chat.queued && !chat.queuePaused

/**
 * What a chat shows on the sidebar card. Unlike `chatActivity` it knows a paused queue, and a chat whose queue still
 * runs stays working between its turns, so the card does not flash to the list (as Done) for a moment.
 */
export function chatLook(chat: ChatMeta): ShownActivity {
  if (chat.waiting) return chat.waitingFor === 'question' ? 'question' : 'waiting'
  if (chat.status === 'error') return 'error'
  if (chat.queued && chat.queuePaused) return 'paused'
  if (chat.status === 'running' || queueRuns(chat)) return 'working'
  return chat.unread ? 'finished' : 'none'
}

/**
 * Most urgent first: an approval, a question, an error, a paused queue, then "Done", then working. Everything that
 * waits on the user outranks a working chat, "Done" included: a session with one chat done and another at work is the
 * user's turn, so its card shows the time with a bold title ("Done" in the tooltip) and sits in the list (the spec's "several chats" mock-up).
 */
const LOOK_RANK: ShownActivity[] = ['waiting', 'question', 'error', 'paused', 'finished', 'working', 'none']

/**
 * The chat a session's status speaks about: the card's status slot and timer, the sidebar's order, and the chat a
 * click on the card opens. The most urgent open chat by `LOOK_RANK`; on a tie, or at rest, the active chat;
 * else the lowest slot.
 */
export function cardChat(meta: SessionMeta): ChatMeta {
  let best = activeChat(meta)
  let rank = LOOK_RANK.indexOf(chatLook(best))
  for (const chat of openChats(meta)) {
    const r = LOOK_RANK.indexOf(chatLook(chat))
    if (r < rank) [best, rank] = [chat, r]
  }
  return best
}

/** The session's look on the card; 'working' only when an agent runs and nothing in it waits on the user. */
export const sessionLook = (meta: SessionMeta): ShownActivity => chatLook(cardChat(meta))

/** The last time something happened in the session (a message sent, a turn ended): its order and its "3h". */
export const lastActivity = (meta: SessionMeta): number => meta.activityAt ?? meta.updatedAt

const MINUTE = 60_000
const HOUR = 60 * MINUTE
const DAY = 24 * HOUR

const dayMonth = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short' })
const dayMonthYear = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short', year: 'numeric' })

/** "now", "5m", "3h", "2d", then the day: "12 Nov" (in the user's locale), with the year when it is not this one. */
export function shortAge(at: number, now: number): string {
  const age = Math.max(0, now - at)
  if (age < MINUTE) return 'now'
  if (age < HOUR) return `${Math.floor(age / MINUTE)}m`
  if (age < DAY) return `${Math.floor(age / HOUR)}h`
  if (age < 7 * DAY) return `${Math.floor(age / DAY)}d`
  const date = new Date(at)
  return (date.getFullYear() === new Date(now).getFullYear() ? dayMonth : dayMonthYear).format(date)
}

/** How long a turn has run: "38s", "12m", "1h 5m". */
export function turnLength(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000))
  if (s < 60) return `${s}s`
  if (s < 3600) return `${Math.floor(s / 60)}m`
  return `${Math.floor(s / 3600)}h ${Math.floor((s % 3600) / 60)}m`
}

/** When the turn the card's timer counts started, while the card is working; unset otherwise. */
export function workingSince(meta: SessionMeta): number | undefined {
  const chat = cardChat(meta)
  return chatLook(chat) === 'working' ? chat.turnStartedAt : undefined
}

/** What the session waits on the user for, in the status slot's tooltip (the slot itself shows the time). */
const WORDS: Record<Exclude<ShownActivity, 'working' | 'none'>, string> = {
  waiting: 'Needs approval',
  question: 'Question',
  error: 'Error',
  paused: 'Queue paused',
  finished: 'Done'
}

/** The card's status slot: its look (a blue dot only while working), its text and its tooltip. */
export type CardStatus = { activity: ShownActivity; text: string; tooltip?: string }

/**
 * The card's status slot (line 1, right). No icon and no word on the card: the time since the last activity, at rest
 * and when it is the user's turn (the state's word, "Needs approval", "Question", "Error", "Queue paused" or "Done",
 * goes to the tooltip); while working, how long the turn has run ("38s", "12m"; empty without a start), tooltip
 * "Working".
 */
export function cardStatus(meta: SessionMeta, now: number): CardStatus {
  const chat = cardChat(meta)
  const activity = chatLook(chat)
  if (activity === 'working') return { activity, text: chat.turnStartedAt ? turnLength(now - chat.turnStartedAt) : '', tooltip: 'Working' }
  const text = shortAge(lastActivity(meta), now)
  return activity === 'none' ? { activity, text } : { activity, text, tooltip: WORDS[activity] }
}
