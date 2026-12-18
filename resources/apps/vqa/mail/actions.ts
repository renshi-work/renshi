import { db } from '@renshi/server'
import { imap, mailAccounts, withFolder } from './imap'
import { threadInPlace } from './lists'
import { MESSAGE_COLUMNS, folderOf, folderRecord, marks, messageRecord, threadAccount, type MessageRecord } from './store'
import { forgetMessages, syncFolder } from './sync'
import { BOX_NAMES, type AccountId, type Action, type Done, type Place } from './types'

/**
 * Archive, delete, move, label, spam, read and star, on whole conversations, done on the server at once (each mailbox
 * on its own): the page shows the change before it answers and puts it back when it throws. What Undo needs is kept
 * here a while (`undo`); a run of `bulk` adds to one token.
 */

/** Messages that went from one folder to another (`uids` there now, else their Message-IDs); a label's copies. */
type Moved = { account: AccountId; from: string; to: string; uids: number[]; ids: string[]; copy?: boolean }
type Flagged = { account: AccountId; folder: string; uids: number[]; flag: string; was: boolean[] }
type Step = { kind: 'move'; moves: Moved[] } | { kind: 'flags'; flags: Flagged[] }

const undos = new Map<string, { steps: Step[]; at: number }>()
const UNDO_FOR = 10 * 60_000
let undoCount = 0

function keep(steps: Step[], into?: string): string {
  const now = Date.now()
  for (const [key, kept] of undos) if (now - kept.at > UNDO_FOR) undos.delete(key)
  const had = into && undos.get(into)
  if (had) {
    had.steps.push(...steps)
    had.at = now
    return into
  }
  const key = `u${++undoCount}-${now}`
  undos.set(key, { steps, at: now })
  return key
}

/** By mailbox, then by folder. */
function byFolder(messages: MessageRecord[]): Map<string, { account: AccountId; folder: string; list: MessageRecord[] }> {
  const groups = new Map<string, { account: AccountId; folder: string; list: MessageRecord[] }>()
  for (const m of messages) {
    const key = `${m.account}\u0000${m.folder}`
    const group = groups.get(key) ?? { account: m.account, folder: m.folder, list: [] }
    group.list.push(m)
    groups.set(key, group)
  }
  return groups
}

const byAccount = (messages: MessageRecord[]) => {
  const groups = new Map<AccountId, MessageRecord[]>()
  for (const m of messages) groups.set(m.account, [...(groups.get(m.account) ?? []), m])
  return groups
}

/** The words of an action done on `n` conversations, `name` the folder it went to. */
export function saidOf(action: Action, n: number, name = ''): string {
  switch (action.kind) {
    case 'read':
      return action.read ? (n === 1 ? 'Marked as read' : `${n} conversations marked as read`) : n === 1 ? 'Marked as unread' : `${n} conversations marked as unread`
    case 'star':
      return action.star ? (n === 1 ? 'Starred' : `${n} conversations starred`) : n === 1 ? 'Star removed' : `${n} stars removed`
    case 'deleteForGood':
      return n === 1 ? 'Deleted for good' : `${n} conversations deleted for good`
    case 'archive':
      return n === 1 ? 'Archived' : `${n} conversations archived`
    case 'label':
      return n === 1 ? `Added to ${name}` : `${n} conversations added to ${name}`
    default:
      return n === 1 ? `Moved to ${name}` : `${n} conversations moved to ${name}`
  }
}

/** An action on conversations as listed in a place; `into`: the Undo token of a run it is part of. */
export function act(place: Place, threads: string[], action: Action, into?: string): Promise<Done> {
  return actOn(
    threads.flatMap((thread) => threadInPlace(thread, place)),
    threads.length,
    action,
    into
  )
}

const placeName = (place: Place) => ('box' in place ? BOX_NAMES[place.box] : place.folder)

/**
 * An action on conversations by thread id alone (the agent's, the chat pages' rows): read and star on every message but
 * Trash's and Spam's; archive, move and label on the copies in `from`, the place they were found in (the Inbox by
 * default), as the page's `act` does: a copy in another folder (a Gmail label) stays. Archive leaves a conversation no
 * longer there as it is; move and label refuse, naming it, before anything is done.
 */
