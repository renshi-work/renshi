import { db } from '@renshi/server'
import type { FetchMessageObject, FetchQueryObject, ImapFlow, MessageStructureObject } from 'imapflow'
import { createHash } from 'node:crypto'
import { imap, isGmail, myAddress, withFolder } from './imap'
import { ROLE_OF_USE, allFolders, folderRecord, marks, type Role } from './store'
import { bareId, decodePart, htmlText, idsIn, snippetOf } from './text'
import { FIRST_ACCOUNT, type AccountId, type Person } from './types'

/**
 * Brings one mailbox's local copy back to its server: the folders, then a folder's messages (new ones, flags changed,
 * ones gone). The first sync of a folder copies its newest `FIRST_SYNC`; older ones come with `syncOlder`.
 */

export const FIRST_SYNC = 200
const SNIPPET_BYTES = 3000

/** Lists a mailbox's folders into `folders`, with their unread counts. */
export async function syncFolders(account: AccountId): Promise<void> {
  const flow = await imap(account)
  const list = await flow.list({ statusQuery: { unseen: true, messages: true } })
  const seen = new Set<string>()
  for (const box of list) {
    if (box.flags.has('\\Noselect') || box.flags.has('\\NonExistent')) continue
    seen.add(box.path)
    const role: Role | null = box.path.toUpperCase() === 'INBOX' ? 'inbox' : box.specialUse ? (ROLE_OF_USE[box.specialUse] ?? null) : null
    const name = box.path.toUpperCase() === 'INBOX' ? 'Inbox' : [...(box.parent ?? []).filter((p) => p.toUpperCase() !== '[GMAIL]' && p.toUpperCase() !== '[GOOGLE MAIL]'), box.name].join(' / ')
    db.run(
      `INSERT INTO folders (account, path, name, role, unread, total) VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(account, path) DO UPDATE SET name = excluded.name, role = excluded.role, unread = excluded.unread, total = excluded.total`,
      [account, box.path, name, role, box.status?.unseen ?? 0, box.status?.messages ?? 0]
    )
  }
  for (const folder of allFolders(account)) {
    if (!seen.has(folder.path)) forgetFolder(account, folder.path)
  }
}

function forgetFolder(account: AccountId, path: string) {
  forgetFolderMessages(account, path)
  db.run('DELETE FROM folders WHERE account = ? AND path = ?', [account, path])
}

function forgetFolderMessages(account: AccountId, path: string) {
  db.run('DELETE FROM bodies WHERE message_id IN (SELECT id FROM messages WHERE account = ? AND folder = ?)', [account, path])
  db.run('DELETE FROM messages WHERE account = ? AND folder = ?', [account, path])
}

/** Everything kept of a mailbox the user removed. */
export function forgetAccount(account: AccountId) {
  db.run('DELETE FROM bodies WHERE message_id IN (SELECT id FROM messages WHERE account = ?)', [account])
  db.run('DELETE FROM messages WHERE account = ?', [account])
  db.run('DELETE FROM folders WHERE account = ?', [account])
}

const QUERY: FetchQueryObject = {
  uid: true,
  flags: true,
  envelope: true,
  size: true,
  bodyStructure: true,
  internalDate: true,
  threadId: true,
  headers: ['references']
}

