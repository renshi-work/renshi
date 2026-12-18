/**
 * The contract between Mail's pages and its server.ts: what crosses as `server.<name>(…)`. Imports nothing, so both sides
 * read it (the pages never import server code, server.ts never imports a page's packages).
 */

/** The mailbox's own folders, by what they are for: the path's first part (`/inbox/…`). */
export type Box = 'inbox' | 'starred' | 'drafts' | 'sent' | 'archive' | 'spam' | 'trash'
export const BOXES: Box[] = ['inbox', 'starred', 'drafts', 'sent', 'archive', 'spam', 'trash']
export const BOX_NAMES: Record<Box, string> = {
  inbox: 'Inbox',
  starred: 'Starred',
  drafts: 'Drafts',
  sent: 'Sent',
  archive: 'Archive',
  spam: 'Spam',
  trash: 'Trash'
}

/**
 * One of the installation's mailboxes: its account's id (`AppAccountInfo.id` of `useAccounts()` / `accounts()`).
 */
export type AccountId = string

/**
 * The first mailbox: the installation's own keys, the one v1 had. Its rows keep v1's thread ids, and data from before
 * several mailboxes is its own (the columns' default).
 */
export const FIRST_ACCOUNT: AccountId = '1'

/**
 * Where a list is: one of the boxes, or a folder of the user's by its path on the server, in one mailbox (`account`) or
 * in every one (no `account`: "All inboxes"). A page's path names it: `/inbox` (every mailbox), `/m/<account>/inbox`,
 * `/m/<account>/folder/<path, encoded>`; v1's `/folder/<path>` is the first mailbox that has it.
 */
export type Place = ({ box: Box } | { folder: string }) & { account?: AccountId }

/** What a list holds: a place, narrowed by its Unread tab and words searched (`matchCount`, `bulk`, a set's `rest`). */
export interface ListQuery {
  place: Place
  unread?: boolean
  /** Words searched. */
  q?: string
  /** A search in every folder but Trash and Spam (of the place's mailbox, or of every one). */
  everywhere?: boolean
}

/**
 * The conversations ticked in a list (`selection.ts`): some by their thread ids, or all those a query matches but
 * `except`, `count` of them when it was taken (`anchor`: the last one ticked, where ⇧-click extends from).
 */
export type MailSelection = { mode: 'ids'; ids: string[]; anchor?: string } | { mode: 'all'; query: ListQuery; count: number; except: string[]; anchor?: string }

export interface Person {
  name?: string
  address: string
}

export interface FolderRow {
  path: string
  /** Its whole name, parents included: "Customers / Meridian". */
  name: string
  unread: number
  /** Its mailbox, when the folders of several are listed together (`folders()` with several mailboxes). */
  account?: AccountId
}

export interface Folders {
  /** The count beside each box: unread, Drafts its drafts. */
  counts: Partial<Record<Box, number>>
  own: FolderRow[]
  /** No folder known yet: the first sync runs. */
  first: boolean
  /** When the Inbox was last brought up to date: "This is the copy from 14:02" offline. */
  syncedAt?: number
}

/** One conversation in a list. */
export interface ListRow {
  /** The conversation's id: its path's last part. */
  thread: string
  subject: string
  /** Who wrote it, first names when several: "Aleksandra Wiśniewska-Kowalczyk, Tomás". Sent: who it went to. */
  people: string
  /** Sent shows "To ‹people›". */
  to: boolean
  /** Messages in the conversation (1 shows no count). */
  count: number
  unread: boolean
  starred: boolean
  attachments: boolean
  /** A draft of the user's is in it: its snippet starts with "Draft". */
  draft: boolean
  snippet: string
  at: number
  /** A search in every folder: the folder it was found in ("Archive"). */
  where?: string
  /** Its mailbox, where several are listed together (the row's coloured initial); absent: the first. */
  account?: AccountId
  /** Its draft is being sent (held for Undo): "Sending…", not "Draft". */
  sending?: boolean
}

/** Why the server was not reached: shown over the list or the conversation, the local copy still readable. */
export type Problem = { kind: 'offline' | 'password' | 'server'; text: string; account?: AccountId }

export interface ListPage {
  rows: ListRow[]
  /** More are on the server, older than the last row. */
  more: boolean
  /** A server search: whether it was asked and how it went (`search`). */
  searched?: boolean
}

export interface AttachmentInfo {
  /** What `attachment(message, ref)` takes back. */
  ref: string
  name: string
  type: string
  size: number
}

