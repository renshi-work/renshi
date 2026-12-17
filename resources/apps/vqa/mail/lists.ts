import { db } from '@renshi/server'
import { MESSAGE_COLUMNS, allFolders, folderOf, hiddenFolders, marks, people, person, placeFolder, type MessageRecord } from './store'
import { BOXES, BOX_NAMES, personName, type Box, type Conversation, type Folders, type ListPage, type ListRow, type MessageView, type Place } from './types'

/** What the pages read, from the local copy only: it answers at once, offline too. */

export function foldersView(): Folders {
  const folders = allFolders()
  const counts: Partial<Record<Box, number>> = {}
  for (const box of BOXES) {
    const folder = folderOf(box)
    if (!folder) continue
    if (box === 'drafts') counts.drafts = folder.total
    else if (box === 'inbox' || box === 'spam') counts[box] = folder.unread
  }
  const own = folders
    .filter((f) => !f.role)
    .map((f) => ({ path: f.path, name: f.name, unread: f.unread }))
    .sort((a, b) => a.name.localeCompare(b.name))
  const syncedAt = folderOf('inbox')?.syncedAt ?? undefined
  return { counts, own, first: folders.length === 0, ...(syncedAt && { syncedAt }) }
}

/** How a list is narrowed: its Unread tab, words searched. */
export interface ListOptions {
  unread?: boolean
  q?: string
  /** How many conversations at most. */
  limit?: number
}

/** The messages a place lists, newest first. */
function placeMessages(place: Place, { unread, q }: ListOptions): MessageRecord[] {
  const where: string[] = []
  const params: unknown[] = []
  const folder = placeFolder(place)
  if (folder) {
    where.push('folder = ?')
    params.push(folder.path)
  } else if ('box' in place && place.box === 'starred') {
    // No Starred folder on this server: what is flagged anywhere but Trash and Spam.
    const hidden = hiddenFolders()
    where.push('flagged = 1', ...(hidden.length ? [`folder NOT IN (${marks(hidden.length)})`] : []))
    params.push(...hidden)
  } else return []
  if (unread) where.push('seen = 0')
  if (q?.trim()) {
    for (const word of q.trim().split(/\s+/).slice(0, 8)) {
      where.push("(subject LIKE ? ESCAPE '\\' OR from_json LIKE ? ESCAPE '\\' OR to_json LIKE ? ESCAPE '\\' OR snippet LIKE ? ESCAPE '\\')")
      const like = `%${word.replace(/[%_]/g, (c) => `\\${c}`)}%`
      params.push(like, like, like, like)
    }
  }
  return db.query<MessageRecord>(`SELECT ${MESSAGE_COLUMNS} FROM messages WHERE ${where.join(' AND ')} ORDER BY date DESC LIMIT 3000`, params)
}

/** A place's conversations, newest first, from the local copy. */
export function listPage(place: Place, options: ListOptions = {}): ListPage {
  const page = pageOf(placeMessages(place, options), place, options.limit ?? 50)
  const folder = placeFolder(place)
  return { rows: page.rows, more: page.more || (!!folder && !folder.complete && !options.q) }
}

/** The conversations of these messages (newest first), each row with its whole conversation. */
export function pageOf(listed: MessageRecord[], place: Place, limit: number): ListPage {
  const threads: string[] = []
  const inPlace = new Map<string, MessageRecord[]>()
  for (const m of listed) {
    if (!inPlace.has(m.thread)) {
      inPlace.set(m.thread, [])
      threads.push(m.thread)
    }
    inPlace.get(m.thread)!.push(m)
  }
  const shown = threads.slice(0, limit)
  const hidden = hiddenFolders(place)
  const whole = new Map<string, MessageRecord[]>()
  for (let i = 0; i < shown.length; i += 400) {
    const part = shown.slice(i, i + 400)
    const rows = db.query<MessageRecord>(
      `SELECT ${MESSAGE_COLUMNS} FROM messages WHERE thread IN (${marks(part.length)})${hidden.length ? ` AND folder NOT IN (${marks(hidden.length)})` : ''} ORDER BY date`,
      [...part, ...hidden]
    )
    for (const m of rows) whole.set(m.thread, [...(whole.get(m.thread) ?? []), m])
  }
  const drafts = folderOf('drafts')?.path
  const sent = 'box' in place && place.box === 'sent'
  const rows = shown.map((thread) => rowOf(thread, inPlace.get(thread)!, whole.get(thread) ?? inPlace.get(thread)!, { drafts, sent }))
  return { rows, more: threads.length > limit }
}