/** Brings one folder of a mailbox up to date. Returns how many messages arrived. */
export async function syncFolder(account: AccountId, path: string): Promise<number> {
  const me = (await myAddress(account))?.toLowerCase()
  return withFolder(account, path, async (flow, box) => {
    let record = folderRecord(account, path)
    if (!record) {
      db.run('INSERT INTO folders (account, path, name) VALUES (?, ?, ?)', [account, path, path])
      record = folderRecord(account, path)!
    }
    const validity = String(box.uidValidity)
    if (record.uidValidity !== validity) {
      // Another folder under the same name, or the server renumbered it: start again.
      forgetFolderMessages(account, path)
      record = { ...record, uidNext: null, modseq: null, oldest: null, complete: 0 }
    }
    let arrived = 0
    let oldest = record.oldest
    let complete = !!record.complete
    if (!box.exists) {
      forgetFolderMessages(account, path)
      oldest = null
      complete = true
    } else if (record.uidNext == null || oldest == null) {
      const from = Math.max(1, box.exists - FIRST_SYNC + 1)
      const got = await copyMessages(flow, account, path, `${from}:*`, false, me)
      arrived = got.length
      oldest = got.length ? Math.min(...got) : null
      complete = from === 1
    } else {
      if (box.uidNext > record.uidNext) {
        const got = (await copyMessages(flow, account, path, `${record.uidNext}:*`, true, me)).filter((uid) => uid >= record.uidNext!)
        arrived = got.length
      }
      // From the oldest kept here, a search's older finds included: they change and go like the rest.
      const low = Math.min(oldest, db.query<{ low: number | null }>('SELECT min(uid) AS low FROM messages WHERE account = ? AND folder = ?', [account, path])[0]?.low ?? oldest)
      await syncFlags(flow, account, path, low, record.modseq, box.highestModseq, box.noModseq)
      // What is gone from the server (expunged here, moved elsewhere).
      const there = new Set((await flow.search({ uid: `${low}:*` }, { uid: true })) || [])
      const here = db.query<{ id: number; uid: number }>('SELECT id, uid FROM messages WHERE account = ? AND folder = ? AND uid >= ?', [account, path, low])
      const gone = here.filter((m) => !there.has(m.uid)).map((m) => m.id)
      forgetMessages(gone)
    }
    const unread = ((await flow.search({ seen: false }, { uid: true })) || []).length
    db.run('UPDATE folders SET uid_validity = ?, uid_next = ?, modseq = ?, oldest = ?, complete = ?, unread = ?, total = ?, synced_at = ? WHERE account = ? AND path = ?', [
      validity,
      box.uidNext,
      box.highestModseq != null && !box.noModseq ? String(box.highestModseq) : null,
      oldest,
      complete ? 1 : 0,
      unread,
      box.exists,
      Date.now(),
      account,
      path
    ])
    return arrived
  })
}

/** The next `FIRST_SYNC` older messages of a folder ("more" at the end of a list). */
export async function syncOlder(account: AccountId, path: string): Promise<void> {
  const me = (await myAddress(account))?.toLowerCase()
  await withFolder(account, path, async (flow) => {
    const record = folderRecord(account, path)
    if (!record?.oldest || record.complete) return
    const older = ((await flow.search({ uid: `1:${record.oldest - 1}` }, { uid: true })) || []).sort((a, b) => a - b)
    const take = older.slice(-FIRST_SYNC)
    if (take.length) await copyMessages(flow, account, path, take.join(','), true, me)
    db.run('UPDATE folders SET oldest = ?, complete = ? WHERE account = ? AND path = ?', [take[0] ?? record.oldest, older.length <= FIRST_SYNC ? 1 : 0, account, path])
  })
}

async function syncFlags(flow: ImapFlow, account: AccountId, path: string, oldest: number, modseq: string | null, highest: bigint | undefined, noModseq?: boolean) {
  const changedSince = modseq && highest != null && !noModseq ? BigInt(modseq) : undefined
  if (changedSince != null && highest != null && changedSince >= highest) return
  for await (const msg of flow.fetch(`${oldest}:*`, { uid: true, flags: true }, { uid: true, ...(changedSince != null && { changedSince }) })) {
    const flags = msg.flags ?? new Set<string>()
    db.run('UPDATE messages SET seen = ?, flagged = ?, answered = ?, draft = ? WHERE account = ? AND folder = ? AND uid = ?', [
      flags.has('\\Seen') ? 1 : 0,
      flags.has('\\Flagged') ? 1 : 0,
      flags.has('\\Answered') ? 1 : 0,
      flags.has('\\Draft') ? 1 : 0,
      account,
      path,
      msg.uid
    ])
  }
}

