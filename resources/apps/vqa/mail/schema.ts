import { blob, index, integer, primaryKey, sqliteTable, text } from 'drizzle-orm/sqlite-core'

/**
 * The local copy of the mailboxes: what the pages show first, before the server answers, and offline. The server is the
 * truth: a sync brings each folder back to it (`sync.ts`). Each row is one mailbox's (`account`, the installation's
 * account id): `1`, the column's default, is the first one, whose rows are all those from before several mailboxes.
 */

/** The server's folders, with where their sync stands. */
export const folders = sqliteTable(
  'folders',
  {
    account: text('account').notNull().default('1'),
    path: text('path').notNull(),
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
  },
  (t) => [primaryKey({ columns: [t.account, t.path] })]
)

/** One message in one folder (Gmail lists the same message in several: one row each, the same `messageId`). */
export const messages = sqliteTable(
  'messages',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    account: text('account').notNull().default('1'),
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
  (t) => [
    index('messages_account_folder_uid').on(t.account, t.folder, t.uid),
    index('messages_thread').on(t.thread),
    index('messages_account_message_id').on(t.account, t.messageId)
  ]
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
  /** The mailbox it is sent from, and whose Drafts keep its copy (the JSON's `account` too). */
  account: text('account').notNull().default('1'),
  /** JSON: Draft, without its id, `revision`, `by` and `previous`. */
  draft: text('draft').notNull(),
  /** The copy in the mailbox's Drafts, replaced at each save. */
  folder: text('folder'),
  uid: integer('uid'),
  updatedAt: integer('updated_at').notNull(),
  /** Its version: each change by the agent (`update_draft`, a revert) adds one; the agent's update names the one it read. */
  revision: integer('revision').notNull().default(1),
  /** Who wrote this version: `user` or `agent`. */
  by: text('by').notNull().default('user'),
  /** The HTML before the agent's last change (the review's diff, Revert). */
  previous: text('previous'),
  /** Sent: held until then (ms), locked, Undo taking it back (`compose.ts` `sendDraft`); null while it is written. */
  sendAt: integer('send_at'),
  /** Why its last send failed (it came back to Drafts), until it is saved or sent again. */
  sendError: text('send_error')
})

/** A draft's attachments, and the pictures in its text (`cid`). */
export const draftFiles = sqliteTable('draft_files', {
  id: text('id').primaryKey(),
  draft: text('draft').notNull(),
  name: text('name').notNull(),
  type: text('type').notNull(),
  size: integer('size').notNull(),
  data: blob('data').notNull(),
  /** A picture in the text: its Content-ID, bare (`<uuid>@renshi`), written `cid:…` in the HTML. Null: an attachment. */
  cid: text('cid'),
  /** When a picture was added (ms): one the saved text does not show yet still counts toward the size limit. */
  addedAt: integer('added_at')
})

/**
 * The pictures of a mailbox's signatures (`signature.ts`; Mail writes no file): each by its Content-ID, written
 * `cid:…` in the signature's HTML. Put in a message, a signature's pictures are copied into its `draft_files` with the
 * same `cid` (`signatureBlock`), so only a draft's own pictures are ever sent. `forgetMailbox` drops a mailbox's; one no
 * signature shows any more goes at the next save, once older than a few minutes (a deleted signature's Undo).
 */
export const signatureFiles = sqliteTable(
  'signature_files',
  {
    id: text('id').primaryKey(),
    account: text('account').notNull(),
    /** Its Content-ID, bare (`<uuid>@renshi`). */
    cid: text('cid').notNull(),
    name: text('name').notNull(),
    type: text('type').notNull(),
    size: integer('size').notNull(),
    data: blob('data').notNull(),
    /** Where it came from when fetched from the web on a paste (its address), else null. */
    source: text('source'),
    addedAt: integer('added_at').notNull(),
    /** When no signature of the mailbox showed it any more (null while one does, or none was saved since it was added). */
    unusedAt: integer('unused_at')
  },
  (t) => [index('signature_files_account_cid').on(t.account, t.cid)]
)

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
    /** The conversation's mailbox: removing it forgets its links. */
    account: text('account').notNull().default('1'),
    thread: text('thread').notNull(),
    sessionId: text('session_id').notNull(),
    linkedAt: integer('linked_at').notNull()
  },
  (t) => [primaryKey({ columns: [t.thread, t.sessionId] })]
)

/**
 * What the agent handed over in a chat (`mcp/mail.ts`): the conversations it found (`list`) or answered with drafts
 * (`review`), shown by its pages there and in Mail as `/set/<id>` until `expires_at`.
 */
export const agentSets = sqliteTable('agent_sets', {
  id: text('id').primaryKey(),
  kind: text('kind').notNull(),
  title: text('title').notNull(),
  /** JSON: ListQuery, when it came from a search. */
  query: text('query'),
  /** How many matched, all of them (the items are the first). */
  count: integer('count').notNull(),
  /** The chat it was made in. */
  chat: text('chat'),
  createdAt: integer('created_at').notNull(),
  expiresAt: integer('expires_at').notNull()
})

/** One conversation of an agent's set, in order, with what it looked like when found (shown once it is gone). */
export const agentSetItems = sqliteTable(
  'agent_set_items',
  {
    set: text('set_id').notNull(),
    position: integer('position').notNull(),
    account: text('account').notNull(),
    thread: text('thread').notNull(),
    subject: text('subject').notNull().default(''),
    people: text('people').notNull().default(''),
    snippet: text('snippet').notNull().default(''),
    at: integer('at').notNull().default(0),
    /** The agent's draft for it (`draft_replies`). */
    draft: text('draft'),
    /** open, sent, kept, skipped, archived. */
    state: text('state').notNull().default('open')
  },
  (t) => [primaryKey({ columns: [t.set, t.position] }), index('agent_set_items_thread').on(t.set, t.thread)]
)

/** An action the agent asked for: pending the user's Confirm (over 5 conversations), done with its Undo, undone. */
export const agentActions = sqliteTable('agent_actions', {
  id: text('id').primaryKey(),
  /** JSON: Action. */
  action: text('action').notNull(),
  /** JSON: { account, thread }[], every conversation it is on. */
  threads: text('threads').notNull(),
  /** JSON: the first 5 as the card lists them. */
  first: text('first_json').notNull(),
  count: integer('count').notNull(),
  /** pending, done, undone, cancelled, expired. */
  state: text('state').notNull(),
  said: text('said'),
  undo: text('undo'),
  chat: text('chat'),
  createdAt: integer('created_at').notNull()
})

/** The settings page's values (JSON by name). */
export const prefs = sqliteTable('prefs', {
  name: text('name').primaryKey(),
  value: text('value').notNull()
})
