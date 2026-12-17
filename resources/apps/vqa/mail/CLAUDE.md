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

- `app.tsx`: the paths. `shell.tsx` (`useMail`): the place, the list with actions shown before the server answers,
  selection, the width (folders from 1152 px, one column under 720), the server's news each minute. `calls.ts`: server.ts
  typed for the pages.
- `settings.tsx` (`/settings`, in Settings, Apps): name, signature and remote images saved as typed (`setPrefs`, after a
  400 ms pause and as the page goes), the servers from `account()`, Change key = `openAppSettings()` (Renshi's dialog).
- `types.ts` is the contract between both sides; `text.ts` is pure.

## Tests

`src/features/apps/main/server/mail-app.test.ts` runs server.ts in a confined host against a real Dovecot when
`RENSHI_DOVECOT` names its ports (skipped otherwise).
