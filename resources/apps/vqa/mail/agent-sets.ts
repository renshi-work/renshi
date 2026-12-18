import { db } from '@renshi/server'
import { randomBytes } from 'node:crypto'
import { Stopped, actOnThreads, canUndo, undo as runUndo } from './actions'
import { draftOf, revertDraft, saveDraft, sendDraft, undoSend } from './compose'
import { receivedOf, rowsOf } from './lists'
import { marks } from './store'
import type { AccountId, Action, Draft, AgentAction, AgentActionState, AgentSet, AgentSetItem, AgentSetItemState, ListQuery, ListRow, Place, ReviewStep } from './types'

/**
 * What the agent hands over in a chat (`mcp/mail.ts`), kept so its pages there and Mail's `/set/<id>` show it after a
 * reload: the conversations it found or answered (`agent_sets`), the actions it asked for (`agent_actions`).
 */

/** How long a set opens in Mail (`/set/<id>`): then it is gone (404). */
export const SET_DAYS = 30
/** A set lists this many of its conversations; the agent reads the rest with `list_conversations`. */
export const SET_ITEMS = 50
/** An action from the agent on more conversations than this waits for the user's Confirm, unless they were asked. */
export const CONFIRM_ABOVE = 5
/** A pending action left this long is no longer confirmed. */
const PENDING_FOR = 24 * 60 * 60_000

const newId = () => randomBytes(6).toString('base64url')

interface SetRecord {
  id: string
  kind: 'list' | 'review'
  title: string
  query: string | null
  count: number
  chat: string | null
  createdAt: number
  expiresAt: number
}

interface ItemRecord {
  position: number
  account: AccountId
  thread: string
  subject: string
  people: string
  snippet: string
  at: number
  draft: string | null
  state: AgentSetItemState
}

/** A conversation of a set: its account and thread, its row as found, and the agent's draft for it. */
export interface NewItem {
  account: AccountId
  thread: string
  row?: ListRow
  draft?: string
}

export function createSet(set: { kind: 'list' | 'review'; title: string; query?: ListQuery; count: number; items: NewItem[]; chat?: string }): AgentSet {
  const id = newId()
  const now = Date.now()
  db.run('INSERT INTO agent_sets (id, kind, title, query, count, chat, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)', [
    id,
    set.kind,
    set.title.trim().slice(0, 120) || (set.kind === 'review' ? 'Replies to review' : 'Conversations'),
    set.query ? JSON.stringify(set.query) : null,
    set.count,
    set.chat ?? null,
    now,
    now + SET_DAYS * 24 * 60 * 60_000
  ])
  const rows = rowsOf(set.items.filter((i) => !i.row).map((i) => i.thread))
  const received = set.kind === 'review' ? receivedOf(set.items.map((i) => i.thread)) : undefined
  set.items.slice(0, SET_ITEMS).forEach((item, position) => {
    const row = shown(item.row ?? rows.get(item.thread), received?.get(item.thread))
    db.run('INSERT INTO agent_set_items (set_id, position, account, thread, subject, people, snippet, at, draft) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)', [
      id,
      position,
      item.account,
      item.thread,
      row?.subject ?? '',
      row?.people ?? '',
      row?.snippet ?? '',
      row?.at ?? 0,
      item.draft ?? null
    ])
  })
  return agentSet(id)!
}

/** A set as its pages show it: each conversation as it is now, else as it was found ("No longer in this mailbox"). */
export function agentSet(id: string): AgentSet | null {
  const record = db.query<SetRecord>('SELECT id, kind, title, query, count, chat, created_at AS createdAt, expires_at AS expiresAt FROM agent_sets WHERE id = ?', [id])[0]
  if (!record) return null
  if (record.expiresAt < Date.now()) {
    forgetSet(id)
    return null
  }
  const items = db.query<ItemRecord>('SELECT position, account, thread, subject, people, snippet, at, draft, state FROM agent_set_items WHERE set_id = ? ORDER BY position', [id])
  const rows = rowsOf(items.map((i) => i.thread))
  const received = record.kind === 'review' ? receivedOf(items.map((i) => i.thread)) : undefined
  return {
    id: record.id,
    kind: record.kind,
    title: record.title,
    ...(record.query && { query: JSON.parse(record.query) as ListQuery }),
    count: record.count,
    items: items.map((i): AgentSetItem => {
      const row = shown(rows.get(i.thread), received?.get(i.thread))
      // A draft sent or discarded elsewhere: the item says so by its state, or loses it.
      const found = i.draft ? draftOf(i.draft) : undefined
      const draft = found ? i.draft! : undefined
      return {
        thread: i.thread,
        account: i.account,
        subject: row?.subject ?? i.subject,
        people: row?.people ?? i.people,
        snippet: row?.snippet ?? i.snippet,
        at: row?.at ?? i.at,
        unread: row?.unread ?? false,
        ...(draft && { draft }),
        state: i.state,
        ...(!row && { gone: true }),
        ...(found?.sendAt != null && { sendAt: found.sendAt })
      }
    }),
    createdAt: record.createdAt,
    expiresAt: record.expiresAt
  }
}

