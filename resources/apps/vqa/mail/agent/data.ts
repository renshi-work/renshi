import { format } from 'date-fns'
import { personName, placePath, type Action, type AgentAction, type AgentSet, type AgentSetItem, type AgentSetItemState, type Draft, type ListQuery } from '../types'

/**
 * The chat's pages' logic without a screen (`/agent/list`, `/agent/review`, `/agent/action`): what a tool's saved data
 * names, where a review stands, and the short lines each page tells the agent (`chat.setContext`). Pure, so
 * `mail-agent-pages.test.ts` reads it.
 */

const isObject = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x)

const isSet = (x: unknown): x is AgentSet => isObject(x) && typeof x.id === 'string' && Array.isArray(x.items) && typeof x.count === 'number'

const isAction = (x: unknown): x is AgentAction => isObject(x) && typeof x.id === 'string' && typeof x.state === 'string' && isObject(x.action) && typeof x.count === 'number'

/** The set a call's data holds as it was saved with the call (`search_mail`, `draft_replies`): the set, or `{ set }`. */
export function savedSet(data: unknown): AgentSet | undefined {
  if (isSet(data)) return data
  if (isObject(data) && isSet(data.set)) return data.set
  return undefined
}

/** The id of the set a call's data names: the set's own, or `{ set: id }` / `{ setId }`. */
export function setIdOf(data: unknown): string | undefined {
  const saved = savedSet(data)
  if (saved) return saved.id
  if (!isObject(data)) return undefined
  if (typeof data.set === 'string') return data.set
  if (typeof data.setId === 'string') return data.setId
  return undefined
}

/** The action a call's data holds as saved (`archive`, `move`…): the action, or `{ action }`. */
export function savedAction(data: unknown): AgentAction | undefined {
  if (isAction(data)) return data
  if (isObject(data) && isAction(data.action)) return data.action
  return undefined
}

/** The id of the action a call's data names. */
export function actionIdOf(data: unknown): string | undefined {
  const saved = savedAction(data)
  if (saved) return saved.id
  if (!isObject(data)) return undefined
  if (typeof data.action === 'string') return data.action
  if (typeof data.actionId === 'string') return data.actionId
  return undefined
}

/** "1 conversation", "12 conversations". */
export const conversationsText = (n: number) => `${n.toLocaleString('en-GB')} ${n === 1 ? 'conversation' : 'conversations'}`

// ---- the reply review

export interface ReviewCounts {
  total: number
  open: number
  /** Gone (a reply being sent is `sending` until it went). */
  sent: number
  /** Held for Undo (`sendAt`), whatever its state says. */
  sending: number
  /** Saved as a draft (the `keep` step of pages opened before Skip kept the draft). */
  kept: number
  /** Left in Drafts. */
  skipped: number
  archived: number
}

export function countsOf(items: Pick<AgentSetItem, 'state' | 'sendAt'>[]): ReviewCounts {
  const c: ReviewCounts = { total: items.length, open: 0, sent: 0, sending: 0, kept: 0, skipped: 0, archived: 0 }
  for (const item of items) {
    if (item.sendAt != null) c.sending += 1
    else c[item.state] += 1
  }
  return c
}

/** What became of the replies, in the order said: "2 sent · 1 sending · 1 in Drafts · 1 archived". */
export function summaryParts(c: ReviewCounts): { count: number; word: string }[] {
  const parts = [
    { count: c.sent, word: 'sent' },
    { count: c.sending, word: 'sending' },
    { count: c.kept + c.skipped, word: 'in Drafts' },
    { count: c.archived, word: 'archived' }
  ]
  return parts.filter((p) => p.count > 0)
}

/** The summary's line of words (nothing done yet: ''). */
export const tallyText = (c: ReviewCounts): string => summaryParts(c).map((p) => `${p.count} ${p.word}`).join(' · ')

