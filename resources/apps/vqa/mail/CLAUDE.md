# Mail

An included app that reads and writes mailboxes over IMAP and SMTP (`docs/architecture/mail-app-plan.md`, then
`mail-next-plan.md`). An installation holds several mailboxes, Renshi's accounts (manifest `accounts`), each with keys
`MAIL_ADDRESS`, `IMAP_SERVER`, `SMTP_SERVER` (plain, `host:port`, filled from the address by `describeKeys`) and
`MAIL_PASSWORD`, whose hosts are `imaps://{{IMAP_SERVER}}` and `smtps://{{SMTP_SERVER}}`: it reaches only its own
mailbox's servers, through `mailConnection({ account })` (`src/features/apps/main/server/CLAUDE.md`), never server.ts.

## Server

- Every row of the copy (`schema.ts`) is one mailbox's (`account`; `1`, the default, the first one, holding all of v1's
  rows: folders' key is `(account, path)`). A place without `account` (`/inbox`) covers every mailbox; v1's
  `/folder/<path>` the first that has it (`store.ts` `placeAccounts`, `placeFolders`). Trash and Spam are hidden by
  role in each row's own mailbox (`outsideHidden`).
- `imap.ts`: `mailAccounts()` (Renshi's `accounts()`, else the first alone), one ImapFlow per mailbox on a stream Renshi
  signed in (`imap(account)`), a folder's lock per use (`withFolder(account, path, …)`). The From is the account's
  address; the stream's `server` the label Settings shows.
- `mailboxes.ts`: each mailbox synced on its own (`syncPlace`, `Promise.allSettled`), a problem each (naming its `account`),
  `accountsView` (state, default, a colour kept per mailbox, problem), `forgetMailbox` (server.ts `onAccountRemoved`:
  its copy, drafts, links, set items, prefs).
- `sync.ts`: the folders, then a folder: its newest 200 first, then new UIDs, flags (CONDSTORE's CHANGEDSINCE when
  offered), and what left the server. Snippets from the first 3,000 bytes of the text part. A conversation
  (`threadOf(m, account)`): Gmail's thread id, else its parent's in that mailbox, else the root of its References;
  mailbox `1` keeps v1's ids (links, views, notifications, sessions resolve), another's carry its id, so the same
  message in two mailboxes is two conversations.
- `lists.ts`: the pages' reads, from the local copy only, so they answer offline; each row names its mailbox.
- `body.ts`: a body when opened, kept (`bodies`): up to 4 MB fetched whole and read by PostalMime, larger part by part.
- `actions.ts`: archive, delete, move, label (a copy), spam, read, star on whole conversations of a place (`act`) or
  wherever they live (`actOnThreads`, the agent's), each mailbox on its own, with Undo (UIDPLUS's new UIDs, else found
  by Message-ID); a token may gather a run's steps. `query.ts`: a `ListQuery` on the servers by UID SEARCH, no limit
  (`matching`, the matches copied here), `matchCount`, `bulk` (500 messages a call, a cursor, one Undo).
- `compose.ts`: drafts kept here at each change and in their mailbox's Drafts now and then (the agent's at once); a
  reply's mailbox is its message's, a new one's the place's, else the default (`defaultAccount`). `revision`, `by`,
  `previous` are the server's: a change of text or subject is a new revision; the agent's keeps the text before
  (`writeDraft`, `revertDraft`). A refused mailbox cannot send (`cannotSend`). What goes has inline margins on `p`,
  `blockquote` and lists (`emailHtml`). Attachments in the database (`draft_files`): Mail runs `confined`.
- `sign-in.ts`: `describeKeys` (Google: an app password and its three steps; Microsoft refused), `checkKeys` (both
  servers, which refused and why).
- The agent: `mcp/mail.ts` (`renshi.mcp.mail`): `list_mailboxes`, `search_mail` (page `/agent/list`),
  `list_conversations` (a set's, thread ids' or a query's rest), `read_conversation` (both `untrusted`), `draft_replies`
  (page `/agent/review`, recipients from the thread), `update_draft`, `archive`/`move`/`label`/`mark_read`/`star`
  (page `/agent/action`; over 5 conversations and not asked: pending until Confirm), `send_draft` (`asks: 'always'`),
  `review_status`; the pages' own (`visibility: ['app']`): `confirm_action`, `undo_action`, `review_step`,
  `send_reviewed`. `agent-sets.ts` keeps their sets (`/set/<id>`, 30 days) and actions. Skill: `skills/reply-batch`.
- `server.ts`: the calls (every one of `MailNextCalls`), `background` (each minute every inbox, their unread
  conversations as one list of notifications, `password:<account>` for a refused one), `onSession`,
  `conversationText` (what an item gives the agent).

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

`server.test.ts` runs the server's modules on two fake mailboxes (`fixtures/`: an IMAP in memory, `@renshi/server` with
the migrated database): several mailboxes, a query in steps, the agent's tools, a v1 database migrated.
`src/features/apps/main/server/mail-app.test.ts` runs server.ts in a confined host against a real Dovecot when
`RENSHI_DOVECOT` names its ports (skipped otherwise), with one mailbox and with two; `mail-pages.test.ts` and
`mail-compose.test.ts` the pages' pure parts (the sanitiser on a tree of its own, times, people, places, the selection,
the set item, the writing help's context, From); `mail-agent-pages.test.ts` the chat pages' logic (`agent/data.ts`,
`agent/diff.ts`).