/**
 * A review's conversation is shown by what was received (`receivedOf`): who wrote, and the email answered, never the
 * user's own draft or sent reply, nor their own address among the people.
 */
function shown(row: ListRow | undefined, received: { people: string; snippet: string; at: number } | undefined): ListRow | undefined {
  return row && received ? { ...row, ...received } : row
}

function forgetSet(id: string) {
  db.run('DELETE FROM agent_set_items WHERE set_id = ?', [id])
  db.run('DELETE FROM agent_sets WHERE id = ?', [id])
}

/** The latest review set of a chat (`review_status` without a set). */
export function latestReview(chat?: string): AgentSet | null {
  const found = db.query<{ id: string }>(
    `SELECT id FROM agent_sets WHERE kind = 'review'${chat ? ' AND chat = ?' : ''} ORDER BY created_at DESC LIMIT 1`,
    chat ? [chat] : []
  )[0]
  return found ? agentSet(found.id) : null
}

function itemOf(set: string, thread: string): ItemRecord {
  const item = db.query<ItemRecord>('SELECT position, account, thread, subject, people, snippet, at, draft, state FROM agent_set_items WHERE set_id = ? AND thread = ?', [set, thread])[0]
  if (!item) throw new Error('This conversation is not in that set.')
  return item
}

function setState(set: string, thread: string, state: AgentSetItemState) {
  db.run('UPDATE agent_set_items SET state = ? WHERE set_id = ? AND thread = ?', [state, set, thread])
}

/**
 * One step of the reply review besides Send: skip (its draft stays), keep it as a draft, archive (with its Undo token),
 * revert the agent's change, reopen (after Undo of its archive).
 */
export async function reviewStep(set: string, thread: string, step: ReviewStep): Promise<AgentSet & { undo?: string }> {
  const item = itemOf(set, thread)
  switch (step) {
    case 'skip':
      setState(set, thread, 'skipped')
      break
    case 'keep':
      setState(set, thread, 'kept')
      break
    case 'archive': {
      const done = await actOnThreads([thread], { kind: 'archive' })
      setState(set, thread, 'archived')
      return { ...agentSet(set)!, ...(done.undo && { undo: done.undo }) }
    }
    case 'reopen':
      setState(set, thread, 'open')
      break
    case 'revert':
      if (!item.draft) throw new Error('This conversation has no draft.')
      await revertDraft(item.draft)
      break
  }
  return agentSet(set)!
}

/**
 * Sends the draft of one conversation of the review (the page's Send: the user's press), saved first as the page has
 * it: held for Undo (`sendAt` on its item), `sent` once it went. `revision`: the one the review shows; a draft changed
 * since (the agent's new version) is refused, and the page shows it again.
 */
export async function sendReviewed(set: string, thread: string, revision: number, edited?: Draft): Promise<AgentSet> {
  const item = itemOf(set, thread)
  const now = item.draft ? draftOf(item.draft) : undefined
  if (!item.draft || !now) throw new Error('This conversation has no draft left to send.')
  if ((now.revision ?? 1) !== revision) throw new Error('This draft changed since it was shown: it is shown again, as it is now.')
  let seen = revision
  if (edited) {
    if (edited.id !== item.draft) throw new Error('This is not the draft of that conversation.')
    seen = (await saveDraft(edited)).revision ?? seen
  }
  await sendDraft(item.draft, { revision: seen })
  return agentSet(set)!
}

/** Undo of a reply of the review being sent (the page's Undo: the user's press): its draft back, open again. */
export function undoSendReviewed(set: string, thread: string): AgentSet {
  const item = itemOf(set, thread)
  if (!item.draft || item.state === 'sent') throw new Error('It was already sent.')
  undoSend(item.draft)
  return agentSet(set)!
}

/** Whether a draft is still to be answered in a reply review (`open`): the user sends it from there, not the agent. */
export function underReview(draft: string): boolean {
  return (
    db.query(
      `SELECT 1 FROM agent_set_items i JOIN agent_sets s ON s.id = i.set_id
        WHERE i.draft = ? AND i.state = 'open' AND s.kind = 'review' AND s.expires_at >= ? LIMIT 1`,
      [draft, Date.now()]
    ).length > 0
  )
}

// ---- actions

interface ActionRecord {
  id: string
  action: string
  threads: string
  first: string
  count: number
  state: AgentActionState
  said: string | null
  undo: string | null
  createdAt: number
}

const ACTION_COLUMNS = 'id, action, threads, first_json AS first, count, state, said, undo, created_at AS createdAt'