function rowOf(thread: string, here: MessageRecord[], all: MessageRecord[], { drafts, sent }: { drafts?: string; sent: boolean }): ListRow {
  // The same message in two folders (Gmail's labels) counts once.
  const unique = dedupe(all)
  const latest = [...unique].sort((a, b) => b.date - a.date)
  const last = latest.find((m) => m.folder !== drafts) ?? latest[0]
  const draft = unique.some((m) => m.folder === drafts || m.draft)
  const lastDraft = latest.find((m) => m.folder === drafts || m.draft)
  const names: string[] = []
  const who = sent ? unique.flatMap((m) => people(m.to)) : unique.filter((m) => m.folder !== drafts && !m.draft).map((m) => person(m.from))
  for (const p of who) {
    const name = personName(p)
    if (!names.includes(name)) names.push(name)
  }
  const shortNames = names.length > 1 ? names.map((n, i) => (i === 0 ? n : n.split(/\s+/)[0])) : names
  return {
    thread,
    subject: (unique.find((m) => m.subject)?.subject ?? last.subject).trim(),
    people: shortNames.join(', ') || (draft ? 'Draft' : ''),
    to: sent,
    count: unique.filter((m) => m.folder !== drafts && !m.draft).length,
    unread: here.some((m) => !m.seen),
    starred: unique.some((m) => m.flagged),
    attachments: unique.some((m) => m.attachments),
    draft,
    snippet: (draft && lastDraft && lastDraft === latest[0] ? lastDraft.snippet : last.snippet) || '',
    at: Math.max(...here.map((m) => m.date))
  }
}

function dedupe(list: MessageRecord[]): MessageRecord[] {
  const seen = new Map<string, MessageRecord>()
  for (const m of list) {
    const key = m.messageId ?? `${m.folder}:${m.uid}`
    const had = seen.get(key)
    // Keep the copy outside All Mail: its folder says more.
    if (!had || folderOf('all')?.path === had.folder) seen.set(key, m)
  }
  return [...seen.values()]
}

/** The name a place shows: "Inbox", or the folder's. */
export function placeName(place: Place): string {
  if ('box' in place) return BOX_NAMES[place.box]
  return allFolders().find((f) => f.path === place.folder)?.name ?? place.folder
}

export function messageView(m: MessageRecord, me?: string): MessageView {
  const from = person(m.from)
  return {
    id: m.id,
    from,
    to: people(m.to),
    cc: people(m.cc),
    bcc: people(m.bcc),
    replyTo: people(m.replyTo),
    mine: !!me && from.address.toLowerCase() === me.toLowerCase(),
    at: m.date,
    snippet: m.snippet,
    unread: !m.seen,
    starred: !!m.flagged,
    draft: !!m.draft || m.folder === folderOf('drafts')?.path,
    attachments: !!m.attachments,
    folder: allFolders().find((f) => f.path === m.folder)?.name ?? m.folder
  }
}

/** A conversation as it is opened from a place. */
export function conversationView(thread: string, place: Place, me?: string): Conversation {
  const hidden = hiddenFolders(place)
  const rows = db.query<MessageRecord>(
    `SELECT ${MESSAGE_COLUMNS} FROM messages WHERE thread = ?${hidden.length ? ` AND folder NOT IN (${marks(hidden.length)})` : ''} ORDER BY date, id`,
    [thread, ...hidden]
  )
  const messages = dedupe(rows)
    .sort((a, b) => a.date - b.date)
    .map((m) => messageView(m, me))
  if (!messages.length) return { thread, subject: '', where: placeName(place), messages: [], gone: true }
  const answerable = [...messages].reverse().find((m) => !m.draft)
  return {
    thread,
    subject: rows.find((m) => m.subject)?.subject ?? '',
    where: placeName(place),
    messages,
    ...(answerable && { last: answerable.id })
  }
}

/** The messages of a conversation in a place's folder: what an action on it moves or flags. */
export function threadInPlace(thread: string, place: Place): MessageRecord[] {
  const folder = placeFolder(place)
  if (folder) return db.query<MessageRecord>(`SELECT ${MESSAGE_COLUMNS} FROM messages WHERE thread = ? AND folder = ?`, [thread, folder.path])
  const hidden = hiddenFolders(place)
  return db.query<MessageRecord>(
    `SELECT ${MESSAGE_COLUMNS} FROM messages WHERE thread = ?${hidden.length ? ` AND folder NOT IN (${marks(hidden.length)})` : ''}`,
    [thread, ...hidden]
  )
}
