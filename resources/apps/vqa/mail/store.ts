import { db } from '@renshi/server'
import { accountIds } from './imap'
import type { AccountId, Box, Person, Place } from './types'

/** The local copy (schema.ts), read and written in SQL, each row one mailbox's (`account`). */

/** What a folder is for, from its special use: `all` is Gmail's All Mail, where Archive goes there. */
export type Role = Box | 'all' | 'important'

export const ROLE_OF_USE: Record<string, Role> = {
  '\\Inbox': 'inbox',
  '\\Sent': 'sent',
  '\\Drafts': 'drafts',
  '\\Archive': 'archive',
  '\\All': 'all',
  '\\Junk': 'spam',
  '\\Trash': 'trash',
  '\\Flagged': 'starred',
  '\\Important': 'important'
}

export interface FolderRecord {
  /** Its mailbox. */
  account: AccountId
  path: string
  name: string
  role: Role | null
  uidValidity: string | null
  uidNext: number | null
  modseq: string | null
  oldest: number | null
  complete: number
  unread: number
  total: number
  syncedAt: number | null
}

export interface MessageRecord {
  id: number
  account: AccountId
  folder: string
  uid: number
  messageId: string | null
  thread: string
  subject: string
  from: string
  to: string
  cc: string
  bcc: string
  replyTo: string
  inReplyTo: string | null
  refs: string | null
  date: number
  seen: number
  flagged: number
  answered: number
  draft: number
  attachments: number
  snippet: string
  size: number
}

const FOLDER_COLUMNS = 'account, path, name, role, uid_validity AS uidValidity, uid_next AS uidNext, modseq, oldest, complete, unread, total, synced_at AS syncedAt'
export const MESSAGE_COLUMNS =
  'id, account, folder, uid, message_id AS messageId, thread, subject, from_json AS "from", to_json AS "to", cc_json AS cc, bcc_json AS bcc, reply_to_json AS replyTo, in_reply_to AS inReplyTo, refs, date, seen, flagged, answered, draft, attachments, snippet, size'

/** The folders of one mailbox, or of every one. */
export function allFolders(account?: AccountId): FolderRecord[] {
  return account === undefined
    ? db.query<FolderRecord>(`SELECT ${FOLDER_COLUMNS} FROM folders ORDER BY name`)
    : db.query<FolderRecord>(`SELECT ${FOLDER_COLUMNS} FROM folders WHERE account = ? ORDER BY name`, [account])
}

export function folderRecord(account: AccountId, path: string): FolderRecord | undefined {
  return db.query<FolderRecord>(`SELECT ${FOLDER_COLUMNS} FROM folders WHERE account = ? AND path = ?`, [account, path])[0]
}

/** A mailbox's folder with a role: Archive is Gmail's All Mail where there is no Archive. */
export function folderOf(account: AccountId, role: Role): FolderRecord | undefined {
  const found = db.query<FolderRecord>(`SELECT ${FOLDER_COLUMNS} FROM folders WHERE account = ? AND role = ? ORDER BY path LIMIT 1`, [account, role])[0]
  if (found || role !== 'archive') return found
  return folderOf(account, 'all')
}

/** The mailboxes a place covers: its own, else every one that has folders here (all of them before the first sync). */
export function placeAccounts(place: Place): AccountId[] {
  if (place.account !== undefined) return [place.account]
  const ids = accountIds()
  if ('folder' in place) {
    // v1's `/folder/<path>`: the first mailbox that has it.
    const first = ids.find((id) => folderRecord(id, place.folder))
    return first ? [first] : ids.slice(0, 1)
  }
  return ids
}

/**
 * The folders a place lists, one per mailbox it covers: none for Starred where the server has no such folder (flagged
 * messages, anywhere).
 */
export function placeFolders(place: Place): FolderRecord[] {
  return placeAccounts(place).flatMap((account) => ('box' in place ? folderOf(account, place.box) : folderRecord(account, place.folder)) ?? [])
}

/** The roles whose messages a conversation leaves out: Trash and Spam, unless it is opened there. */
export function hiddenRoles(place?: Place): Role[] {
  const box = place && 'box' in place ? place.box : undefined
  return (['trash', 'spam'] as const).filter((role) => role !== box)
}

/**
 * SQL that keeps the rows of `messages` (as `alias`) outside the hidden folders of their own mailbox: a Trash in one
 * mailbox is a plain folder's name in another.
 */
export function outsideHidden(place?: Place, alias = 'messages'): { sql: string; params: string[] } {
  const roles = hiddenRoles(place)
  if (!roles.length) return { sql: '', params: [] }
  return {
    sql: ` AND NOT EXISTS (SELECT 1 FROM folders h WHERE h.account = ${alias}.account AND h.path = ${alias}.folder AND h.role IN (${marks(roles.length)}))`,
    params: roles
  }
}

export function messageRecord(id: number): MessageRecord | undefined {
  return db.query<MessageRecord>(`SELECT ${MESSAGE_COLUMNS} FROM messages WHERE id = ?`, [id])[0]
}

export function threadMessages(thread: string): MessageRecord[] {
  return db.query<MessageRecord>(`SELECT ${MESSAGE_COLUMNS} FROM messages WHERE thread = ? ORDER BY date, id`, [thread])
}

/** The mailbox a conversation is in (a thread id is one mailbox's: the same message in two makes two). */
export function threadAccount(thread: string): AccountId | undefined {
  return db.query<{ account: string }>('SELECT account FROM messages WHERE thread = ? LIMIT 1', [thread])[0]?.account
}

export const person = (json: string): Person => JSON.parse(json) as Person
export const people = (json: string): Person[] => JSON.parse(json) as Person[]

/** "?, ?, ?" for an IN list. */
export const marks = (n: number) => Array.from({ length: n }, () => '?').join(', ')

export function pref<T>(name: string, fallback: T): T {
  const row = db.query<{ value: string }>('SELECT value FROM prefs WHERE name = ?', [name])[0]
  if (!row) return fallback
  try {
    return JSON.parse(row.value) as T
  } catch {
    return fallback
  }
}

export function setPref(name: string, value: unknown) {
  db.run('INSERT INTO prefs (name, value) VALUES (?, ?) ON CONFLICT(name) DO UPDATE SET value = excluded.value', [name, JSON.stringify(value)])
}