/** One message of a conversation, as the conversation shows it. */
export interface MessageView {
  /** Mail's own id of it (the local copy's row). */
  id: number
  from: Person
  to: Person[]
  cc: Person[]
  bcc: Person[]
  replyTo: Person[]
  /** The user wrote it. */
  mine: boolean
  at: number
  snippet: string
  unread: boolean
  starred: boolean
  draft: boolean
  attachments: boolean
  /** The folder it is in, for "Inbox", "Sent" beside it. */
  folder: string
  /** A draft being sent (held for Undo): it shows "Sending…", not Edit draft. */
  sending?: boolean
}

/** A message's body, fetched when it is opened. */
export interface MessageBody {
  /**
   * As the sender wrote it: HTML is shown only after the page made it safe (no script, no form, no remote image until
   * asked). Inline images (`cid:`) are given as `data:` addresses already.
   */
  html?: string
  text?: string
  attachments: AttachmentInfo[]
  /** It asks for images or styles from the web. */
  remote: boolean
  /** The message could not be read (its encoding is unknown): it shows its source's text. */
  unreadable?: boolean
}

export interface Conversation {
  thread: string
  subject: string
  /** Where it is listed: the box or folder it was opened from, by name ("Inbox"). */
  where: string
  messages: MessageView[]
  /** The newest message the user can answer (not a draft of theirs). */
  last?: number
  /** A conversation found nowhere (deleted, moved by another app). */
  gone?: boolean
  /** Its mailbox (the head names it when there are several); absent: the first. */
  account?: AccountId
}

/** What a conversation item gives the agent: its messages as text, built by `conversationText`. */
export interface ConversationText {
  title: string
  meta: string
  text: string
}

/** Actions on whole conversations, in the box they are shown in. */
export type Action =
  | { kind: 'archive' }
  | { kind: 'delete' }
  | { kind: 'deleteForGood' }
  | { kind: 'spam' }
  | { kind: 'notSpam' }
  | { kind: 'inbox' }
  | { kind: 'move'; folder: string }
  /** A copy in that folder too, the conversation staying where it is: Gmail's label. */
  | { kind: 'label'; folder: string }
  | { kind: 'read'; read: boolean }
  | { kind: 'star'; star: boolean }

/** What an action did: the toast's words, and what Undo puts back. */
export interface Done {
  /** "Archived", "2 conversations moved to Customers". */
  said: string
  /** Undo's token: absent for what Undo cannot take back (Delete for good). */
  undo?: string
}

export type DraftKind = 'new' | 'reply' | 'replyAll' | 'forward'

export interface DraftAttachment {
  id: string
  name: string
  type: string
  size: number
}

/** A message being written: kept on this computer at each change, and in the mailbox's Drafts. */
export interface Draft {
  id: string
  /** The mailbox it is sent from: a reply's is its message's, a new one the place's, else the default. */
  account: AccountId
  kind: DraftKind
  /** The conversation it answers or forwards. */
  thread?: string
  /** The message it answers or forwards. */
  about?: number
  to: Person[]
  cc: Person[]
  bcc: Person[]
  subject: string
  /** The text as written (the editor's HTML); the signature in it. */
  html: string
  /** The answered message is quoted under the text when sent. */
  quote: boolean
  attachments: DraftAttachment[]
  /** When it was last saved (in the mailbox's Drafts too, once `saved`). */
  savedAt?: number
  /** Kept in the mailbox's Drafts. */
  saved?: boolean
  /** Its version: each change adds one, the user's and the agent's (`update_draft` and Send refuse an older one). */
  revision?: number
  /** Who wrote this version: the user, or the agent (`draft_replies`, `update_draft`). */
  by?: 'user' | 'agent'
  /** The text before the agent's last change: the review shows the change, with Keep / Revert. */
  previous?: string
  /** Sent, and held until then (ms) for Undo: locked, every change refused. */
  sendAt?: number
  /** Why its last send failed: it came back to Drafts. */
  sendError?: string
}

/** How long a message sent is held before it goes, for Undo (Settings' "Undo send"); 10 s unless chosen. */
export const UNDO_SEND_SECONDS = [5, 10, 20, 30] as const
export type UndoSendSeconds = (typeof UNDO_SEND_SECONDS)[number]
export const DEFAULT_UNDO_SEND: UndoSendSeconds = 10

/** A message sent: held until `sendAt`, then it goes, unless Undo (`undoSend`) takes it back first. */
export interface HeldSend {
  said: string
  draft: string
  sendAt: number
  seconds: number
  thread?: string
}

/**
 * One of a mailbox's signatures: HTML cleaned at each save (`signature.ts` `cleanSignature`, its own allow-list: tables,
 * inline styles, links, pictures), its pictures `cid:` of `signature_files` (a web picture not fetched yet stays at
 * its `https:` address, never sent). Saved by `saveSignature` only, never by `setPrefs`.
 */
