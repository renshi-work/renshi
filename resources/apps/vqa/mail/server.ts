import { db, notifications, sessions } from '@renshi/server'
import { actOnMessage, act as runAction, undo as runUndo } from './actions'
import { attachmentOf, bodyOf, plainOf, sourceOf } from './body'
import { dropImap, imap, incomingServer, myAddress, outgoingServer, problemOf, withFolder } from './imap'
import { conversationView, foldersView, listPage, pageOf, placeName, type ListOptions } from './lists'
import { MESSAGE_COLUMNS, allFolders, folderOf, hiddenFolders, marks, messageRecord, placeFolder, setPref, type MessageRecord } from './store'
import { copyMessages, syncFolder, syncFolders, syncOlder } from './sync'
import { personLine, type Account, type Action, type ConversationText, type Place, type Prefs, type Problem } from './types'

export { addAttachment, contactsLike as contacts, discardDraft, draftFromMessage, draftKinds, draftOf, openDrafts, removeAttachment, saveDraft, sendDraft, startDraft } from './compose'
export { checkKeys, describeKeys } from './sign-in'
import { DEFAULT_PREFS, prefs as readPrefs } from './compose'

/**
 * Mail's server.ts: the pages read the local copy (`folders`, `list`, `conversation`) and ask for the server's news
 * (`sync`), which writes the copy, so their `useData` reads again. Every connection is Renshi's (`imap.ts`).
 */

// ---- reading ----

export const folders = () => foldersView()

export const list = (place: Place, options: ListOptions = {}) => listPage(place, options)

export async function conversation(thread: string, place: Place) {
  return conversationView(thread, place, await myAddress())
}

/** A message's body: fetched once, then kept. */
export const body = (id: number) => bodyOf(id)

export const attachment = (id: number, ref: string) => attachmentOf(id, ref)

/** A message's source, as a file to save ("Download message"): its subject names it. */
export async function messageSource(id: number): Promise<{ name: string; type: string; data: string }> {
  const message = messageRecord(id)
  if (!message) throw new Error('This message is no longer here.')
  const source = await sourceOf(message.folder, message.uid)
  const name = (message.subject.trim() || 'message').replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ').trim().slice(0, 120) || 'message'
  return { name: `${name}.eml`, type: 'message/rfc822', data: Buffer.from(source).toString('base64') }
}

/** What a page shows when the server is not reached, or null. Kept from the last sync. */
let lastProblem: Problem | null = null
export const problem = () => lastProblem

/**
 * The server's news for a place: the folders, then its folder (and the Inbox's, for the counts). Answers the problem
 * when the server was not reached, the local copy staying on screen.
 */
export async function sync(place?: Place): Promise<Problem | null> {
  try {
    await syncFolders()
    const paths = new Set<string>()
    const inbox = folderOf('inbox')
    if (inbox) paths.add(inbox.path)
    const folder = place && placeFolder(place)
    if (folder) paths.add(folder.path)
    if (place && 'box' in place && place.box === 'starred' && !folder) {
      for (const role of ['sent', 'archive'] as const) {
        const f = folderOf(role)
        if (f) paths.add(f.path)
      }
    }
    // Sent too: a conversation shows the user's replies.
    const sent = folderOf('sent')
    if (sent) paths.add(sent.path)
    for (const path of paths) await syncFolder(path)
    lastProblem = null
  } catch (err) {
    lastProblem = problemOf(err)
    if (lastProblem.kind === 'password') dropImap()
  }
  return lastProblem
}

/** Older conversations of a place ("more" at the list's end). */
export async function more(place: Place) {
  const folder = placeFolder(place)
  if (folder) await syncOlder(folder.path)
}

