import { db } from '@renshi/server'
import type { ImapFlow } from 'imapflow'
import { Stopped, act, saidOf } from './actions'
import { isGmail, myAddress, withFolder } from './imap'
import { MESSAGE_COLUMNS, allFolders, folderOf, folderRecord, marks, placeAccounts, placeFolders, type MessageRecord } from './store'
import { copyMessages } from './sync'
import type { AccountId, Action, BulkStep, ListQuery, Place } from './types'

/**
 * A list's query on the servers (`ListQuery`): what it matches in each mailbox's folders by UID SEARCH, without a limit,
 * the messages copied here so that each is known by its conversation (`matching`). `matchCount` counts them by UID
 * SEARCH alone; `bulk` acts on them, 500 messages a call, copying only those, one Undo for the run.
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

/** Each target's UIDs that match, newest first: UID SEARCH alone, nothing fetched. */
async function searchTargets(query: ListQuery): Promise<(Target & { uids: number[] })[]> {
  const found: (Target & { uids: number[] })[] = []
  for (const target of targetsOf(query)) {
    const uids = await withFolder(target.account, target.path, async (flow) => ((await flow.search(criteria(flow, query, target), { uid: true })) || []).sort((a, b) => b - a))
    if (uids.length) found.push({ ...target, uids })
  }
  return found
}

/** The conversations of a folder's UIDs known here, and how many of the UIDs are not copied yet. */
function knownThreads(account: AccountId, path: string, uids: number[]): { threads: string[]; unknown: number } {
  const threads: string[] = []
  let known = 0
  for (let i = 0; i < uids.length; i += 500) {
    const part = uids.slice(i, i + 500)
    const rows = db.query<{ thread: string }>(`SELECT thread FROM messages WHERE account = ? AND folder = ? AND uid IN (${marks(part.length)})`, [account, path, ...part])
    known += rows.length
    threads.push(...rows.map((r) => r.thread))
  }
  return { threads, unknown: uids.length - known }
}

/**
 * How many conversations a query matches on the servers, all of them, by UID SEARCH alone: the messages copied here
 * counted by conversation, each one not copied yet as one (so at most this many; nothing is fetched to count).
 */
export async function matchCount(query: ListQuery, except: string[] = []): Promise<number> {
  const skip = new Set(except)
  const threads = new Set<string>()
  let unknown = 0
  for (const t of await searchTargets(query)) {
    const found = knownThreads(t.account, t.path, t.uids)
    for (const thread of found.threads) if (!skip.has(thread)) threads.add(thread)
    unknown += found.unknown
  }
  return threads.size + unknown
}

/** At most this many messages a call of `bulk`. */
export const BULK_MESSAGES = 500

interface Run {
  id: string
  action: Action
  query: ListQuery
  except: Set<string>
  /** What is left to do: each target's matching UIDs, newest first. */
  left: (Target & { uids: number[] })[]
  /** The conversations acted on so far. */
  done: Set<string>
  /** How many there are, as counted at the start (`matchCount`'s way); the end says how many were. */
  total: number
  undo?: string
  at: number
}

const runs = new Map<string, Run>()
const RUN_FOR = 30 * 60_000
let runCount = 0

/**
 * An action on every conversation a query matches but `except`: the first call searches (UID SEARCH only) and answers
 * a cursor, each call (the first too) acts on the next `BULK_MESSAGES` matching messages, copying here only those it
 * needs to know their conversation. A call cut short by the server answers `stopped`, with Undo for what was done; a
 * failed call can be made again with the same cursor. What was done stays in the run's one Undo.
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
    const left = await searchTargets(query)
    const skip = new Set(except)
    let total = 0
    const threads = new Set<string>()
    for (const t of left) {
      const found = knownThreads(t.account, t.path, t.uids)
      for (const thread of found.threads) if (!skip.has(thread)) threads.add(thread)
      total += found.unknown
    }
    run = { id: `b${++runCount}-${now}`, action, query, except: skip, left, done: new Set(), total: total + threads.size, at: now }
    runs.set(run.id, run)
  }
  run.at = now
  // The next messages, up to BULK_MESSAGES, folder by folder.
  const next: (Target & { uids: number[] })[] = []
  let size = 0
  while (run.left.length && size < BULK_MESSAGES) {
    const t = run.left[0]
    const uids = t.uids.slice(0, BULK_MESSAGES - size)
    next.push({ ...t, uids })
    size += uids.length
    if (uids.length === t.uids.length) run.left.shift()
    else t.uids = t.uids.slice(uids.length)
  }
  try {
    for (const t of next) {
      // Those not copied yet, copied (their conversation is needed); nothing else fetched.
      const me = (await myAddress(t.account))?.toLowerCase()
      const { unknown } = knownThreads(t.account, t.path, t.uids)
      if (unknown) {
        await withFolder(t.account, t.path, async (flow) => {
          const known = new Set(db.query<{ uid: number }>(`SELECT uid FROM messages WHERE account = ? AND folder = ? AND uid IN (${marks(t.uids.length)})`, [t.account, t.path, ...t.uids]).map((r) => r.uid))
          const missing = t.uids.filter((uid) => !known.has(uid))
          if (missing.length) await copyMessages(flow, t.account, t.path, missing.join(','), true, me)
        })
      }
      const threads = [...new Set(knownThreads(t.account, t.path, t.uids).threads)].filter((thread) => !run.except.has(thread))
      if (!threads.length) continue
      const place: Place = run.query.everywhere ? { folder: t.path, account: t.account } : { ...run.query.place, account: t.account }
      const done = await act(place, threads, action, run.undo)
      run.undo = done.undo ?? run.undo
      for (const thread of threads) run.done.add(thread)
    }
  } catch (err) {
    runs.delete(run.id)
    if (err instanceof Stopped) run.undo = err.undo ?? run.undo
    const why = err instanceof Error ? err.message : String(err)
    if (!run.undo) throw err
    return { done: run.done.size, total: Math.max(run.total, run.done.size), stopped: why, said: `Stopped after ${run.done.size}: ${why}`, undo: run.undo }
  }
  if (run.left.length) return { done: run.done.size, total: Math.max(run.total, run.done.size), cursor: run.id }
  runs.delete(run.id)
  const total = run.done.size
  const name = action.kind === 'move' || action.kind === 'label' ? (next.map((t) => folderRecord(t.account, action.folder)?.name).find(Boolean) ?? action.folder) : ''
  return { done: total, total, said: saidOf(action, total, name), ...(run.undo && { undo: run.undo }) }
}