export function agentAction(id: string): AgentAction | null {
  const r = db.query<ActionRecord>(`SELECT ${ACTION_COLUMNS} FROM agent_actions WHERE id = ?`, [id])[0]
  if (!r) return null
  let state = r.state
  if (state === 'pending' && Date.now() - r.createdAt > PENDING_FOR) {
    state = 'expired'
    db.run("UPDATE agent_actions SET state = 'expired' WHERE id = ?", [id])
  }
  return {
    id: r.id,
    action: JSON.parse(r.action) as Action,
    count: r.count,
    first: JSON.parse(r.first) as AgentAction['first'],
    state,
    ...(r.said && { said: r.said }),
    // Undo lasts as long as the action's token (10 minutes).
    ...(r.undo && state === 'done' && canUndo(r.undo) && { undo: r.undo }),
    createdAt: r.createdAt
  }
}

/**
 * The agent's action on conversations: done at once, or (`pending`) kept for the user's Confirm. Threads it does not
 * know are refused, so a pending card lists only what it would touch.
 */
export async function startAction(action: Action, threads: string[], { pending, chat, from }: { pending: boolean; chat?: string; from?: Place }): Promise<AgentAction> {
  const unique = [...new Set(threads)]
  if (!unique.length) throw new Error('Name the conversations: thread ids from search_mail or list_conversations.')
  const rows = rowsOf(unique)
  const unknown = unique.filter((t) => !rows.has(t))
  if (unknown.length) throw new Error(`Mail has no conversation ${unknown.slice(0, 5).join(', ')}${unknown.length > 5 ? ` (and ${unknown.length - 5} more)` : ''}: use thread ids from search_mail.`)
  const first = unique.slice(0, CONFIRM_ABOVE).map((thread) => {
    const row = rows.get(thread)!
    return { thread, account: row.account ?? '1', subject: row.subject, people: row.people }
  })
  const id = newId()
  db.run('INSERT INTO agent_actions (id, action, threads, first_json, count, state, chat, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)', [
    id,
    JSON.stringify(action),
    JSON.stringify(from ? { threads: unique, from } : unique),
    JSON.stringify(first),
    unique.length,
    'pending',
    chat ?? null,
    Date.now()
  ])
  if (!pending) return confirmAction(id)
  return agentAction(id)!
}

/** The user's Confirm (or Cancel) of a pending action. */
export async function confirmAction(id: string, cancel = false): Promise<AgentAction> {
  const found = agentAction(id)
  if (!found) throw new Error('This action is no longer here.')
  if (found.state !== 'pending') return found
  if (cancel) {
    db.run("UPDATE agent_actions SET state = 'cancelled' WHERE id = ?", [id])
    return agentAction(id)!
  }
  // The conversations, and (since the place was kept) where the agent found them.
  const kept = JSON.parse(db.query<{ threads: string }>('SELECT threads FROM agent_actions WHERE id = ?', [id])[0].threads) as string[] | { threads: string[]; from?: Place }
  const { threads, from } = Array.isArray(kept) ? { threads: kept, from: undefined } : kept
  // Marked first: a second press while the server works does nothing.
  db.run("UPDATE agent_actions SET state = 'done' WHERE id = ?", [id])
  try {
    const done = await actOnThreads(threads, found.action, { from })
    db.run('UPDATE agent_actions SET said = ?, undo = ? WHERE id = ?', [done.said, done.undo ?? null, id])
  } catch (err) {
    if (err instanceof Stopped && err.undo) {
      // Cut short after some of it: done, saying so, with Undo for what was.
      db.run('UPDATE agent_actions SET said = ?, undo = ? WHERE id = ?', [err.said, err.undo, id])
      return agentAction(id)!
    }
    db.run("UPDATE agent_actions SET state = 'pending' WHERE id = ?", [id])
    throw err
  }
  return agentAction(id)!
}

/** Undo of a done action. */
export async function undoAction(id: string): Promise<AgentAction> {
  const r = db.query<{ undo: string | null; state: string }>('SELECT undo, state FROM agent_actions WHERE id = ?', [id])[0]
  if (!r) throw new Error('This action is no longer here.')
  if (r.state !== 'done' || !r.undo) throw new Error('This can no longer be undone.')
  await runUndo(r.undo)
  db.run("UPDATE agent_actions SET state = 'undone' WHERE id = ?", [id])
  return agentAction(id)!
}

/** A removed mailbox's conversations leave the sets. */
export function forgetAccountItems(account: AccountId) {
  db.run('DELETE FROM agent_set_items WHERE account = ?', [account])
}

/** Sets past their time, gone with their items. */
export function forgetExpired() {
  const old = db.query<{ id: string }>('SELECT id FROM agent_sets WHERE expires_at < ?', [Date.now()]).map((r) => r.id)
  for (let i = 0; i < old.length; i += 400) {
    const part = old.slice(i, i + 400)
    db.run(`DELETE FROM agent_set_items WHERE set_id IN (${marks(part.length)})`, part)
    db.run(`DELETE FROM agent_sets WHERE id IN (${marks(part.length)})`, part)
  }
}