export function actOnThreads(threads: string[], action: Action, { from, into }: { from?: Place; into?: string } = {}): Promise<Done> {
  if (action.kind === 'read' || action.kind === 'star') {
    const roles = ['trash', 'spam']
    const messages: MessageRecord[] = []
    for (let i = 0; i < threads.length; i += 400) {
      const part = threads.slice(i, i + 400)
      messages.push(
        ...db.query<MessageRecord>(
          `SELECT ${MESSAGE_COLUMNS} FROM messages m WHERE m.thread IN (${marks(part.length)})
             AND NOT EXISTS (SELECT 1 FROM folders f WHERE f.account = m.account AND f.path = m.folder AND f.role IN (${marks(roles.length)}))`,
          [...part, ...roles]
        )
      )
    }
    return actOn(messages, threads.length, action, into)
  }
  const place: Place = from ?? { box: 'inbox' }
  const found = threads.map((thread) => ({ thread, messages: threadInPlace(thread, place) }))
  if (action.kind !== 'archive') notThere(found.filter((f) => !f.messages.length).map((f) => f.thread), place)
  const present = found.filter((f) => f.messages.length)
  if (!present.length) return Promise.resolve({ said: threads.length === 1 ? `Not in ${placeName(place)}: nothing to archive` : `None of them is in ${placeName(place)}: nothing to archive` })
  return actOn(
    present.flatMap((f) => f.messages),
    present.length,
    action,
    into
  )
}

/** Refuses conversations not in the place an action takes them from (move and label), before anything is done. */
function notThere(absent: string[], place: Place) {
  if (!absent.length) return
  const named = `${absent.slice(0, 5).join(', ')}${absent.length > 5 ? ` (and ${absent.length - 5} more)` : ''}`
  throw new Error(`Not in ${placeName(place)}: ${named}. Nothing was done: name where they are (box or folder, as search_mail looked).`)
}

/**
 * Checks an action of the agent before it waits for the user's Confirm: move and label need every conversation in
 * `from`, and the folder in each of their mailboxes.
 */
export function checkThreads(threads: string[], action: Action, from: Place = { box: 'inbox' }) {
  if (action.kind !== 'move' && action.kind !== 'label') return
  notThere(threads.filter((t) => !threadInPlace(t, from).length), from)
  const accounts = new Set(threads.map(threadAccount).filter((a): a is AccountId => a !== undefined))
  lacksFolder([...accounts], action.folder)
}

/** Refuses an action into a folder some of its mailboxes lack, naming them, before anything is done. */
function lacksFolder(accounts: AccountId[], folder: string) {
  const lacking = accounts.filter((account) => !folderRecord(account, folder))
  if (lacking.length) throw new Error(`${lacking.map(mailboxName).join(' and ')} ha${lacking.length === 1 ? 's' : 've'} no folder ${folder}: nothing was done.`)
}

/** A mailbox as the user knows it: its address. */
function mailboxName(account: AccountId): string {
  const known = mailAccounts().find((a) => a.id === account)
  return known?.label || known?.values.MAIL_ADDRESS || `Mailbox ${account}`
}

/** An action cut short: what was done keeps its Undo (`undo`), which the caller hands on. */
export class Stopped extends Error {
  readonly undo: string | undefined
  /** The card's words: "Stopped: …". */
  readonly said: string
  constructor(message: string, undo: string | undefined, said: string) {
    super(message)
    this.undo = undo
    this.said = said
  }
}

async function actOn(messages: MessageRecord[], n: number, action: Action, into?: string): Promise<Done> {
  switch (action.kind) {
    case 'read':
      return { said: saidOf(action, n), undo: keep([await setFlag(action.read ? messages : lastOf(messages), '\\Seen', action.read)], into) }
    case 'star':
      // A star goes on the newest message, as Gmail's; taking it off takes every one.
      return { said: saidOf(action, n), undo: keep([await setFlag(action.star ? lastOf(messages) : messages, '\\Flagged', action.star)], into) }
    case 'deleteForGood':
      await deleteForGood(messages)
      return { said: saidOf(action, n) }
    default: {
      const groups = byAccount(messages)
      // Every mailbox's destination first: one without the folder refuses the whole action before anything moves.
      if (action.kind === 'move' || action.kind === 'label') lacksFolder([...groups.keys()], action.folder)
      const targets = new Map<AccountId, string>()
      for (const account of groups.keys()) targets.set(account, await destination(account, action))
      const moves: Moved[] = []
      let name = ''
      try {
        for (const [account, list] of groups) {
          const to = targets.get(account)!
          name = folderRecord(account, to)?.name ?? to
          await (action.kind === 'label' ? copy(account, list, to, moves) : move(account, list, to, moves))
        }
      } catch (err) {
        // Cut short by a server: what was done stays, with its Undo.
        const why = err instanceof Error ? err.message : String(err)
        const undo = moves.length ? keep([{ kind: 'move', moves }], into) : into
        throw new Stopped(moves.length ? `${why} Stopped part way: Undo takes back what was done.` : why, undo, `Stopped: ${why}`)
      }
      if (!name && (action.kind === 'move' || action.kind === 'label')) name = action.folder
      return { said: saidOf(action, n, name), undo: keep([{ kind: 'move', moves }], into) }
    }
  }
}

