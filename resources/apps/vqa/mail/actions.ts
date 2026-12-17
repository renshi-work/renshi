import { db } from '@renshi/server'
import type { ImapFlow } from 'imapflow'
import { imap, isGmail, withFolder } from './imap'
import { threadInPlace } from './lists'
import { folderOf, folderRecord, marks, messageRecord, type MessageRecord } from './store'
import { forgetMessages, syncFolder } from './sync'
import type { Action, Done, Place } from './types'

/**
 * Archive, delete, move, spam, read and star, on whole conversations, done on the server at once: the page shows the
 * change before it answers and puts it back when it throws. What Undo needs is kept here a while (`undo`).
 */

type Moved = { from: string; to: string; uids: number[]; ids: string[] }
type Undo = { kind: 'move'; moves: Moved[] } | { folder: string; uids: number[]; flag: string; was: boolean[] }[]

const undos = new Map<string, { undo: Undo; at: number }>()
const UNDO_FOR = 10 * 60_000
let undoCount = 0

function keep(undo: Undo): string {
  const now = Date.now()
  for (const [key, kept] of undos) if (now - kept.at > UNDO_FOR) undos.delete(key)
  const key = `u${++undoCount}-${now}`
  undos.set(key, { undo, at: now })
  return key
}

export async function act(place: Place, threads: string[], action: Action): Promise<Done> {
  const messages = threads.flatMap((thread) => threadInPlace(thread, place))
  const n = threads.length
  switch (action.kind) {
    case 'read':
      return { said: action.read ? (n === 1 ? 'Marked as read' : `${n} conversations marked as read`) : n === 1 ? 'Marked as unread' : `${n} conversations marked as unread`, undo: keep(await setFlag(action.read ? messages : lastOf(messages), '\\Seen', action.read)) }
    case 'star':
      // A star goes on the newest message, as Gmail's; taking it off takes every one.
      return { said: action.star ? (n === 1 ? 'Starred' : `${n} conversations starred`) : n === 1 ? 'Star removed' : `${n} stars removed`, undo: keep(await setFlag(action.star ? lastOf(messages) : messages, '\\Flagged', action.star)) }
    case 'deleteForGood':
      await deleteForGood(messages)
      return { said: n === 1 ? 'Deleted for good' : `${n} conversations deleted for good` }
    default: {
      const to = await destination(action)
      const moves = await move(messages, to)
      const name = folderRecord(to)?.name ?? to
      const said =
        action.kind === 'archive'
          ? n === 1
            ? 'Archived'
            : `${n} conversations archived`
          : n === 1
            ? `Moved to ${name}`
            : `${n} conversations moved to ${name}`
      return { said, undo: keep({ kind: 'move', moves }) }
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
    const moves = await move([message], await destination({ kind: 'delete' }))
    return { said: 'Message moved to Trash', undo: keep({ kind: 'move', moves }) }
  }
  const later = db.query<{ id: number }>('SELECT id FROM messages WHERE thread = ? AND date >= ?', [message.thread, message.date])
  const records = later.map((r) => messageRecord(r.id)).filter((m): m is MessageRecord => !!m)
  return { said: 'Marked as unread', undo: keep(await setFlag(records, '\\Seen', false)) }
}

/** The newest message of each conversation. */
function lastOf(messages: MessageRecord[]): MessageRecord[] {
  const newest = new Map<string, MessageRecord>()
  for (const m of messages) if (!newest.has(m.thread) || newest.get(m.thread)!.date < m.date) newest.set(m.thread, m)
  return [...newest.values()]
}

async function destination(action: Action): Promise<string> {
  const role = action.kind === 'archive' ? 'archive' : action.kind === 'delete' ? 'trash' : action.kind === 'spam' ? 'spam' : action.kind === 'notSpam' || action.kind === 'inbox' ? 'inbox' : undefined
  if (action.kind === 'move') return action.folder
  const found = role && folderOf(role)
  if (found) return found.path
  if (role === 'archive') {
    // A server with no Archive folder: Mail makes one, as Thunderbird does.
    const flow = await imap()
    await flow.mailboxCreate('Archive').catch(() => undefined)
    db.run("INSERT INTO folders (path, name, role) VALUES ('Archive', 'Archive', 'archive') ON CONFLICT(path) DO UPDATE SET role = 'archive'")
    return 'Archive'
  }
  if (role === 'inbox') return 'INBOX'
  throw new Error(`This mailbox has no ${role === 'trash' ? 'Trash' : 'Spam'} folder.`)
}

/** Moves messages, by folder, and the local copy with them. Returns where each went, for Undo. */
async function move(messages: MessageRecord[], to: string): Promise<Moved[]> {
  const byFolder = new Map<string, MessageRecord[]>()
  for (const m of messages) if (m.folder !== to) byFolder.set(m.folder, [...(byFolder.get(m.folder) ?? []), m])
  const moves: Moved[] = []
  for (const [from, list] of byFolder) {
    const uids = list.map((m) => m.uid)
    const result = await withFolder(from, (flow) => flow.messageMove(uids.join(','), to, { uid: true }))
    if (result === false) throw new Error(`The server did not move it to ${folderRecord(to)?.name ?? to}.`)
    const map = result.uidMap
    if (map?.size) {
      // UIDPLUS told the new UIDs: the local copy moves as is.
      for (const m of list) {
        const uid = map.get(m.uid)
        if (uid != null) db.run('UPDATE messages SET folder = ?, uid = ? WHERE id = ?', [to, uid, m.id])
        else forgetMessages([m.id])
      }
      moves.push({ from: to, to: from, uids: list.map((m) => map.get(m.uid)).filter((uid): uid is number => uid != null), ids: [] })
    } else {
      forgetMessages(list.map((m) => m.id))
      // No UIDPLUS: Undo finds them by their Message-ID.
      moves.push({ from: to, to: from, uids: [], ids: list.flatMap((m) => m.messageId ?? []) })
      await syncFolder(to).catch(() => undefined)
    }
  }
  return moves
}

async function setFlag(messages: MessageRecord[], flag: '\\Seen' | '\\Flagged', on: boolean): Promise<Undo> {
  const byFolder = new Map<string, MessageRecord[]>()
  for (const m of messages) byFolder.set(m.folder, [...(byFolder.get(m.folder) ?? []), m])
  const undo: Undo = []
  const column = flag === '\\Seen' ? 'seen' : 'flagged'
  for (const [folder, list] of byFolder) {
    const uids = list.map((m) => m.uid)
    await withFolder(folder, (flow) => (on ? flow.messageFlagsAdd(uids.join(','), [flag], { uid: true }) : flow.messageFlagsRemove(uids.join(','), [flag], { uid: true })))
    db.run(`UPDATE messages SET ${column} = ? WHERE id IN (${marks(list.length)})`, [on ? 1 : 0, ...list.map((m) => m.id)])
    undo.push({ folder, uids, flag, was: list.map((m) => !!(flag === '\\Seen' ? m.seen : m.flagged)) })
  }
  return undo
}

async function deleteForGood(messages: MessageRecord[]) {
  const byFolder = new Map<string, MessageRecord[]>()
  for (const m of messages) byFolder.set(m.folder, [...(byFolder.get(m.folder) ?? []), m])
  for (const [folder, list] of byFolder) {
    await withFolder(folder, (flow) => flow.messageDelete(list.map((m) => m.uid).join(','), { uid: true }))
    forgetMessages(list.map((m) => m.id))
  }
}

/** Puts back what an action did. */
export async function undo(token: string): Promise<void> {
  const kept = undos.get(token)
  if (!kept) throw new Error('This can no longer be undone.')
  undos.delete(token)
  const { undo } = kept
  if (Array.isArray(undo)) {
    for (const { folder, uids, flag, was } of undo) {
      const on = uids.filter((_, i) => was[i])
      const off = uids.filter((_, i) => !was[i])
      await withFolder(folder, async (flow) => {
        if (on.length) await flow.messageFlagsAdd(on.join(','), [flag], { uid: true })
        if (off.length) await flow.messageFlagsRemove(off.join(','), [flag], { uid: true })
      })
      const column = flag === '\\Seen' ? 'seen' : 'flagged'
      for (const [i, uid] of uids.entries()) db.run(`UPDATE messages SET ${column} = ? WHERE folder = ? AND uid = ?`, [was[i] ? 1 : 0, folder, uid])
    }
    return
  }
  for (const m of undo.moves) {
    if (m.uids.length) {
      const records = db.query<MessageRecord>(`SELECT id, folder, uid FROM messages WHERE folder = ? AND uid IN (${marks(m.uids.length)})`, [m.from, ...m.uids])
      await move(records.map((r) => messageRecord(r.id)!).filter(Boolean), m.to)
    } else if (m.ids.length) {
      await withFolder(m.from, async (flow) => {
        const uids: number[] = []
        for (const id of m.ids) uids.push(...(((await flow.search({ header: { 'message-id': id } }, { uid: true })) || []) as number[]))
        if (uids.length) await flow.messageMove(uids.join(','), m.to, { uid: true })
      })
      await Promise.all([syncFolder(m.from), syncFolder(m.to)].map((p) => p.catch(() => undefined)))
    }
  }
}

/** Gmail keeps a sent message in Sent itself; elsewhere Mail puts it there. */
export function keepsSent(flow: ImapFlow): boolean {
  return isGmail(flow)
}
