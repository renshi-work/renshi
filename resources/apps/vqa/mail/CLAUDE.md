# Mail

An included app that reads and writes any mailbox over IMAP and SMTP (`docs/architecture/mail-app-plan.md`). One
installation is one mailbox. Keys: `MAIL_ADDRESS`, `IMAP_SERVER`, `SMTP_SERVER` (plain, `host:port`, filled from the
address by `describeKeys`) and `MAIL_PASSWORD`, whose hosts are `imaps://{{IMAP_SERVER}}` and `smtps://{{SMTP_SERVER}}`:
it reaches only those servers, through `mailConnection` (`src/features/apps/main/server/CLAUDE.md`), never server.ts.

## Server

- `imap.ts`: one ImapFlow on a stream Renshi signed in (`openImap`), a folder's lock per use (`withFolder`). The stream's
  `user` is the mailbox's address (the From), its `server` the label Settings shows (`incomingServer`; SMTP is signed in
  to once for its own, `outgoingServer`, kept while the app runs).
- `sync.ts`: the folders (`syncFolders`, roles from special use; Gmail's All Mail is Archive where there is none), then a
  folder: its newest 200 first, then new UIDs, flags (CONDSTORE's CHANGEDSINCE when offered), and what left the server.
  Snippets come from the first 3,000 bytes of the text part. A message's conversation (`threadOf`): Gmail's thread id,
  else its parent's, else the root of its References.
- `lists.ts`: the pages' reads, from the local copy only (`schema.ts`), so they answer offline; a conversation lists
  its messages in every folder but Trash and Spam (the same Message-ID once).
- `body.ts`: a body when opened, kept (`bodies`): up to 4 MB fetched whole and read by PostalMime (inline images as
  `data:`), larger part by part. `actions.ts`: archive, delete, move, spam, read, star on whole conversations, with
  Undo (UIDPLUS's new UIDs, else found again by Message-ID). `compose.ts`: drafts kept here at each change and in the
  mailbox's Drafts now and then, sending with Nodemailer, a copy in Sent unless Gmail keeps it. Draft attachments live
  in the database (`draft_files`): Mail opens no file, so it runs `confined`.
- `sign-in.ts`: `describeKeys` (Google: an app password and its three steps; Microsoft refused; no server found: the two
  asked), `checkKeys` (both servers, saying which refused and why).
- `server.ts`: the calls, `background` (the Inbox each minute: its unread conversations as notifications),
  `onSession` (a conversation's sessions), `conversationText` (what an item gives the agent).

## Pages

- `app.tsx`: the paths. `/inbox`… are every mailbox's (`/inbox` is All inboxes), `/m/<account>/…` one mailbox's;
  v1's `/folder/<path>` opens in the first mailbox that has it. With one mailbox the paths, the sidebar and the rows are
  v1's. `shell.tsx` (`useMail`): the mailboxes (`useMailboxes`: `accountsView`, else Renshi's `useAccounts`), the
  place, the list with actions shown before the server answers, the selection, the width (folders from 1152 px, one
  column under 720), the server's news each minute, and what is on screen for the agent (`useScreenContext`: the
  selection, else the open conversation, else a search). `calls.ts`: server.ts typed for the pages.
- Selecting: `selection.ts` (pure: by ids with an anchor, or `all` that match but `except`); a row's lead is a check box
  when hovered, then every row's; ⇧-click ranges, X, ⇧J/⇧K, Esc. `selection-bar.tsx`: the bar floating over list and
  reader (two lines when narrow): Select all N that match (`matchCount`), Show only selected (unticked rows stay,
  dimmed), Clear, the actions (past the loaded rows `bulk`, its progress and one Undo in a toast), Ask agent
  (`askAgent` with the set item); the pane beside the list. A ticked row drags the whole selection.
- `settings.tsx` (`/settings`, in Settings, Apps): the mailboxes (state, Default, ⋯ and Add mailbox open Renshi's
  `openAccountDialog`), a mailbox's name and signature (the first one's are v1's fields, `mailboxPatch`) and remote
  images saved as typed (`setPrefs`, after a 400 ms pause and as the page goes), the servers, the writing help's agent.
- `folders.tsx` (the column: All inboxes, then each mailbox with its folders; else a select in the list's toolbar),
  `list.tsx` (toolbar, search, notes over the rows, states, "More"; `AgentSetBar` for M4's `/set/:set`), `row.tsx` (a
  mailbox's coloured initial before the time in All inboxes), `conversation.tsx` (toolbar with Ask agent, head naming
  its mailbox, the messages: closed runs of five or more fold, the newest and the unread open), `message.tsx`,
  `attachments.tsx` (bytes from `attachment`, kept while open), `keys.tsx` (the "Mail" group, mounted first so it
  comes last), `parts.tsx` (tooltips with keys, session dots, Move to, Delete for good, `MailboxMark`), `items.ts`
  (what a chat gets: a conversation, or a set: the first 50 rows, the ids, `list_conversations` for the rest).
- A stranger's HTML (`reading.tsx`): parsed inert by DOMParser, cleaned by `safe-html.ts` (pure: no script, frame,
  plugin, form, `on*`, `javascript:`; remote pictures, CSS `url()` and `@import` dropped until shown; no rule on
  `:host`), shown in a shadow root in a box with `contain: content` that clips; links go to `openUrl` or a new
  message, never the frame. HTML that sets its own colours or tables shows on white (`isDesigned`).
- Writing, `compose/`: `compose.tsx` (`useCompose`; `ComposeProvider` holds the drafts open, saves each a second after a
  change and in Drafts after 30 s of changes and on close, sends, discards with Undo), `writer.tsx` (one form, under the
  message or in a window), `dock.tsx` (the window, the bars, ⌘K's "This message"), `recipients.tsx`, `attachments.tsx`.
  Open windows are kept in `useStored('compose.windows')`; a reply kept as a draft shows under its message again when
  its conversation opens. A draft's added files are the database's: `saveDraft` keeps them.
- The text is `MailEditor` (`writer.tsx`): Renshi's editor in `mode="mail"`, `RichTextToolbar` in the foot beside Send,
  and `ask` calling `write()` (Ask agent ✦ on a selection, ⌘J at the caret) with `compose/ask.ts`'s context: the
  subject, the answered message's own words (≤20,000 characters, no quoted history, no signature), the reply so far
  without the user's signature. A new message has From with several mailboxes (`compose/from.ts`: a refused one listed,
  not choosable, "Password refused"; the signature follows it). `ComposeOutside` stands in for `ComposeProvider` in a
  page without it (a mailto link then says to open Mail).
- The agent's pages in a chat (`agent/`, `agent/routes.tsx`; SDK 1.6 `ToolDef.page`): compact, no `MailShell`, laid out
  by `@container`. `/agent/list` (Conversations), `/agent/review` (Reply review: the email folded with `reading.tsx`,
  the draft in `MailEditor`, Send / Save draft / Skip / Archive, Change… sent to the chat, the agent's new version as a
  word diff to Keep or Revert, then Done), `/agent/action` (Confirm, then Undo). Each draws from `useToolCall()`'s saved
  data and the live set, action and drafts (`agentSet`, `agentAction`, `draftOf`), never running the tool again. Their
  buttons are the page-only tools (`agent/tools.ts`); each tells the agent where it stands with `chat.setContext`
  (`agent/data.ts`). Open in Mail leaves the frame for `/set/<id>` (404 once expired).
- `types.ts` is the contract between both sides; `text.ts`, `format.ts`, `selection.ts`, `items.ts`, `safe-html.ts` and
  `compose/people.ts` are pure.

## Tests

`src/features/apps/main/server/mail-app.test.ts` runs server.ts in a confined host against a real Dovecot when
`RENSHI_DOVECOT` names its ports (skipped otherwise); `mail-pages.test.ts` and `mail-compose.test.ts` the pages' pure
parts (the sanitiser on a tree of its own, times, people, places, the selection, the set item, the writing help's
context, From); `mail-agent-pages.test.ts` the chat pages' logic (`agent/data.ts`, `agent/diff.ts`).