/** A search on the server, in the place's folder or (`everywhere`) in every folder but Trash and Spam. */
export async function search(place: Place, q: string, everywhere = false) {
  const words = q.trim()
  if (!words) return listPage(place)
  const targets = everywhere
    ? allFolders().filter((f) => f.role !== 'trash' && f.role !== 'spam' && f.role !== 'all' && f.role !== 'starred' && f.role !== 'important')
    : [placeFolder(place)].filter((f) => !!f)
  const found: MessageRecord[] = []
  const flow = await imap()
  const gmail = flow.capabilities.has('X-GM-EXT-1')
  for (const folder of targets) {
    await withFolder(folder.path, async (f) => {
      const uids = ((await f.search(gmail ? { gmraw: words } : { text: words }, { uid: true })) || []).sort((a, b) => b - a).slice(0, 100)
      if (!uids.length) return
      const known = new Set(db.query<{ uid: number }>(`SELECT uid FROM messages WHERE folder = ? AND uid IN (${marks(uids.length)})`, [folder.path, ...uids]).map((r) => r.uid))
      const missing = uids.filter((uid) => !known.has(uid))
      if (missing.length) await copyMessages(f, folder.path, missing.join(','), true, (await myAddress())?.toLowerCase())
      found.push(...db.query<MessageRecord>(`SELECT ${MESSAGE_COLUMNS} FROM messages WHERE folder = ? AND uid IN (${marks(uids.length)})`, [folder.path, ...uids]))
    })
  }
  found.sort((a, b) => b.date - a.date)
  const page = pageOf(found, place, 100)
  if (everywhere) {
    const names = new Map(allFolders().map((f) => [f.path, f.name]))
    for (const row of page.rows) {
      const folder = found.find((m) => m.thread === row.thread)?.folder
      if (folder) row.where = names.get(folder) ?? folder
    }
  }
  return { ...page, searched: true }
}

// ---- handling ----

export const act = (place: Place, threads: string[], action: Action) => runAction(place, threads, action)
export const undo = (token: string) => runUndo(token)

/** One message's ⋯: "Mark as unread from here", "Delete this message". */
export const actOnOne = (id: number, what: 'unreadFromHere' | 'delete') => actOnMessage(id, what)

/** Opening a conversation reads it. */
export async function read(place: Place, thread: string) {
  const unread = db.query<{ n: number }>('SELECT count(*) AS n FROM messages WHERE thread = ? AND seen = 0', [thread])[0]?.n ?? 0
  if (unread) await runAction(place, [thread], { kind: 'read', read: true })
}

// ---- settings ----

export const prefs = (): Prefs => readPrefs()
export function setPrefs(change: Partial<Prefs>) {
  setPref('prefs', { ...DEFAULT_PREFS, ...readPrefs(), ...change })
}

/** The settings page's Servers: where the mailbox is, as Renshi names the servers it signed in to (no key read here). */
export async function account(): Promise<Account> {
  const [address, incoming, outgoing] = await Promise.all([myAddress(), incomingServer(), outgoingServer()])
  return { address, imap: incoming, smtp: outgoing }
}

// ---- the agent ----

/** A conversation as the agent gets it: every message's text (fetched now when it was not yet). */
export async function conversationText(thread: string, place: Place): Promise<ConversationText> {
  const view = conversationView(thread, place, await myAddress())
  const parts: string[] = []
  for (const m of view.messages) {
    let text = plainOf(m.id)
    if (text === undefined) {
      await bodyOf(m.id).catch(() => undefined)
      text = plainOf(m.id) ?? m.snippet
    }
    const body = await bodyOf(m.id).catch(() => undefined)
    const lines = [
      `From: ${personLine(m.from)}`,
      m.to.length ? `To: ${m.to.map(personLine).join(', ')}` : '',
      m.cc.length ? `Cc: ${m.cc.map(personLine).join(', ')}` : '',
      `Date: ${new Date(m.at).toISOString()}`,
      m.draft ? 'A draft of the user’s, not sent.' : '',
      body?.attachments.length ? `Attachments: ${body.attachments.map((a) => a.name).join(', ')}` : ''
    ].filter(Boolean)
    parts.push(`${lines.join('\n')}\n\n${text}`)
  }
  const n = view.messages.length
  const meta = `${n} message${n === 1 ? '' : 's'} · ${view.where}`
  return {
    title: view.subject || 'No subject',
    meta,
    text: `Email conversation: ${view.subject || 'No subject'}\n${meta}\n\n${parts.join('\n\n---\n\n')}`
  }
}