/** The summary's head: "5 replies". */
export const repliesText = (n: number) => `${n.toLocaleString('en-GB')} ${n === 1 ? 'reply' : 'replies'}`

/** The progress line's start: "4 of 8". */
/**
 * The review's editor saves this long after the last key: in a chat, a page's own write is refused more than 5 s after
 * the user's last press or key, so the save never waits for the page to go.
 */
export const REVIEW_SAVE_MS = 1000

export const positionText = (index: number, total: number) => `${Math.min(index + 1, total)} of ${total}`

/** The next conversation still open from `from` (that one included), going round; -1 when none is. */
export function nextOpen(items: Pick<AgentSetItem, 'state'>[], from = 0): number {
  for (let i = 0; i < items.length; i++) {
    const at = (from + i) % items.length
    if (items[at].state === 'open') return at
  }
  return -1
}

/** Every conversation was answered, kept, skipped or archived: the review shows its summary. */
export const reviewDone = (items: Pick<AgentSetItem, 'state'>[]) => items.length > 0 && items.every((i) => i.state !== 'open')

/** A conversation's state as the summary says it. */
export const STATE_LABEL: Record<AgentSetItemState, string> = {
  open: 'Not answered',
  sent: 'Sent',
  kept: 'In Drafts',
  skipped: 'In Drafts',
  archived: 'Archived'
}

/**
 * Who a reply goes to, said only when it goes to more people than the one who wrote (the email's line says them):
 * "To Rui Tavares · Cc Dana Whitlock, quay-ops@harbourline.example"; else ''.
 */
export function recipientsLine({ to, cc }: Pick<Draft, 'to' | 'cc'>): string {
  if (to.length + cc.length < 2) return ''
  return [to.length ? `To ${to.map(personName).join(', ')}` : '', cc.length ? `Cc ${cc.map(personName).join(', ')}` : ''].filter(Boolean).join(' · ')
}

/** Where the draft stands, in the buttons' row: "Saved in Drafts 15:49", "Edited · saved in Drafts 15:52", "Edited". */
export function savedText(savedAt: number | undefined, edited: boolean): string {
  if (savedAt == null) return edited ? 'Edited' : ''
  return `${edited ? 'Edited · saved' : 'Saved'} in Drafts ${format(savedAt, 'HH:mm')}`
}

/** What the review page tells the agent: "on 4 of 8 · sent 2 · kept 1 · the user edited draft d_4". */
export function reviewContext({
  items,
  index,
  edited = [],
  changing
}: {
  items: Pick<AgentSetItem, 'state' | 'draft' | 'subject' | 'sendAt'>[]
  index: number
  /** The drafts the user changed in the page. */
  edited?: string[]
  /** The draft whose change the user asked for, not come yet. */
  changing?: string
}): string {
  const c = countsOf(items)
  const parts: string[] = []
  if (reviewDone(items)) parts.push(`review done (${c.total})`)
  else {
    const on = items[index]
    parts.push(`on ${positionText(index, c.total)}${on?.draft ? ` (draft ${on.draft})` : ''}`)
  }
  // Being sent: the user can still undo it.
  if (c.sent) parts.push(`sent ${c.sent}`)
  if (c.sending) parts.push(`sending ${c.sending} (the user can still undo)`)
  if (c.kept) parts.push(`kept ${c.kept}`)
  if (c.skipped) parts.push(`skipped ${c.skipped}`)
  if (c.archived) parts.push(`archived ${c.archived}`)
  if (edited.length) parts.push(`the user edited ${edited.length === 1 ? 'draft' : 'drafts'} ${edited.join(', ')}`)
  if (changing) parts.push(`waiting for your change to draft ${changing}`)
  return parts.join(' · ')
}

/** The message Ask for changes sends to the chat, as the user's. */
export function changeMessage(subject: string, draft: string | undefined, words: string): string {
  const title = subject.trim() || 'No subject'
  return `Change the reply for “${title}”${draft ? ` (draft ${draft})` : ''}: ${words.trim()}`
}

