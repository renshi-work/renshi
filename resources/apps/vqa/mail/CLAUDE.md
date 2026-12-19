# Mail

An included app that reads and writes mailboxes over IMAP and SMTP (`docs/architecture/mail-app-plan.md`, then
`mail-next-plan.md`). An installation holds several mailboxes, Renshi's accounts (manifest `accounts`), each with keys
`MAIL_ADDRESS`, `IMAP_SERVER`, `SMTP_SERVER` (plain, `host:port`, filled from the address by `describeKeys`) and
`MAIL_PASSWORD`, whose hosts are `imaps://{{IMAP_SERVER}}` and `smtps://{{SMTP_SERVER}}`: it reaches only its own
mailbox's servers, through `mailConnection({ account })` (`src/features/apps/main/server/CLAUDE.md`), never server.ts.
Writing: `compose/CLAUDE.md`. The agent's tools and its pages in a chat: `agent/CLAUDE.md`.

## Server

- Every row of the copy (`schema.ts`) is one mailbox's (`account`; `1`, the first, holds v1's rows; folders' key is
  `(account, path)`). A place without `account` (`/inbox`) covers every mailbox; v1's `/folder/<path>` the first that
  has it (`store.ts` `placeAccounts`, `placeFolders`). Trash and Spam are hidden by role.