export interface Signature {
  /** Its id in the mailbox (a UUID; `v1` for the one migrated from v1's plain text). */
  id: string
  /** "Full", "Short": the list's and the message's menu's name. */
  name: string
  html: string
  /** When it was last saved (ms): "Saved 14:46". */
  savedAt?: number
}

/** A mailbox's signatures as the pages list them (`AccountView`, the message's menu): no HTML. */
export interface SignatureChoice {
  id: string
  name: string
}

/** A mailbox's signatures, in order, and the default one (always one of them while there are any). */
export interface MailboxSignatures {
  signatures: Signature[]
  defaultSignature?: string
}

/** What `saveSignature` kept: the signature as cleaned, and what the cleaner took out, in words ("a script (…/track.js)"). */
export interface SavedSignature {
  signature: Signature
  /** One line each, for "Mail removed 3 things from the pasted signature"; [] when nothing went. */
  removed: string[]
  /** The mailbox's list after it. */
  list: MailboxSignatures
}

/**
 * Where a signature goes in `saveSignature`: `at` (its place in the list, a deleted one's on Undo; the end by default),
 * `makeDefault` (also the default; the first signature of a mailbox always is).
 */
export interface SaveSignatureOptions {
  at?: number
  makeDefault?: boolean
}

/** The block a message's signature is in its HTML (SDK 1.6 `RichTextSignatures`): `<div data-renshi-signature="id" …>`. */
export const SIGNATURE_BLOCK_ATTRIBUTE = 'data-renshi-signature'
/** The block's name attribute: the signature's name when it was put in. */
export const SIGNATURE_NAME_ATTRIBUTE = 'data-renshi-signature-name'

/** One mailbox's own prefs (the first one's are `Prefs`' top fields, v1's). */
export interface MailboxPrefs {
  /** "Your name": the From's name, shown to the people written to. */
  name: string
  /** v1's plain-text signature: read once, by the migration to `signatures` (`signature.ts` `migrateSignatures`), then gone. */
  signature?: string
  /** Its signatures, in order (`MailboxSignatures`; written by `saveSignature` and the calls beside it). */
  signatures?: Signature[]
  /** The id of the one a new message, reply and forward start with. */
  defaultSignature?: string
  /** Its name in Mail ("Work"), the user's alone: without one, its address stands for it (`mailboxLabel`). */
  mailboxName?: string
}

export interface Prefs {
  /** "Your name": the From's name (the first mailbox's; the others' in `accounts`). */
  name: string
  /** v1's plain-text signature of the first mailbox (`MailboxPrefs.signature`): read once by the migration. */
  signature?: string
  /** The first mailbox's signatures (`MailboxPrefs.signatures`). */
  signatures?: Signature[]
  /** The first mailbox's default signature (`MailboxPrefs.defaultSignature`). */
  defaultSignature?: string
  /** The first mailbox's name in Mail (`MailboxPrefs.mailboxName`). */
  mailboxName?: string
  /** The other mailboxes' prefs, by account. */
  accounts?: Record<AccountId, MailboxPrefs>
  /** Where a new message is sent from outside a mailbox's place; the first without. */
  defaultAccount?: AccountId
  /** Remote images: shown always, or asked for each message. */
  images: 'ask' | 'always'
  /** Senders whose images always show ("Always from ‹sender›"). */
  imagesFrom: string[]
  /** How many seconds a message sent is held for Undo (`UNDO_SEND_SECONDS`). */
  undoSend?: UndoSendSeconds
}

/** The colours a mailbox's initial takes (`AccountView.color`): 8 of them, chosen in its page (`setMailboxColor`). */
export const MAILBOX_COLORS = 8

/** What the settings page shows of where the mailbox is. */
export interface Account {
  address?: string
  imap?: string
  smtp?: string
}

/** One mailbox as the pages show it (`accountsView`): Settings → Mailboxes, the sidebar, the From menu. */
export interface AccountView {
  id: AccountId
  address: string
  /** Its name in Mail ("Work"), when the user gave one: shown for it, else the address (`mailboxLabel`). */
  mailboxName?: string
  /** The user's name shown to others. */
  name: string
  /** Its signatures' names, in order (the HTML: `signatures(account)`, a message's block: `signatureBlock`). */
  signatures: SignatureChoice[]
  /** The one a new message, reply and forward start with; absent when it has none. */
  defaultSignature?: string
  /** Renshi's word on its keys (`AppAccountInfo.state`): a refused one cannot send. */
  state: 'connected' | 'refused' | 'missing' | 'unchecked'
  /** Refused: the server's words. */
  line?: string
  imap?: string
  smtp?: string
  /** Where a new message goes from outside a mailbox's place. */
  default: boolean
  /** Its initial's colour, 0–7, kept as long as it exists. */
  color: number
  /** Its last sync's problem. */
  problem?: Problem
  /** Its first sync, while it runs: how far, 0–1. */
  progress?: number
}