/**
 * One message of a conversation, from its ⋯: "Mark as unread from here" (it and the newer ones of its conversation) or
 * "Delete this message" (to Trash), with Undo.
 */
export async function actOnMessage(id: number, what: 'unreadFromHere' | 'delete'): Promise<Done> {
  const message = messageRecord(id)
  if (!message) throw new Error('This message is no longer here.')
  if (what === 'delete') {
    const moves = await move(message.account, [message], await destination(message.account, { kind: 'delete' }))
    return { said: 'Message moved to Trash', undo: keep([{ kind: 'move', moves }]) }
  }
  const later = db.query<{ id: number }>('SELECT id FROM messages WHERE thread = ? AND date >= ?', [message.thread, message.date])
  const records = later.map((r) => messageRecord(r.id)).filter((m): m is MessageRecord => !!m)
  return { said: 'Marked as unread', undo: keep([await setFlag(records, '\\Seen', false)]) }
}

/** The newest message of each conversation. */
function lastOf(messages: MessageRecord[]): MessageRecord[] {
  const newest = new Map<string, MessageRecord>()
  for (const m of messages) if (!newest.has(m.thread) || newest.get(m.thread)!.date < m.date) newest.set(m.thread, m)
  return [...newest.values()]
}

async function destination(account: AccountId, action: Action): Promise<string> {
  const role = action.kind === 'archive' ? 'archive' : action.kind === 'delete' ? 'trash' : action.kind === 'spam' ? 'spam' : action.kind === 'notSpam' || action.kind === 'inbox' ? 'inbox' : undefined
  if (action.kind === 'move' || action.kind === 'label') {
    if (!folderRecord(account, action.folder)) throw new Error(`This mailbox has no folder ${action.folder}.`)
    return action.folder
  }
  const found = role && folderOf(account, role)
  if (found) return found.path
  if (role === 'archive') {
    // A server with no Archive folder: Mail makes one, as Thunderbird does.
    const flow = await imap(account)
    await flow.mailboxCreate('Archive').catch(() => undefined)
    db.run("INSERT INTO folders (account, path, name, role) VALUES (?, 'Archive', 'Archive', 'archive') ON CONFLICT(account, path) DO UPDATE SET role = 'archive'", [account])
    return 'Archive'
  }
  if (role === 'inbox') return 'INBOX'
  throw new Error(`This mailbox has no ${role === 'trash' ? 'Trash' : 'Spam'} folder.`)
}

/** Moves one mailbox's messages, by folder, and the local copy with them. Adds where each went to `moves`, for Undo, as it goes. */
async function move(account: AccountId, messages: MessageRecord[], to: string, moves: Moved[] = []): Promise<Moved[]> {
  for (const { folder: from, list: all } of byFolder(messages).values()) {
    const list = all.filter((m) => m.folder !== to)
    if (!list.length) continue
    const uids = list.map((m) => m.uid)
    const result = await withFolder(account, from, (flow) => flow.messageMove(uids.join(','), to, { uid: true }))
    if (result === false) throw new Error(`The server did not move it to ${folderRecord(account, to)?.name ?? to}.`)
    const map = result.uidMap
    if (map?.size) {
      // UIDPLUS told the new UIDs: the local copy moves as is.
      for (const m of list) {
        const uid = map.get(m.uid)
        if (uid != null) db.run('UPDATE messages SET folder = ?, uid = ? WHERE id = ?', [to, uid, m.id])
        else forgetMessages([m.id])
      }
      moves.push({ account, from: to, to: from, uids: list.map((m) => map.get(m.uid)).filter((uid): uid is number => uid != null), ids: [] })
    } else {
      forgetMessages(list.map((m) => m.id))
      // No UIDPLUS: Undo finds them by their Message-ID.
      moves.push({ account, from: to, to: from, uids: [], ids: list.flatMap((m) => m.messageId ?? []) })
      await syncFolder(account, to).catch(() => undefined)
    }
  }
  return moves
}

