import { db } from '@renshi/server'
import { accountIds, mailAccounts } from './imap'
import { MESSAGE_COLUMNS, allFolders, folderOf, folderRecord, marks, outsideHidden, people, person, placeAccounts, placeFolders, threadAccount, type MessageRecord } from './store'
import { BOXES, BOX_NAMES, personName, type AccountId, type Box, type Conversation, type Folders, type ListPage, type ListRow, type MessageView, type Place } from './types'

/** What the pages read, from the local copy only: it answers at once, offline too. A place without a mailbox lists every one. */

/** One mailbox's folders and counts; without one, every mailbox's together (the counts summed: "All inboxes"). */
export function foldersView(account?: AccountId): Folders {
  const ids = account === undefined ? accountIds() : [account]
  const folders = ids.flatMap((id) => allFolders(id))
  const counts: Partial<Record<Box, number>> = {}
  const add = (box: Box, n: number) => (counts[box] = (counts[box] ?? 0) + n)
  for (const id of ids) {
    for (const box of BOXES) {
      const folder = folderOf(id, box)
      if (!folder) continue
      if (box === 'drafts') add('drafts', folder.total)
      else if (box === 'inbox' || box === 'spam') add(box, folder.unread)
    }
  }
  const several = ids.length > 1 || account !== undefined
  const own = folders
    .filter((f) => !f.role)
    .map((f) => ({ path: f.path, name: f.name, unread: f.unread, ...(several && { account: f.account }) }))
    .sort((a, b) => a.name.localeCompare(b.name))
  // The oldest of the inboxes' syncs: "This is the copy from 14:02" says the least recent.
  const synced = ids.map((id) => folderOf(id, 'inbox')?.syncedAt).filter((at): at is number => !!at)
  const syncedAt = synced.length ? Math.min(...synced) : undefined
  return { counts, own, first: folders.length === 0, ...(syncedAt && { syncedAt }) }
}

/** How a list is narrowed: its Unread tab, words searched. */
export interface ListOptions {
  unread?: boolean
  q?: string
  /** How many conversations at most. */
  limit?: number
}

/** The messages a place lists, newest first, in every mailbox it covers. */
function placeMessages(place: Place, { unread, q }: ListOptions): MessageRecord[] {
  const within: string[] = []
  const params: unknown[] = []
  for (const account of placeAccounts(place)) {
    const folder = 'box' in place ? folderOf(account, place.box) : folderRecord(account, place.folder)
    if (folder) {
      within.push('(account = ? AND folder = ?)')
      params.push(account, folder.path)
    } else if ('box' in place && place.box === 'starred') {
      // No Starred folder on this server: what is flagged anywhere but Trash and Spam.
      const hidden = outsideHidden()
      within.push(`(account = ? AND flagged = 1${hidden.sql})`)
      params.push(account, ...hidden.params)
    }
  }
  if (!within.length) return []
  const where = [`(${within.join(' OR ')})`]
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
  const incomplete = placeFolders(place).some((f) => !f.complete)
  return { rows: page.rows, more: page.more || (incomplete && !options.q) }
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
  const hidden = outsideHidden(place)
  const whole = new Map<string, MessageRecord[]>()
  for (let i = 0; i < shown.length; i += 400) {
    const part = shown.slice(i, i + 400)
    const rows = db.query<MessageRecord>(`SELECT ${MESSAGE_COLUMNS} FROM messages WHERE thread IN (${marks(part.length)})${hidden.sql} ORDER BY date`, [...part, ...hidden.params])
    for (const m of rows) whole.set(m.thread, [...(whole.get(m.thread) ?? []), m])
  }
  const drafts = draftFolders()
  const sent = 'box' in place && place.box === 'sent'
  const held = heldCopies()
  const rows = shown.map((thread) => rowOf(thread, inPlace.get(thread)!, whole.get(thread) ?? inPlace.get(thread)!, { drafts, sent, held }))
  return { rows, more: threads.length > limit }
}

