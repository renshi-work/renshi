import { db, notifications, sessions } from '@renshi/server'
import { actOnMessage, actOnThreads, act as runAction, undo as runUndo } from './actions'
import { agentAction as readAgentAction, agentSet as readAgentSet, forgetExpired } from './agent-sets'
import { attachmentOf, bodyOf, plainOf, sourceOf } from './body'
import { accountIds, firstAccount, myAddress } from './imap'
import { conversationView, foldersView, listPage, pageOf, placeName, type ListOptions } from './lists'
import { accountServers, accountsView as readAccountsView, forgetMailbox, placeProblem, setDefaultAccount as chooseDefault, setMailboxColor as chooseColor, syncPlace } from './mailboxes'
import { bulk as runBulk, matchCount as countMatches, matching } from './query'
import { folderRecord, marks, messageRecord, outsideHidden, placeFolders, setPref, threadAccount } from './store'
import { syncOlder } from './sync'
import {
  personLine,
  type Account,
  type AccountId,
  type Action,
  type AgentAction,
  type AgentSet,
  type AccountView,
  type BulkStep,
  type ConversationText,
  type ListQuery,
  type MailboxSignatures,
  type Place,
  type Prefs,
  type Problem,
  type SavedSignature,
  type SaveSignatureOptions,
  type Signature
} from './types'
import { signaturesOf } from './signature'
import {
  addSignaturePicture as keepSignaturePicture,
  deleteSignature as dropSignature,
  saveSignature as storeSignature,
  setDefaultSignature as chooseSignature,
  signatureInner,
  signaturePicture as readSignaturePicture
} from './signature-store'

export {
  addAttachment,
  addPicture,
  contactsLike as contacts,
  discardDraft,
  draftFromMessage,
  draftKinds,
  draftOf,
  openDrafts,
  pictureOf as picture,
  removeAttachment,
  saveDraft,
  sendDraft,
  sendDue,
  startDraft,
  undoSend
} from './compose'
export { checkKeys, describeKeys } from './sign-in'
import { DEFAULT_PREFS, HELD, draftOf, mailboxLabelOf, prefs as readPrefs, sendDue } from './compose'

/**
 * Mail's server.ts: the pages read the local copy (`folders`, `list`, `conversation`) and ask for the servers' news
 * (`sync`), which writes the copy, so their `useData` reads again. Every connection is Renshi's (`imap.ts`), one per
 * mailbox; a place without a mailbox (`/inbox`) covers every one.
 */

// Messages held for Undo when this process last stopped (the app quit during the delay) go now, the others at their
// time. Once loaded: the database may not be open yet as the module loads.
setTimeout(() => void sendDue().catch(() => undefined), 0).unref?.()

// ---- reading ----

/** One mailbox's folders and counts, else every one's together. */
export const folders = (account?: AccountId) => foldersView(account)

export const list = (place: Place, options: ListOptions = {}) => listPage(place, options)

export async function conversation(thread: string, place: Place) {
  const account = threadAccount(thread) ?? place.account ?? firstAccount()
  return conversationView(thread, place, await myAddress(account))
}

/** A message's body: fetched once, then kept. */
export const body = (id: number) => bodyOf(id)

export const attachment = (id: number, ref: string) => attachmentOf(id, ref)

/** A message's source, as a file to save ("Download message"): its subject names it. */
export async function messageSource(id: number): Promise<{ name: string; type: string; data: string }> {
  const message = messageRecord(id)
  if (!message) throw new Error('This message is no longer here.')
  const source = await sourceOf(message.account, message.folder, message.uid)
  const name = (message.subject.trim() || 'message').replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ').trim().slice(0, 120) || 'message'
  return { name: `${name}.eml`, type: 'message/rfc822', data: Buffer.from(source).toString('base64') }
}

/** What a page shows when a server is not reached, or null: the place's mailboxes' last sync. */
export const problem = (place?: Place): Problem | null => placeProblem(place)

/**
 * The servers' news for a place: each mailbox it covers (all of them without one), at once. Answers the first problem
 * (its `account` named), the local copy staying on screen.
 */
export const sync = (place?: Place): Promise<Problem | null> => syncPlace(place)

/** Older conversations of a place ("more" at the list's end). */
export async function more(place: Place) {
  await Promise.allSettled(placeFolders(place).map((f) => syncOlder(f.account, f.path)))
}

/** A search on the servers, in the place's folder or (`everywhere`) in every folder but Trash and Spam, of one mailbox or all. */
export async function search(place: Place, q: string, everywhere = false) {
  const words = q.trim()
  if (!words) return listPage(place)
  const { messages } = await matching({ place, q: words, everywhere }, { copy: 100 })
  const page = pageOf(messages, place, 100)
  if (everywhere) {
    for (const row of page.rows) {
      const found = messages.find((m) => m.thread === row.thread)
      if (found) row.where = folderRecord(found.account, found.folder)?.name ?? found.folder
    }
  }
  return { ...page, searched: true }
}

// ---- handling ----

export const act = (place: Place, threads: string[], action: Action) => runAction(place, threads, action)

