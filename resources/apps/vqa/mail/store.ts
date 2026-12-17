import { db } from '@renshi/server'
import type { Box, Person, Place } from './types'

/** The local copy (schema.ts), read and written in SQL. */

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

const FOLDER_COLUMNS = 'path, name, role, uid_validity AS uidValidity, uid_next AS uidNext, modseq, oldest, complete, unread, total, synced_at AS syncedAt'
export const MESSAGE_COLUMNS =
  'id, folder, uid, message_id AS messageId, thread, subject, from_json AS "from", to_json AS "to", cc_json AS cc, bcc_json AS bcc, reply_to_json AS replyTo, in_reply_to AS inReplyTo, refs, date, seen, flagged, answered, draft, attachments, snippet, size'

export function allFolders(): FolderRecord[] {
  return db.query<FolderRecord>(`SELECT ${FOLDER_COLUMNS} FROM folders ORDER BY name`)
}

export function folderRecord(path: string): FolderRecord | undefined {
  return db.query<FolderRecord>(`SELECT ${FOLDER_COLUMNS} FROM folders WHERE path = ?`, [path])[0]
}

/** The folder with a role: Archive is Gmail's All Mail where there is no Archive. */
export function folderOf(role: Role): FolderRecord | undefined {
  const found = db.query<FolderRecord>(`SELECT ${FOLDER_COLUMNS} FROM folders WHERE role = ? ORDER BY path LIMIT 1`, [role])[0]
  if (found || role !== 'archive') return found
  return folderOf('all')
}

/** The folders a place lists: one, or none for Starred where the server has no such folder (flagged messages, anywhere). */
export function placeFolder(place: Place): FolderRecord | undefined {
  return 'box' in place ? folderOf(place.box) : folderRecord(place.folder)
}

/** The folders whose messages a conversation shows: all but Trash and Spam, unless it is opened there. */
export function hiddenFolders(place?: Place): string[] {
  const box = place && 'box' in place ? place.box : undefined
  return (['trash', 'spam'] as const).filter((role) => role !== box).flatMap((role) => folderOf(role)?.path ?? [])
}

export function messageRecord(id: number): MessageRecord | undefined {
  return db.query<MessageRecord>(`SELECT ${MESSAGE_COLUMNS} FROM messages WHERE id = ?`, [id])[0]
}

export function threadMessages(thread: string): MessageRecord[] {
  return db.query<MessageRecord>(`SELECT ${MESSAGE_COLUMNS} FROM messages WHERE thread = ? ORDER BY date, id`, [thread])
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