// ---- the agent's sets, drafts and actions (the chat's pages, `/agent/*` and `/set/:set`)

/** Where one conversation of an agent's set stands: open, sent, its draft kept, skipped, archived. */
export type AgentSetItemState = 'open' | 'sent' | 'kept' | 'skipped' | 'archived'

/** One conversation the agent found or answered (`search_mail`, `draft_replies`). */
export interface AgentSetItem {
  thread: string
  account: AccountId
  subject: string
  /** Who wrote it, as a list row says it. */
  people: string
  snippet: string
  at: number
  unread: boolean
  /** The agent's draft for it (`draft_replies`). */
  draft?: string
  state: AgentSetItemState
  /** No longer in the mailbox ("No longer in this mailbox"). */
  gone?: boolean
  /** Its draft is being sent, held until then (ms) for Undo. */
  sendAt?: number
}

/**
 * What the agent handed over in a chat: conversations it found (`list`, page `/agent/list`) or answered with drafts
 * (`review`, page `/agent/review`). Opened in Mail as `/set/<id>` until it expires (then 404).
 */
export interface AgentSet {
  id: string
  kind: 'list' | 'review'
  /** "Unanswered from Meridian". */
  title: string
  /** The search it came from, when it came from one. */
  query?: ListQuery
  /** How many matched, all of them (`items` holds the first). */
  count: number
  items: AgentSetItem[]
  createdAt: number
  expiresAt: number
}

/** Where an agent's action stands: waiting for the user's Confirm, done, undone, cancelled, or gone stale. */
export type AgentActionState = 'pending' | 'done' | 'undone' | 'cancelled' | 'expired'

/**
 * An action the agent asked for (`archive`, `move`, `label`, `mark_read`, `star`; page `/agent/action`): over 5
 * conversations it waits as `pending` for the user's Confirm, else it is done at once, with Undo.
 */
export interface AgentAction {
  id: string
  action: Action
  /** How many conversations, all of them. */
  count: number
  /** The first 5, as the card lists them. */
  first: { thread: string; account: AccountId; subject: string; people: string }[]
  state: AgentActionState
  /** Once done: the toast's words and Undo's token. */
  said?: string
  undo?: string
  createdAt: number
}

/** A step of the reply review on one conversation (`review_step`): what its buttons do besides Send (`reopen`: Undo of its archive). */
export type ReviewStep = 'skip' | 'keep' | 'archive' | 'revert' | 'reopen'

/** One call of `bulk` (500 conversations at most): how far the run is, and where the next call starts. */
export interface BulkStep {
  done: number
  total: number
  /** The next call's start; absent once the run is over. */
  cursor?: string
  /** Over: the toast's words, and one Undo for the whole run. */
  said?: string
  undo?: string
  /** Cut short by the server: why (`undo` then takes back what was done). */
  stopped?: string
}

/** The sessions linked to conversations, by `onSession` or "Attach to chat". */
export interface ThreadSession {
  thread: string
  sessionId: string
}

/** A conversation's path in the app, from where it is listed. */
export function conversationPath(place: Place, thread: string): string {
  return `${placePath(place)}/${thread}`
}

export function placePath(place: Place): string {
  const inside = 'box' in place ? `/${place.box}` : `/folder/${encodeURIComponent(place.folder)}`
  return place.account === undefined ? inside : `/m/${encodeURIComponent(place.account)}${inside}`
}

/** A person as a list shows them: the name, else the address. */
export function personName(p: Person): string {
  return p.name?.trim() || p.address
}

/** `Name <address>`, or the address. */
export function personLine(p: Person): string {
  return p.name?.trim() ? `${p.name.trim()} <${p.address}>` : p.address
}

/** A mailbox as the pages and texts name it: its name in Mail ("Work"), else its address. */
export function mailboxLabel(a: { mailboxName?: string; address: string }): string {
  return a.mailboxName?.trim() || a.address
}

/** A mailbox named with its address where there is room (a tooltip, the agent): "Work (sam@…)", else the address. */
export function mailboxTitle(a: { mailboxName?: string; address: string }): string {
  const name = a.mailboxName?.trim()
  return name && name !== a.address ? `${name} (${a.address})` : a.address
}

export const MAX_ATTACHMENTS_BYTES = 25 * 1024 * 1024

/** The pictures a draft's text takes (pasted, dropped or picked in the editor): the kinds every mail program shows. */
export const PICTURE_TYPES = ['image/png', 'image/jpeg', 'image/gif', 'image/webp']
/** One picture at most; with the attachments they go up to `MAX_ATTACHMENTS_BYTES` in all. */
export const MAX_PICTURE_BYTES = 10 * 1024 * 1024