// ---- sessions ----

export function sessionLinks() {
  return db.query<{ thread: string; sessionId: string }>('SELECT thread, session_id AS sessionId FROM thread_sessions ORDER BY linked_at DESC')
}

export function linkSession(thread: string, sessionId: string) {
  db.run('INSERT INTO thread_sessions (thread, session_id, linked_at) VALUES (?, ?, ?) ON CONFLICT DO NOTHING', [thread, sessionId, Date.now()])
  const alive = sessions().map((s) => s.id)
  if (alive.length) db.run(`DELETE FROM thread_sessions WHERE session_id NOT IN (${marks(alive.length)})`, alive)
}

export function unlinkSession(thread: string, sessionId: string) {
  db.run('DELETE FROM thread_sessions WHERE thread = ? AND session_id = ?', [thread, sessionId])
}

/** Renshi: a session started on a conversation, or given one in a message. */
export const onSession = (item: { id?: string; kind?: string }, session: { id: string }) => {
  if (item.kind === 'Email' && item.id) linkSession(item.id, session.id)
}

// ---- notifications ----

export const notificationKinds = {
  mail: { label: 'New mail in the inbox', icon: 'mail', banner: false, sound: false },
  password: { label: 'The password is no longer accepted', icon: 'triangle-alert', sound: false, quick: [] }
}
export const notificationQuick = ['attach-to-chat']

/** Each minute: the Inbox's news, and its unread conversations as the list. */
export const background = { every: '1m', run: checkInbox }

async function checkInbox() {
  const inbox = { box: 'inbox' } as const
  const problem = await sync(inbox)
  if (problem?.kind === 'password') {
    notifications.send({ id: 'password', kind: 'password', title: 'Mail', text: 'The password is no longer accepted. Change it in Settings, Mail.', page: '/settings' })
  }
  if (problem) throw new Error(problem.text)
  const page = listPage(inbox, { limit: 40 })
  const hidden = hiddenFolders(inbox)
  notifications.sync(
    page.rows
      .filter((row) => row.unread)
      .map((row) => {
        const last = db.query<{ from: string; snippet: string }>(
          `SELECT from_json AS "from", snippet FROM messages WHERE thread = ?${hidden.length ? ` AND folder NOT IN (${marks(hidden.length)})` : ''} ORDER BY date DESC LIMIT 1`,
          [row.thread, ...hidden]
        )[0]
        const from = last ? (JSON.parse(last.from) as { name?: string; address: string }) : undefined
        return {
          id: row.thread,
          kind: 'mail',
          title: row.subject || 'No subject',
          text: `${from?.name || from?.address || row.people}: ${last?.snippet ?? row.snippet}`,
          page: `/inbox/${row.thread}`,
          item: { title: row.subject || 'No subject', id: row.thread, kind: 'Email', meta: `${row.people} · Inbox`, text: `Email conversation: ${row.subject || 'No subject'}\nFrom ${row.people}\n\n${row.snippet}`, path: `/inbox/${row.thread}` },
          at: row.at,
          read: false
        }
      })
  )
}

export const onNotification = {
  read: (n: { id: string }, read: boolean) => runAction({ box: 'inbox' }, [n.id], { kind: 'read', read })
}

export const notificationActions = [
  { id: 'archive', label: 'Archive', icon: 'archive', key: 'E', kinds: ['mail'], run: (n: { id: string }) => runAction({ box: 'inbox' }, [n.id], { kind: 'archive' }), then: 'gone' }
]

/** The place a page's path names, for the item's place line. */
export const nameOf = (place: Place) => placeName(place)