/** Each mailbox's Drafts, as `account folder` keys (`inDrafts`). */
function draftFolders(): Set<string> {
  return new Set(accountIds().flatMap((id) => folderOf(id, 'drafts') ?? []).map((f) => `${f.account}\u0000${f.path}`))
}

const inDrafts = (drafts: Set<string>, m: MessageRecord) => drafts.has(`${m.account}\u0000${m.folder}`)

/** The copies in Drafts of the drafts being sent (held for Undo), as `account folder uid` keys (`isHeld`). */
function heldCopies(): Set<string> {
  const held = db.query<{ account: string; folder: string; uid: number }>('SELECT account, folder, uid FROM drafts WHERE send_at IS NOT NULL AND uid IS NOT NULL')
  return new Set(held.map((h) => `${h.account}\u0000${h.folder}\u0000${h.uid}`))
}

const isHeld = (held: Set<string>, m: MessageRecord) => held.size > 0 && held.has(`${m.account}\u0000${m.folder}\u0000${m.uid}`)

function rowOf(thread: string, here: MessageRecord[], all: MessageRecord[], { drafts, sent, held }: { drafts: Set<string>; sent: boolean; held: Set<string> }): ListRow {
  // The same message in two folders (Gmail's labels) counts once.
  const unique = dedupe(all)
  const latest = [...unique].sort((a, b) => b.date - a.date)
  const last = latest.find((m) => !inDrafts(drafts, m)) ?? latest[0]
  const draft = unique.some((m) => inDrafts(drafts, m) || m.draft)
  const lastDraft = latest.find((m) => inDrafts(drafts, m) || m.draft)
  const who = sent ? unique.flatMap((m) => people(m.to)) : unique.filter((m) => !inDrafts(drafts, m) && !m.draft).map((m) => person(m.from))
  return {
    thread,
    subject: (unique.find((m) => m.subject)?.subject ?? last.subject).trim(),
    people: namesLine(who) || (draft ? 'Draft' : ''),
    to: sent,
    count: unique.filter((m) => !inDrafts(drafts, m) && !m.draft).length,
    unread: here.some((m) => !m.seen),
    starred: unique.some((m) => m.flagged),
    attachments: unique.some((m) => m.attachments),
    draft,
    snippet: (draft && lastDraft && lastDraft === latest[0] ? lastDraft.snippet : last.snippet) || '',
    at: Math.max(...here.map((m) => m.date)),
    account: here[0].account,
    ...(unique.some((m) => isHeld(held, m)) && { sending: true })
  }
}

/** "Rui Tavares, Dana": each name once, the first whole, the others' first word. */
function namesLine(who: { name?: string; address: string }[]): string {
  const names: string[] = []
  for (const p of who) {
    const name = personName(p)
    if (!names.includes(name)) names.push(name)
  }
  return (names.length > 1 ? names.map((n, i) => (i === 0 ? n : n.split(/\s+/)[0])) : names).join(', ')
}

function dedupe(list: MessageRecord[]): MessageRecord[] {
  const seen = new Map<string, MessageRecord>()
  for (const m of list) {
    const key = `${m.account}\u0000${m.messageId ?? `${m.folder}:${m.uid}`}`
    const had = seen.get(key)
    // Keep the copy outside All Mail: its folder says more.
    if (!had || folderOf(had.account, 'all')?.path === had.folder) seen.set(key, m)
  }
  return [...seen.values()]
}

/** The name a place shows: "Inbox", or the folder's. */
export function placeName(place: Place): string {
  if ('box' in place) return BOX_NAMES[place.box]
  return placeFolders(place)[0]?.name ?? place.folder
}

export function messageView(m: MessageRecord, me?: string, held = new Set<string>()): MessageView {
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
    draft: !!m.draft || m.folder === folderOf(m.account, 'drafts')?.path,
    attachments: !!m.attachments,
    folder: folderRecord(m.account, m.folder)?.name ?? m.folder,
    ...(isHeld(held, m) && { sending: true })
  }
}