/** Copies one mailbox's messages into a folder (a label), leaving them where they are. Undo deletes the copies. */
async function copy(account: AccountId, messages: MessageRecord[], to: string, copies: Moved[] = []): Promise<Moved[]> {
  for (const { folder: from, list: all } of byFolder(messages).values()) {
    const list = all.filter((m) => m.folder !== to)
    if (!list.length) continue
    const result = await withFolder(account, from, (flow) => flow.messageCopy(list.map((m) => m.uid).join(','), to, { uid: true }))
    if (result === false) throw new Error(`The server did not copy it to ${folderRecord(account, to)?.name ?? to}.`)
    const uids = result.uidMap ? list.map((m) => result.uidMap!.get(m.uid)).filter((uid): uid is number => uid != null) : []
    copies.push({ account, from: to, to: from, uids, ids: uids.length ? [] : list.flatMap((m) => m.messageId ?? []), copy: true })
  }
  await syncFolder(account, to).catch(() => undefined)
  return copies
}

async function setFlag(messages: MessageRecord[], flag: '\\Seen' | '\\Flagged', on: boolean): Promise<Step> {
  const flags: Flagged[] = []
  const column = flag === '\\Seen' ? 'seen' : 'flagged'
  for (const { account, folder, list } of byFolder(messages).values()) {
    const uids = list.map((m) => m.uid)
    await withFolder(account, folder, (flow) => (on ? flow.messageFlagsAdd(uids.join(','), [flag], { uid: true }) : flow.messageFlagsRemove(uids.join(','), [flag], { uid: true })))
    db.run(`UPDATE messages SET ${column} = ? WHERE id IN (${marks(list.length)})`, [on ? 1 : 0, ...list.map((m) => m.id)])
    flags.push({ account, folder, uids, flag, was: list.map((m) => !!(flag === '\\Seen' ? m.seen : m.flagged)) })
  }
  return { kind: 'flags', flags }
}

async function deleteForGood(messages: MessageRecord[]) {
  for (const { account, folder, list } of byFolder(messages).values()) {
    await withFolder(account, folder, (flow) => flow.messageDelete(list.map((m) => m.uid).join(','), { uid: true }))
    forgetMessages(list.map((m) => m.id))
  }
}

/** Whether a token can still be undone. */
export const canUndo = (token: string) => undos.has(token)

/** Puts back what an action (or a whole run) did, the last first. */
export async function undo(token: string): Promise<void> {
  const kept = undos.get(token)
  if (!kept) throw new Error('This can no longer be undone.')
  undos.delete(token)
  for (const step of [...kept.steps].reverse()) {
    if (step.kind === 'flags') await undoFlags(step.flags)
    else for (const m of step.moves) await undoMove(m)
  }
}

async function undoFlags(flags: Flagged[]) {
  for (const { account, folder, uids, flag, was } of flags) {
    const on = uids.filter((_, i) => was[i])
    const off = uids.filter((_, i) => !was[i])
    await withFolder(account, folder, async (flow) => {
      if (on.length) await flow.messageFlagsAdd(on.join(','), [flag], { uid: true })
      if (off.length) await flow.messageFlagsRemove(off.join(','), [flag], { uid: true })
    })
    const column = flag === '\\Seen' ? 'seen' : 'flagged'
    for (const [i, uid] of uids.entries()) db.run(`UPDATE messages SET ${column} = ? WHERE account = ? AND folder = ? AND uid = ?`, [was[i] ? 1 : 0, account, folder, uid])
  }
}

async function undoMove(m: Moved) {
  const { account } = m
  let uids = m.uids
  if (!uids.length && m.ids.length) {
    uids = await withFolder(account, m.from, async (flow) => {
      const found: number[] = []
      for (const id of m.ids) found.push(...(((await flow.search({ header: { 'message-id': id } }, { uid: true })) || []) as number[]))
      return found
    })
  }
  if (!uids.length) return
  if (m.copy) {
    await withFolder(account, m.from, (flow) => flow.messageDelete(uids.join(','), { uid: true }))
    const gone = db.query<{ id: number }>(`SELECT id FROM messages WHERE account = ? AND folder = ? AND uid IN (${marks(uids.length)})`, [account, m.from, ...uids])
    forgetMessages(gone.map((r) => r.id))
    return
  }
  const records = db.query<{ id: number }>(`SELECT id FROM messages WHERE account = ? AND folder = ? AND uid IN (${marks(uids.length)})`, [account, m.from, ...uids])
  if (records.length === uids.length) {
    await move(account, records.map((r) => messageRecord(r.id)!).filter(Boolean), m.to)
    return
  }
  // Not all of them copied here: moved on the server, then both folders brought up to date.
  await withFolder(account, m.from, (flow) => flow.messageMove(uids.join(','), m.to, { uid: true }))
  await Promise.all([syncFolder(account, m.from), syncFolder(account, m.to)].map((p) => p.catch(() => undefined)))
}
