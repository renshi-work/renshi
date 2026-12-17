import { db } from '@renshi/server'
import type { ImapFlow } from 'imapflow'
import { act, saidOf } from './actions'
import { isGmail, myAddress, withFolder } from './imap'
import { MESSAGE_COLUMNS, allFolders, folderOf, folderRecord, marks, placeAccounts, placeFolders, type MessageRecord } from './store'
import { copyMessages } from './sync'
import type { AccountId, Action, BulkStep, ListQuery, Place } from './types'

/**
 * A list's query on the servers (`ListQuery`): what it matches in each mailbox's folders by UID SEARCH, without a limit,
 * the messages copied here so that each is known by its conversation. `matchCount` counts them; `bulk` acts on them,
 * 500 messages a call, one Undo for the run.
 */

/** The folders where a query looks: the place's in each mailbox, or (`everywhere`) every one but Trash, Spam and Gmail's views. */
interface Target {
  account: AccountId
  path: string
  /** Starred on a server with no such folder: what is flagged there. */
  flagged?: boolean
}

const NOT_EVERYWHERE = new Set(['trash', 'spam', 'all', 'starred', 'important'])

function targetsOf(query: ListQuery): Target[] {
  const { place } = query
  if (query.everywhere) return placeAccounts(place).flatMap((account) => allFolders(account).filter((f) => !NOT_EVERYWHERE.has(f.role ?? '')).map((f) => ({ account, path: f.path })))
  const found: Target[] = placeFolders(place).map((f) => ({ account: f.account, path: f.path }))
  if ('box' in place && place.box === 'starred') {
    for (const account of placeAccounts(place)) {
      if (folderOf(account, 'starred')) continue
      for (const f of allFolders(account)) if (f.role !== 'trash' && f.role !== 'spam') found.push({ account, path: f.path, flagged: true })
    }
  }
  return found
}

function criteria(flow: ImapFlow, query: ListQuery, target: Target) {
  const words = query.q?.trim()
  const asked = {
    ...(query.unread && { seen: false }),
    ...(target.flagged && { flagged: true }),
    ...(words && (isGmail(flow) ? { gmraw: words } : { text: words }))
  }
  return Object.keys(asked).length ? asked : { all: true }
}

/** What a query matches, newest first; `copy`: how many of each folder's newest are copied here when missing (all without). */
export async function matching(query: ListQuery, { copy }: { copy?: number } = {}): Promise<{ messages: MessageRecord[]; uncopied: number }> {
  const messages: MessageRecord[] = []
  let uncopied = 0
  for (const target of targetsOf(query)) {
    const me = (await myAddress(target.account))?.toLowerCase()
    await withFolder(target.account, target.path, async (flow) => {
      const uids = ((await flow.search(criteria(flow, query, target), { uid: true })) || []).sort((a, b) => b - a)
      if (!uids.length) return
      const known = new Set<number>()
      for (let i = 0; i < uids.length; i += 500) {
        const part = uids.slice(i, i + 500)
        for (const r of db.query<{ uid: number }>(`SELECT uid FROM messages WHERE account = ? AND folder = ? AND uid IN (${marks(part.length)})`, [target.account, target.path, ...part])) known.add(r.uid)
      }
      const missing = uids.filter((uid) => !known.has(uid))
      const take = copy === undefined ? missing : missing.slice(0, copy)
      uncopied += missing.length - take.length
      for (let i = 0; i < take.length; i += 500) await copyMessages(flow, target.account, target.path, take.slice(i, i + 500).join(','), true, me)
      for (let i = 0; i < uids.length; i += 500) {
        const part = uids.slice(i, i + 500)
        messages.push(...db.query<MessageRecord>(`SELECT ${MESSAGE_COLUMNS} FROM messages WHERE account = ? AND folder = ? AND uid IN (${marks(part.length)})`, [target.account, target.path, ...part]))
      }
    })
  }
  messages.sort((a, b) => b.date - a.date || b.id - a.id)
  return { messages, uncopied }
}

/** The conversations of these messages, newest first, each once. */
export function threadsOf(messages: MessageRecord[]): { thread: string; account: AccountId; folder: string }[] {
  const seen = new Set<string>()
  const threads: { thread: string; account: AccountId; folder: string }[] = []
  for (const m of messages) {
    if (seen.has(m.thread)) continue
    seen.add(m.thread)
    threads.push({ thread: m.thread, account: m.account, folder: m.folder })
  }
  return threads
}

/** How many conversations a query matches on the servers, all of them. */
export async function matchCount(query: ListQuery): Promise<number> {
  return threadsOf((await matching(query)).messages).length
}

/** At most this many messages a call of `bulk`. */
export const BULK_MESSAGES = 500

interface Run {
  id: string
  action: Action
  /** Each conversation, and the place it is acted on in (its folder, for a search everywhere). */
  threads: { thread: string; place: Place }[]
  position: number
  undo?: string
  at: number
}

const runs = new Map<string, Run>()
const RUN_FOR = 30 * 60_000
let runCount = 0

/**
 * An action on every conversation a query matches but `except`: the first call searches and answers a cursor, each next
 * one (with it) acts on the next conversations, up to `BULK_MESSAGES` messages. A failed call can be made again with
 * the same cursor; what was done stays in the run's one Undo.
 */
export async function bulk(query: ListQuery, except: string[], action: Action, cursor?: string): Promise<BulkStep> {
  const now = Date.now()
  for (const [id, r] of runs) if (now - r.at > RUN_FOR) runs.delete(id)
  let run: Run
  if (cursor) {
    const found = runs.get(cursor)
    if (!found) throw new Error('This run is over: select them again.')
    run = found
  } else {
    const skip = new Set(except)
    const threads = threadsOf((await matching(query)).messages)
      .filter((t) => !skip.has(t.thread))
      .map((t) => ({ thread: t.thread, place: query.everywhere ? { folder: t.folder, account: t.account } : { ...query.place, account: t.account } }))
    run = { id: `b${++runCount}-${now}`, action, threads, position: 0, at: now }
    runs.set(run.id, run)
  }
  run.at = now
  const total = run.threads.length
  // The next conversations, up to BULK_MESSAGES messages (one at least).
  const next: { thread: string; place: Place }[] = []
  let size = 0
  for (let i = run.position; i < total; i++) {
    const t = run.threads[i]
    const n = db.query<{ n: number }>('SELECT count(*) AS n FROM messages WHERE thread = ?', [t.thread])[0]?.n ?? 1
    if (next.length && size + n > BULK_MESSAGES) break
    next.push(t)
    size += n
  }
  const byPlace = new Map<string, { place: Place; threads: string[] }>()
  for (const t of next) {
    const key = JSON.stringify(t.place)
    const group = byPlace.get(key) ?? { place: t.place, threads: [] }
    group.threads.push(t.thread)
    byPlace.set(key, group)
  }
  for (const { place, threads } of byPlace.values()) {
    const done = await act(place, threads, action, run.undo)
    run.undo = done.undo ?? run.undo
  }
  run.position += next.length
  if (run.position < total) return { done: run.position, total, cursor: run.id }
  runs.delete(run.id)
  const name = action.kind === 'move' || action.kind === 'label' ? (run.threads.map((t) => t.place.account).map((a) => a && folderRecord(a, action.folder)?.name).find(Boolean) ?? action.folder) : ''
  return { done: total, total, said: saidOf(action, total, name), ...(run.undo && { undo: run.undo }) }
}