/** A conversation as it is opened from a place. */
export function conversationView(thread: string, place: Place, me?: string): Conversation {
  const hidden = outsideHidden(place)
  const rows = db.query<MessageRecord>(`SELECT ${MESSAGE_COLUMNS} FROM messages WHERE thread = ?${hidden.sql} ORDER BY date, id`, [thread, ...hidden.params])
  const held = heldCopies()
  const messages = dedupe(rows)
    .sort((a, b) => a.date - b.date)
    .map((m) => messageView(m, me, held))
  if (!messages.length) return { thread, subject: '', where: placeName(place), messages: [], gone: true }
  const answerable = [...messages].reverse().find((m) => !m.draft)
  return {
    thread,
    subject: rows.find((m) => m.subject)?.subject ?? '',
    where: placeName(place),
    messages,
    ...(answerable && { last: answerable.id }),
    account: rows[0].account
  }
}

/** The messages of a conversation in a place's folder: what an action on it moves or flags. */
export function threadInPlace(thread: string, place: Place): MessageRecord[] {
  const account = threadAccount(thread)
  if (account === undefined) return []
  const folder = 'box' in place ? folderOf(account, place.box) : folderRecord(account, place.folder)
  if (folder) return db.query<MessageRecord>(`SELECT ${MESSAGE_COLUMNS} FROM messages WHERE thread = ? AND account = ? AND folder = ?`, [thread, account, folder.path])
  const hidden = outsideHidden(place)
  return db.query<MessageRecord>(`SELECT ${MESSAGE_COLUMNS} FROM messages WHERE thread = ?${hidden.sql}`, [thread, ...hidden.params])
}

/** Conversations as list rows, by thread id, wherever they are (Trash and Spam aside): an agent's set, a selection. */
export function rowsOf(threads: string[]): Map<string, ListRow> {
  const found = new Map<string, ListRow>()
  const hidden = outsideHidden()
  for (let i = 0; i < threads.length; i += 400) {
    const part = threads.slice(i, i + 400)
    const listed = db.query<MessageRecord>(`SELECT ${MESSAGE_COLUMNS} FROM messages WHERE thread IN (${marks(part.length)})${hidden.sql} ORDER BY date DESC`, [...part, ...hidden.params])
    for (const row of pageOf(listed, { box: 'inbox' }, part.length).rows) found.set(row.thread, row)
  }
  return found
}

/** The mailboxes' own addresses, lower case. */
function ownAddresses(): Set<string> {
  return new Set(mailAccounts().flatMap((a) => [a.values.MAIL_ADDRESS, a.label].filter((v): v is string => !!v?.includes('@')).map((v) => v.toLowerCase())))
}

/**
 * What a reply review says of each conversation: who wrote and the preview of the last message received, from the
 * local copy (no body read). The user's own are left out: drafts, Sent, and anything from a mailbox's own address.
 * A conversation with nothing received is not in the map.
 */
export function receivedOf(threads: string[]): Map<string, { people: string; snippet: string; at: number }> {
  const found = new Map<string, { people: string; snippet: string; at: number }>()
  const hidden = outsideHidden()
  const drafts = draftFolders()
  const sent = new Set(accountIds().flatMap((id) => folderOf(id, 'sent') ?? []).map((f) => `${f.account}\u0000${f.path}`))
  const own = ownAddresses()
  for (let i = 0; i < threads.length; i += 400) {
    const part = threads.slice(i, i + 400)
    const listed = db.query<MessageRecord>(`SELECT ${MESSAGE_COLUMNS} FROM messages WHERE thread IN (${marks(part.length)})${hidden.sql} ORDER BY date`, [...part, ...hidden.params])
    const byThread = new Map<string, MessageRecord[]>()
    for (const m of listed) byThread.set(m.thread, [...(byThread.get(m.thread) ?? []), m])
    for (const [thread, all] of byThread) {
      const received = dedupe(all)
        .filter((m) => !m.draft && !inDrafts(drafts, m) && !sent.has(`${m.account}\u0000${m.folder}`) && !own.has(person(m.from).address.toLowerCase()))
        .sort((a, b) => a.date - b.date)
      const last = received.at(-1)
      if (last) found.set(thread, { people: namesLine(received.map((m) => person(m.from))), snippet: last.snippet, at: last.date })
    }
  }
  return found
}
