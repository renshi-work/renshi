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
 * Where a list is: one of the boxes, or a folder of the user's by its path on the server. A page's path names it:
 * `/inbox`, `/folder/<path, encoded>`.
 */
export type Place = { box: Box } | { folder: string }

export interface Person {
  name?: string
  address: string
}

export interface FolderRow {
  path: string
  /** Its whole name, parents included: "Customers / Meridian". */
  name: string
  unread: number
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
}

/** Why the server was not reached: shown over the list or the conversation, the local copy still readable. */
export type Problem = { kind: 'offline' | 'password' | 'server'; text: string }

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
}

export interface Prefs {
  /** "Name shown to others": the From's name. */
  name: string
  signature: string
  /** Remote images: shown always, or asked for each message. */
  images: 'ask' | 'always'
  /** Senders whose images always show ("Always from ‹sender›"). */
  imagesFrom: string[]
}

/** What the settings page shows of where the mailbox is. */
export interface Account {
  address?: string
  imap?: string
  smtp?: string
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
  return 'box' in place ? `/${place.box}` : `/folder/${encodeURIComponent(place.folder)}`
}

/** A person as a list shows them: the name, else the address. */
export function personName(p: Person): string {
  return p.name?.trim() || p.address
}

/** `Name <address>`, or the address. */
export function personLine(p: Person): string {
  return p.name?.trim() ? `${p.name.trim()} <${p.address}>` : p.address
}

export const MAX_ATTACHMENTS_BYTES = 25 * 1024 * 1024