/** An action on conversations by thread id (the chat's pages' rows), from `from`, the place their set was searched in (else the Inbox). */
export const actOnConversations = (threads: string[], action: Action, from?: Place) => actOnThreads(threads, action, { ...(from && { from }) })
export const undo = (token: string) => runUndo(token)

/** One message's ⋯: "Mark as unread from here", "Delete this message". */
export const actOnOne = (id: number, what: 'unreadFromHere' | 'delete') => actOnMessage(id, what)

/** Opening a conversation reads it. */
export async function read(place: Place, thread: string) {
  const unread = db.query<{ n: number }>('SELECT count(*) AS n FROM messages WHERE thread = ? AND seen = 0', [thread])[0]?.n ?? 0
  if (unread) await runAction(place, [thread], { kind: 'read', read: true })
}

/** How many conversations a query matches on the servers (UID SEARCH, no limit). */
export const matchCount = (query: ListQuery): Promise<number> => countMatches(query)

/** An action on every conversation a query matches but `except`, 500 messages a call: again with `cursor` until none. */
export const bulk = (query: ListQuery, except: string[], action: Action, cursor?: string): Promise<BulkStep> => runBulk(query, except, action, cursor)

// ---- mailboxes and settings ----

/** Every mailbox, the first first: address, its name in Mail, the user's name, signatures' names, state, default, colour, last problem. */
export const accountsView = (): AccountView[] => readAccountsView()

/** Where a new message goes from outside a mailbox's place. */
export const setDefaultAccount = (account: AccountId) => chooseDefault(account)

export const prefs = (): Prefs => readPrefs()

/**
 * Mail's prefs changed as the settings page has them. Signatures are not among them (`signature`, `signatures` and
 * `defaultSignature` are ignored, a mailbox's in `accounts` too): only the signature calls below write them, so the
 * cleaner always runs. A mailbox `accounts` leaves out keeps what it had.
 */
export function setPrefs(change: Partial<Prefs>) {
  const { signature: _text, signatures: _list, defaultSignature: _default, accounts, ...rest } = change
  const all = readPrefs()
  const next: Prefs = { ...DEFAULT_PREFS, ...all, ...rest }
  if (accounts) {
    const merged = { ...all.accounts }
    for (const [id, own] of Object.entries(accounts)) {
      const { signature: _t, signatures: _l, defaultSignature: _d, ...fields } = own
      const kept = all.accounts?.[id]
      merged[id] = { ...fields, ...(kept?.signatures && { signatures: kept.signatures }), ...(kept?.defaultSignature && { defaultSignature: kept.defaultSignature }) }
    }
    next.accounts = merged
  }
  setPref('prefs', next)
}

// ---- signatures (docs/architecture/mail-signatures-plan.md; `signature-store.ts`)

/** A mailbox's signatures, in order, and its default. */
export const signatures = (account: AccountId): MailboxSignatures => signaturesOf(readPrefs(), account)

/**
 * Saves one signature of a mailbox (added when its id is new: at `at`, else at the end), cleaned (`cleanSignature`,
 * `save`): what was kept, what the cleaner removed, the list after it. Its `data:` pictures become the mailbox's.
 */
export const saveSignature = (account: AccountId, signature: Signature, options: SaveSignatureOptions = {}): SavedSignature => storeSignature(account, signature, options)

/** Deletes one (the page's Undo saves it again, `at` its place); the default goes to the first one left. */
export const deleteSignature = (account: AccountId, id: string): MailboxSignatures => dropSignature(account, id)

/** Makes one the default: the one a new message, reply and forward from this mailbox start with. */
export const setDefaultSignature = (account: AccountId, id: string): MailboxSignatures => chooseSignature(account, id)

/**
 * Keeps a picture of a signature (pasted, dropped, picked, or fetched from the web on a paste) with the mailbox
 * (`signature_files`): the `cid:` address its text writes. PNG, JPEG, GIF or WebP up to 10 MB; refused in words.
 */
export const addSignaturePicture = (account: AccountId, picture: { name: string; type: string; data: string }): { src: string } => keepSignaturePicture(account, picture)

/** A signature's picture as the Settings editor shows it: its `cid:` read from the mailbox's as a `data:` address, else ''. */
export const signaturePicture = (account: AccountId, src: string): string => readSignaturePicture(account, src)

/**
 * The inside of a message's signature block (SDK 1.6 `RichTextSignatures.block`): signature `id` of the draft's
 * mailbox, cleaned for sending, its pictures copied into the draft's files with their `cid`s; null when it is gone.
 */
export function signatureBlock(draftId: string, id: string): string | null {
  const draft = draftOf(draftId)
  if (!draft) throw new Error('This draft is no longer here.')
  if (draft.sendAt != null) throw new Error(HELD)
  return signatureInner(draftId, draft.account, id)?.inner ?? null
}

/** A mailbox's colour, 0 to `MAILBOX_COLORS - 1` (its page's Colour). */
export const setMailboxColor = (account: AccountId, color: number): void => chooseColor(account, color)