- `imap.ts`: `mailAccounts()` (Renshi's `accounts()`, empty when none; a host without it: the first alone), one ImapFlow per mailbox on a stream Renshi
  signed in (`imap(account)`), a folder's lock per use (`withFolder(account, path, …)`).
- `mailboxes.ts`: each mailbox synced on its own (`syncPlace`), a problem each (naming its `account`), `accountsView`
  (state, default, colour, problem, first sync's `progress`), `forgetMailbox` (server.ts `onAccountRemoved`: its copy,
  drafts, links, set items, prefs, signatures' pictures).
- `sync.ts`: the folders, then a folder: its newest 200 first, then new UIDs, flags (CONDSTORE when offered), what left
  the server. A conversation (`threadOf(m, account)`): Gmail's thread id, else its parent's in that mailbox, else the
  root of its References; mailbox `1` keeps v1's ids, another's carry its id.
- `lists.ts`: the pages' reads, from the local copy only (offline too); each row names its mailbox. `body.ts`: a body
  when opened, kept: up to 4 MB fetched whole (PostalMime), larger part by part.
- `actions.ts`: archive, delete, move, label (a copy), spam, read, star on whole conversations of a place (`act`), or by
  thread id (`actOnThreads`: the agent's, the chat pages' through `actOnConversations`): read and star anywhere, the
  others on the copies in `from` (Inbox by default). Undo: UIDPLUS's new UIDs, else Message-IDs; a run cut short throws
  `Stopped` with an Undo for what was done.
- `query.ts`: a `ListQuery` on the servers by UID SEARCH, no limit (`matching`); `matchCount` by UID SEARCH alone;
  `bulk` (500 messages a call, a cursor, one Undo, `stopped`).
- `compose.ts`: drafts here at each change and in their mailbox's Drafts now and then (the agent's at once); a reply's
  mailbox is its message's, a new one's the place's, else `defaultAccount`. `revision`, `by`, `previous`, Send held for
  Undo: `compose/CLAUDE.md`. A refused mailbox cannot send (`cannotSend`). What goes (`sentHtml`): the text around the
  signature block read down to the editor's tags (`text.ts` `mailHtml`), then `emailHtml`; the block's inside beside
  it, cleaned again; the quote after; a text part from `emailText`. Files and pictures in `draft_files` (`confined`).
- Signatures (`docs/architecture/mail-signatures-plan.md`): `signature.ts` (pure: `signaturesOf`, the block,
  `splitSignatureBlock`, `cleanSignature`, v1's text migrated once by `prefs()`), `signature-store.ts` (the calls;
  pictures in `signature_files`, the same bytes once, gone 10 minutes after no signature shows them, copied to a
  draft's with its block). Never `setPrefs`. New drafts end with the default's block.
- `sign-in.ts`: `describeKeys` (Google: an app password and its three steps; Microsoft refused; saved servers equal to
  those found are not "typed", so Sign in again gets Google's help too), `checkKeys`.
- `mcp/mail.ts` and `agent-sets.ts`: the agent's tools, sets and actions (`agent/CLAUDE.md`).
- `server.ts`: the pages' calls, `background` (each minute every inbox, the unread as one list of notifications,
  `password:<account>` for a refused one), `onSession`, `onAccountRemoved`, `conversationText`.

## Pages

- `app.tsx`: the paths. `/inbox`… are every mailbox's (`/inbox` is All inboxes), `/m/<account>/…` one mailbox's; v1's
  `/folder/<path>` opens in the first mailbox that has it. With one mailbox the paths, sidebar and rows are v1's.
  `calls.ts`: server.ts typed for the pages; `agent/tools.ts` types `mcp.mail` from `mcp/mail.ts`.
- `shell.tsx` (`useMail`; none: `NoMailboxYet`): the mailboxes (`useMailboxes`: `accountsView`, read as `agent/tools.ts` `useReads` says, else
  Renshi's `useAccounts`; the one source of the pages, the chat's and the From menu's too), the place, the list with
  actions shown before the server answers (a label hides nothing), the selection, the width (folders from 1152 px, one
  column under 720), the server's news each minute, and what is on screen for the agent (`useScreenContext`: the
  selection, else the open conversation, else a search).
- Selecting: `selection.ts` (pure: by ids with an anchor, or `all` that match but `except`); a row's lead is a check box
  when hovered, then every row's; ⇧-click ranges, X, ⇧J/⇧K, Esc; another place, tab or search clears it.
  `selection-bar.tsx`: the bar over list and reader: Select all that match (`matchCount` asked then, or for a search),
  Show only selected, Clear, the actions (past the loaded rows `bulk`, its progress and one Undo in a toast), Ask agent
  (`askAgent` with the set item).
- Move to (V) and Add to folder (L, a label: only the mailbox's own folders) are one `MoveMenu` (`parts.tsx`), beside
  each other in the selection bar and the conversation's toolbar.
- `settings.tsx` (`/settings`, in Settings, Apps): the mailboxes (`format.ts` `mailboxState`), Add mailbox (Renshi's
  `openAccountDialog`, then its page), General. `settings-mailbox.tsx` (`/settings/m/<account>`): names saved as typed
  (`mailboxPatch`), Colour, the default, servers, Remove; `settings-signatures.tsx` its signatures, Write
  (`mode="signature"`) | HTML (`sourceOf`), saved as typed. A mailbox is named `mailboxLabel` (its name, else its
  address), with the address where there is room (`mailboxTitle`).
- `folders.tsx` (All inboxes, then each mailbox with its folders and its first sync's percent; Add mailbox; folders that
  fail say why with Try again; else a select in the list's toolbar), `list.tsx` (toolbar, search, notes over the rows,
  states, "More", `AgentSetBar`), `row.tsx` (a mailbox's coloured initial before the time in All inboxes),
  `conversation.tsx` (toolbar with Ask agent, head naming its mailbox, closed runs of five or more fold), `message.tsx`,
  `attachments.tsx`, `keys.tsx` (the "Mail" group, mounted first so it comes last), `parts.tsx` (tooltips with keys,
  session dots, `MoveMenu`, Delete for good, `MailboxMark`: the one coloured initial), `items.ts` (what a chat gets: a
  conversation, or a set: the first 50 rows, the ids, `list_conversations` for the rest).
- A stranger's HTML (`reading.tsx`): parsed inert by DOMParser, cleaned by `safe-html.ts` (pure: no script, frame,
  plugin, form, `on*`, `javascript:`; remote pictures, CSS `url()` and `@import` dropped until shown; no rule on
  `:host`), shown in a shadow root in a box with `contain: content` that clips; links go to `openUrl` or a new message,
  never the frame. HTML that sets its own colours or tables shows on white (`isDesigned`).
- `types.ts` is the contract between both sides; `text.ts`, `format.ts`, `selection.ts`, `items.ts`, `safe-html.ts`,
  `compose/people.ts`, `compose/from.ts` and `agent/data.ts` are pure.

## Tests

`server.test.ts` runs the server's modules on two fake mailboxes (`fixtures/`: an IMAP in memory, `@renshi/server` with
the migrated database): several mailboxes, a query in steps, the agent's tools, email-safe HTML and its text,
signatures (cleaned, migrated, saved, sent), a v1 database migrated. `src/features/apps/main/server/mail-app.test.ts`
runs server.ts in a confined host against a real Dovecot when `RENSHI_DOVECOT` names its ports (skipped otherwise);
`mail-pages.test.ts`, `mail-compose.test.ts` and `mail-agent-pages.test.ts` the pages' pure parts.
