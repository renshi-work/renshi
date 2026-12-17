import { blob, index, integer, primaryKey, sqliteTable, text } from 'drizzle-orm/sqlite-core'

/**
 * The local copy of the mailbox: what the pages show first, before the server answers, and offline. The server is the
 * truth: a sync brings each folder back to it (`sync.ts`).
 */

/** The server's folders, with where their sync stands. */
export const folders = sqliteTable('folders', {
  path: text('path').primaryKey(),
  /** Its whole name, parents joined by " / ". */
  name: text('name').notNull(),
  /** What it is for: inbox, sent, drafts, archive (or Gmail's All Mail), spam, trash, starred (Gmail's), else null. */
  role: text('role'),
  uidValidity: text('uid_validity'),
  uidNext: integer('uid_next'),
  /** CONDSTORE's HIGHESTMODSEQ at the last sync, as text (a bigint). */
  modseq: text('modseq'),
  /** The oldest UID copied: older ones come with "more". */
  oldest: integer('oldest'),
  /** Every message of the folder is copied. */
  complete: integer('complete', { mode: 'boolean' }).notNull().default(false),
  unread: integer('unread').notNull().default(0),
  total: integer('total').notNull().default(0),
  syncedAt: integer('synced_at')
})

/** One message in one folder (Gmail lists the same message in several: one row each, the same `messageId`). */
export const messages = sqliteTable(
  'messages',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    folder: text('folder').notNull(),
    uid: integer('uid').notNull(),
    /** The Message-ID header, without its brackets. */
    messageId: text('message_id'),
    /** The conversation: Gmail's thread id, else the root of its References. */
    thread: text('thread').notNull(),
    subject: text('subject').notNull().default(''),
    /** JSON: Person. */
    from: text('from_json').notNull(),
    /** JSON: Person[]. */
    to: text('to_json').notNull().default('[]'),
    cc: text('cc_json').notNull().default('[]'),
    bcc: text('bcc_json').notNull().default('[]'),
    replyTo: text('reply_to_json').notNull().default('[]'),
    inReplyTo: text('in_reply_to'),
    /** The References header's ids, space-separated. */
    refs: text('refs'),
    date: integer('date').notNull(),
    seen: integer('seen', { mode: 'boolean' }).notNull().default(false),
    flagged: integer('flagged', { mode: 'boolean' }).notNull().default(false),
    answered: integer('answered', { mode: 'boolean' }).notNull().default(false),
    draft: integer('draft', { mode: 'boolean' }).notNull().default(false),
    attachments: integer('attachments', { mode: 'boolean' }).notNull().default(false),
    snippet: text('snippet').notNull().default(''),
    size: integer('size').notNull().default(0)
  },
  (t) => [index('messages_folder_uid').on(t.folder, t.uid), index('messages_thread').on(t.thread), index('messages_message_id').on(t.messageId)]
)

/** A message's body, kept once fetched (JSON: MessageBody, its text for the agent). */
export const bodies = sqliteTable('bodies', {
  messageId: integer('message_id').primaryKey(),
  body: text('body').notNull(),
  /** The text the agent gets: the plain text, else the HTML's text. */
  plain: text('plain').notNull().default(''),
  fetchedAt: integer('fetched_at').notNull()
})

/** Messages being written. Their attachments are `draft_files` (in the database: Mail writes no file, so it runs confined). */
export const drafts = sqliteTable('drafts', {
  id: text('id').primaryKey(),
  /** JSON: Draft, without its id. */
  draft: text('draft').notNull(),
  /** The copy in the mailbox's Drafts, replaced at each save. */
  folder: text('folder'),
  uid: integer('uid'),
  updatedAt: integer('updated_at').notNull()
})

/** A draft's attachments. */
export const draftFiles = sqliteTable('draft_files', {
  id: text('id').primaryKey(),
  draft: text('draft').notNull(),
  name: text('name').notNull(),
  type: text('type').notNull(),
  size: integer('size').notNull(),
  data: blob('data').notNull()
})

/** People written to or from: the To field's suggestions. */
export const contacts = sqliteTable('contacts', {
  address: text('address').primaryKey(),
  name: text('name'),
  /** How often the user wrote to them (counts most), then were written by them. */
  sent: integer('sent').notNull().default(0),
  received: integer('received').notNull().default(0),
  lastAt: integer('last_at').notNull()
})

/** The Renshi sessions on a conversation. */
export const threadSessions = sqliteTable(
  'thread_sessions',
  {
    thread: text('thread').notNull(),
    sessionId: text('session_id').notNull(),
    linkedAt: integer('linked_at').notNull()
  },
  (t) => [primaryKey({ columns: [t.thread, t.sessionId] })]
)

/** The settings page's values (JSON by name). */
export const prefs = sqliteTable('prefs', {
  name: text('name').primaryKey(),
  value: text('value').notNull()
})