/** The settings page's Servers: where a mailbox is (the first without one), as Renshi names the servers it signed in to. */
export const account = (id?: AccountId): Promise<Account> => accountServers(id ?? firstAccount())

/** Renshi: the user removed a mailbox. */
export const onAccountRemoved = (removed: AccountId) => forgetMailbox(removed)

// ---- the agent ----

/** An agent's set (`/set/:set`), null once expired. */
export const agentSet = (id: string): AgentSet | null => readAgentSet(id)

/** An agent's action (its Confirm card), null once gone. */
export const agentAction = (id: string): AgentAction | null => readAgentAction(id)

/** A conversation as the agent gets it: every message's text (fetched now when it was not yet). */
export async function conversationText(thread: string, place: Place): Promise<ConversationText> {
  const view = conversationView(thread, place, await myAddress(threadAccount(thread) ?? firstAccount()))
  const parts: string[] = []
  for (const m of view.messages) {
    // Fetched once, then kept: its text and its attachments' names.
    const body = await bodyOf(m.id).catch(() => undefined)
    const text = plainOf(m.id) ?? m.snippet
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
  const mailbox = accountIds().length > 1 && view.account ? ` · ${mailboxLabelOf(view.account) ?? (await myAddress(view.account))}` : ''
  const meta = `${n} message${n === 1 ? '' : 's'} · ${view.where}${mailbox}`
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
  db.run('INSERT INTO thread_sessions (account, thread, session_id, linked_at) VALUES (?, ?, ?, ?) ON CONFLICT DO NOTHING', [threadAccount(thread) ?? firstAccount(), thread, sessionId, Date.now()])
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
  password: { label: 'The password is no longer accepted', icon: 'triangle-alert', sound: false, quick: [] },
  unsent: { label: 'A message could not be sent', icon: 'triangle-alert', sound: false, quick: [] }
}
export const notificationQuick = ['attach-to-chat']

/** Each minute: the messages held whose time came (a timer lost), every inbox's news, their unread conversations as one list. */
export const background = { every: '1m', run: checkInboxes }

async function checkInboxes() {
  // Not awaited: a delivery going (its copy in Sent may take long) keeps no check waiting, nor the inboxes.
  void sendDue().catch(() => undefined)
  const inbox = { box: 'inbox' } as const
  const ids = accountIds()
  await syncPlace(inbox)
  const several = ids.length > 1
  const failed: Problem[] = []
  for (const id of ids) {
    const p = placeProblem({ ...inbox, account: id })
    if (!p) continue
    failed.push(p)
    if (p.kind === 'password') {
      const address = mailboxLabelOf(id) ?? (await myAddress(id))
      notifications.send({
        id: `password:${id}`,
        kind: 'password',
        title: 'Mail',
        text: several && address ? `The password of ${address} is no longer accepted. Change it in Settings, Mail.` : 'The password is no longer accepted. Change it in Settings, Mail.',
        page: '/settings'
      })
    }
  }
  forgetExpired()
  // Every mailbox's unread conversations in one list: a sync with one inbox's alone would take the others' away.
  const page = listPage(inbox, { limit: 40 * ids.length })
  const hidden = outsideHidden(inbox)
  const addresses = new Map<string, string | undefined>()
  for (const id of ids) addresses.set(id, several ? (mailboxLabelOf(id) ?? (await myAddress(id))) : undefined)
  notifications.sync(
    page.rows
      .filter((row) => row.unread)
      .map((row) => {
        const last = db.query<{ from: string; snippet: string }>(`SELECT from_json AS "from", snippet FROM messages WHERE thread = ?${hidden.sql} ORDER BY date DESC LIMIT 1`, [row.thread, ...hidden.params])[0]
        const from = last ? (JSON.parse(last.from) as { name?: string; address: string }) : undefined
        const where = (row.account && addresses.get(row.account)) || 'Inbox'
        return {
          id: row.thread,
          kind: 'mail',
          title: row.subject || 'No subject',
          text: `${from?.name || from?.address || row.people}: ${last?.snippet ?? row.snippet}`,
          page: `/inbox/${row.thread}`,
          item: { title: row.subject || 'No subject', id: row.thread, kind: 'Email', meta: `${row.people} · ${where}`, text: `Email conversation: ${row.subject || 'No subject'}\nFrom ${row.people}\n\n${row.snippet}`, path: `/inbox/${row.thread}` },
          at: row.at,
          read: false
        }
      })
  )
  // Every mailbox failed: the run failed. One alone failing still lists the others' news.
  if (failed.length === ids.length && failed.length) throw new Error(failed[0].text)
}

export const onNotification = {
  read: (n: { id: string }, read: boolean) => runAction({ box: 'inbox' }, [n.id], { kind: 'read', read })
}

export const notificationActions = [
  { id: 'archive', label: 'Archive', icon: 'archive', key: 'E', kinds: ['mail'], run: (n: { id: string }) => runAction({ box: 'inbox' }, [n.id], { kind: 'archive' }), then: 'gone' }
]

/** The place a page's path names, for the item's place line. */
export const nameOf = (place: Place) => placeName(place)