// ---- the Conversations page

/** A search's page in Mail (`/inbox?q=…`, `&all=1`, `&tab=unread`): the whole of what the agent's set came from. */
export function queryPath(query: ListQuery): string {
  const params = new URLSearchParams()
  if (query.unread) params.set('tab', 'unread')
  if (query.q?.trim()) params.set('q', query.q.trim())
  if (query.everywhere) params.set('all', '1')
  const search = params.toString()
  return `${placePath(query.place)}${search ? `?${search}` : ''}`
}

/** What the Conversations page tells the agent: what the user did from it. */
export function listContext(total: number, done: { subject: string; said: string }[]): string {
  const head = `showing ${conversationsText(total)}`
  if (!done.length) return head
  return [head, ...done.slice(-10).map((d) => `the user ${d.said.toLowerCase()}: “${d.subject.trim() || 'No subject'}”`)].join(' · ')
}

// ---- the Confirm card

export interface ActionWords {
  /** "Archive 12 conversations?" */
  question: string
  /** The button: "Archive". */
  button: string
  /** Once done: "Archived 12 conversations". */
  done: string
}

/** How the Confirm card says an action on `count` conversations. */
export function actionWords(action: Action, count: number): ActionWords {
  const n = conversationsText(count)
  switch (action.kind) {
    case 'archive':
      return { question: `Archive ${n}?`, button: 'Archive', done: `Archived ${n}` }
    case 'delete':
      return { question: `Delete ${n}?`, button: 'Delete', done: `Moved ${n} to Trash` }
    case 'deleteForGood':
      return { question: `Delete ${n} for good?`, button: 'Delete for good', done: `Deleted ${n} for good` }
    case 'spam':
      return { question: `Mark ${n} as spam?`, button: 'Mark as spam', done: `Marked ${n} as spam` }
    case 'notSpam':
      return { question: `Move ${n} out of Spam?`, button: 'Not spam', done: `Moved ${n} to the Inbox` }
    case 'inbox':
      return { question: `Move ${n} to the Inbox?`, button: 'Move to Inbox', done: `Moved ${n} to the Inbox` }
    case 'move':
      return { question: `Move ${n} to ${action.folder}?`, button: 'Move', done: `Moved ${n} to ${action.folder}` }
    case 'label':
      return { question: `Add ${n} to ${action.folder}?`, button: 'Add', done: `Added ${n} to ${action.folder}` }
    case 'read':
      return action.read
        ? { question: `Mark ${n} as read?`, button: 'Mark as read', done: `Marked ${n} as read` }
        : { question: `Mark ${n} as unread?`, button: 'Mark as unread', done: `Marked ${n} as unread` }
    case 'star':
      return action.star
        ? { question: `Star ${n}?`, button: 'Star', done: `Starred ${n}` }
        : { question: `Remove the star from ${n}?`, button: 'Remove star', done: `Removed the star from ${n}` }
  }
}

/**
 * What the Confirm card tells the agent, by the action's state. `asked`: it waited for the user's Confirm (one on at
 * most 5 conversations was done at once).
 */
export function actionContext(action: Pick<AgentAction, 'action' | 'count' | 'state'>, { asked = true }: { asked?: boolean } = {}): string {
  const words = actionWords(action.action, action.count)
  switch (action.state) {
    case 'pending':
      return `waiting for the user to confirm: ${words.question}`
    case 'done':
      return asked ? `the user confirmed: ${words.done.toLowerCase()} (Undo is offered)` : `done: ${words.done.toLowerCase()} (Undo is offered)`
    case 'undone':
      return asked ? `the user confirmed, then undid it: nothing changed` : `the user undid it: nothing changed`
    case 'cancelled':
      return `the user cancelled: nothing changed`
    case 'expired':
      return `not confirmed in time: nothing changed`
  }
}