export function forgetMessages(ids: number[]) {
  for (let i = 0; i < ids.length; i += 500) {
    const part = ids.slice(i, i + 500)
    db.run(`DELETE FROM bodies WHERE message_id IN (${marks(part.length)})`, part)
    db.run(`DELETE FROM messages WHERE id IN (${marks(part.length)})`, part)
  }
}

/** Copies the envelopes of a range into `messages` (kept as they are when already there), then their snippets. */
export async function copyMessages(flow: ImapFlow, account: AccountId, path: string, range: string, byUid: boolean, me?: string): Promise<number[]> {
  const got: FetchMessageObject[] = []
  for await (const msg of flow.fetch(range, QUERY, { uid: byUid })) got.push(msg)
  const gmail = isGmail(flow)
  const uids: number[] = []
  const snippets = new Map<string, { uid: number; encoding?: string; charset?: string; html: boolean }[]>()
  for (const msg of got) {
    uids.push(msg.uid)
    if (db.query('SELECT 1 FROM messages WHERE account = ? AND folder = ? AND uid = ?', [account, path, msg.uid]).length) continue
    const env = msg.envelope ?? {}
    const messageId = bareId(env.messageId)
    const refs = idsIn(msg.headers?.toString('utf8').replace(/^references:\s*/i, ''))
    const inReplyTo = bareId(idsIn(env.inReplyTo)[0] ?? env.inReplyTo)
    const thread = threadOf({ messageId, refs, inReplyTo, gmThread: gmail ? msg.threadId : undefined, folder: path, uid: msg.uid }, account)
    const flags = msg.flags ?? new Set<string>()
    const from = addressesOf(env.from)[0] ?? addressesOf(env.sender)[0] ?? { address: '' }
    const date = toTime(env.date) ?? toTime(msg.internalDate) ?? Date.now()
    const structure = msg.bodyStructure
    db.run(
      `INSERT INTO messages (account, folder, uid, message_id, thread, subject, from_json, to_json, cc_json, bcc_json, reply_to_json, in_reply_to, refs, date, seen, flagged, answered, draft, attachments, size)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        account,
        path,
        msg.uid,
        messageId ?? null,
        thread,
        (env.subject ?? '').trim(),
        JSON.stringify(from),
        JSON.stringify(addressesOf(env.to)),
        JSON.stringify(addressesOf(env.cc)),
        JSON.stringify(addressesOf(env.bcc)),
        JSON.stringify(addressesOf(env.replyTo)),
        inReplyTo ?? null,
        refs.join(' ') || null,
        date,
        flags.has('\\Seen') ? 1 : 0,
        flags.has('\\Flagged') ? 1 : 0,
        flags.has('\\Answered') ? 1 : 0,
        flags.has('\\Draft') ? 1 : 0,
        structure && hasAttachments(structure) ? 1 : 0,
        msg.size ?? 0
      ]
    )
    noteContacts(from, [...addressesOf(env.to), ...addressesOf(env.cc)], date, me)
    const text = structure && textPart(structure)
    if (text) {
      const key = text.part ?? 'TEXT'
      const list = snippets.get(key) ?? []
      list.push({ uid: msg.uid, encoding: text.encoding, charset: text.parameters?.charset, html: text.type === 'text/html' })
      snippets.set(key, list)
    }
  }
  for (const [key, list] of snippets) {
    const byUidMap = new Map(list.map((m) => [m.uid, m]))
    for await (const msg of flow.fetch(
      list.map((m) => m.uid).join(','),
      { uid: true, bodyParts: [{ key, start: 0, maxLength: SNIPPET_BYTES }] },
      { uid: true }
    )) {
      const part = msg.bodyParts?.get(key) ?? msg.bodyParts?.values().next().value
      const meta = byUidMap.get(msg.uid)
      if (!part || !meta) continue
      const raw = decodePart(part, meta.encoding, meta.charset)
      db.run('UPDATE messages SET snippet = ? WHERE account = ? AND folder = ? AND uid = ?', [snippetOf(meta.html ? htmlText(raw, { pictures: false }) : raw), account, path, msg.uid])
    }
  }
  return uids
}

/**
 * The conversation a message is in, within its mailbox: Gmail's thread, else its parent's, else the root of its
 * References. The first mailbox (`1`) keeps v1's ids, so its links, views, notifications and sessions still find them;
 * another one's carry its id, so the same message in two mailboxes makes two conversations.
 */
export function threadOf(m: { messageId?: string; refs: string[]; inReplyTo?: string; gmThread?: string; folder: string; uid: number }, account: AccountId = FIRST_ACCOUNT): string {
  const own = account === FIRST_ACCOUNT ? '' : `${account}~`
  if (m.gmThread) return hash(`${own}gm:${m.gmThread}`)
  for (const id of [m.inReplyTo, ...[...m.refs].reverse()]) {
    if (!id) continue
    const parent = db.query<{ thread: string }>('SELECT thread FROM messages WHERE account = ? AND message_id = ? LIMIT 1', [account, id])[0]
    if (parent) return parent.thread
  }
  const root = m.refs[0] ?? m.inReplyTo ?? m.messageId
  if (root) {
    // A reply that came first: this root is already somebody's thread by its own id.
    return hash(`${own}id:${root}`)
  }
  return hash(`${own}uid:${m.folder}:${m.uid}`)
}

export function hash(text: string): string {
  return createHash('sha1').update(text).digest('hex').slice(0, 12)
}

export function addressesOf(list: { name?: string; address?: string }[] | undefined): Person[] {
  return (list ?? []).filter((a) => a.address).map((a) => ({ ...(a.name?.trim() && { name: a.name.trim() }), address: a.address!.trim() }))
}

function toTime(date: Date | string | undefined): number | undefined {
  if (!date) return undefined
  const time = date instanceof Date ? date.getTime() : Date.parse(date)
  return Number.isFinite(time) ? time : undefined
}

/** A part the user would call an attachment: not the text, not an image the HTML shows. */
export function hasAttachments(node: MessageStructureObject): boolean {
  if (node.childNodes?.length) return node.childNodes.some(hasAttachments)
  if (node.disposition === 'attachment') return true
  if (node.type.startsWith('multipart/') || node.type === 'text/plain' || node.type === 'text/html') return false
  return !(node.id && node.disposition !== 'attachment')
}

/** The part a snippet is read from: the plain text, else the HTML. */
export function textPart(node: MessageStructureObject): MessageStructureObject | undefined {
  const leaves: MessageStructureObject[] = []
  const walk = (n: MessageStructureObject) => {
    if (n.childNodes?.length) n.childNodes.forEach(walk)
    else if (n.disposition !== 'attachment') leaves.push(n)
  }
  walk(node)
  return leaves.find((n) => n.type === 'text/plain') ?? leaves.find((n) => n.type === 'text/html')
}

/** People written to (the user wrote) or from, for the To field's suggestions. */
function noteContacts(from: Person, to: Person[], date: number, me?: string) {
  const mine = !!me && from.address.toLowerCase() === me
  const upsert = (p: Person, column: 'sent' | 'received') =>
    db.run(
      `INSERT INTO contacts (address, name, ${column}, last_at) VALUES (?, ?, 1, ?)
       ON CONFLICT(address) DO UPDATE SET ${column} = ${column} + 1, name = COALESCE(excluded.name, name), last_at = MAX(last_at, excluded.last_at)`,
      [p.address.toLowerCase(), p.name ?? null, date]
    )
  if (mine) for (const p of to) if (p.address.toLowerCase() !== me) upsert(p, 'sent')
  if (!mine && from.address) upsert(from, 'received')
}
