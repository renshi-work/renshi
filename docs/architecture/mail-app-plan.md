# Mail: an included app for any mailbox

Status: agreed on 2026-12-16, designed (82 screens, "Renshi Mail" on claude.ai), the review's comments applied on 2026-12-17. Ticket: DUC-1467.

## What it is

An included app, **Mail** (`resources/apps/vqa/mail`), that reads and writes a mailbox over IMAP and SMTP with the
user's address and a password. One installation is one mailbox; a second mailbox is "Add another".

| Mailbox | First version |
|---|---|
| Own domain, web host, any IMAP server | address and password |
| Gmail, Google Workspace | address and an app password (2-step verification; a Workspace admin may block them) |
| Outlook.com, Microsoft 365 | no: reading needs Microsoft's own sign-in. Said at sign-in, later work |

## Signing in

- The install dialog asks for **Email** and **Password**. From the address's domain the app fills the servers in: a
  known provider, else its DNS (`_imaps._tcp`, `_submissions._tcp`, the MX of a Workspace domain), else `imap.` and
  `smtp.` of the domain. When nothing answers the servers are asked: Incoming (IMAP) and Outgoing (SMTP), host and port.
- A Google mailbox asks for an "App password", with Get one leading to Google's page.
- A Microsoft mailbox is refused before a password is typed.
- The check signs in to both servers. It says which one refused and whether it was the password or the server.

## A signed-in connection: the new power of `@renshi/server`

Today a key only leaves in a web request, filled in by main. Mail is not a web request.

`mailConnection({ protocol: 'imap' | 'smtp' })` gives server.ts a stream that is **already signed in**. Main opens the
connection, starts encryption, signs in with the holder's keys and only then hands the stream over, beginning with a
greeting (`* PREAUTH`, `220`). The password is never on a stream the app sees.

- The same rules as a request: a secret goes only to the hosts frozen when the user entered it (`hosts` learns
  `imaps://{{IMAP_SERVER}}` and `smtps://{{SMTP_SERVER}}`), never to Renshi's ports, and a preview reaches nothing on
  this computer's network.
- Always encrypted (TLS, or STARTTLS before anything is sent), with the certificate checked. Only this computer may go
  without, for a local bridge.
- The libraries (`imapflow` MIT, `nodemailer` MIT-0, `postal-mime` MIT-0) ship in the server host as Drizzle does, so the
  app needs no npm and stays `confined`.
- Microsoft's and Google's own sign-in can be added there later without changing the app.

Tried on 2026-12-16 against Dovecot 2.4 (TLS) and an SMTP server: sign-in by main with a password holding a space, a
quote and a backslash, then ImapFlow and Nodemailer on the given stream: list, append, flag, folders, send with an attachment.

## What the app does

- **Read**: inbox, the server's folders, unread and starred, conversations, HTML mail shown without scripts and with
  remote images off until asked, attachments (open, save, give to a session), search on the server.
- **Write**: reply, reply all, forward, new message, attachments, drafts saved on the server, kept in Sent.
- **Handle**: archive, star, read / unread, move to a folder, spam, delete; several at once; each with Undo. Deleting for
  good asks.
- **Sessions**: an email is an app item: Start a session, drag into a chat, sessions linked to it. An agent sees only the
  emails it is given. What is in an email is written by strangers: it goes to the agent fenced, as items do.
- **Notifications**: new mail in the inbox, checked each minute.
- **Settings**: the name shown to others, the signature, remote images, the servers.

What is on screen comes from a local copy (the installation's database) first, then from the server: the list opens at
once and stays readable offline. Archive and the rest show at once and go back if the server refuses.

## Decided in the design

- The open conversation's actions (Archive, Delete, Move to, Mark as unread, Star, Attach to chat, ⋯) are in the row over it; a
  message's own are in its ⋯. Reply, the only filled button, is under the last message and opens in that place. Reply
  all shows only with someone else to answer.
- A reply (and reply all, forward) opens under the message, as in Gmail. Its arrow at the top right pops it out into the
  docked window. Opening another email while it has text moves it to a bar at the bottom middle; an empty one just
  closes. Esc or × keeps it as a draft, back under the message when the conversation is opened.
- New message (and its drafts) is a window docked at the bottom middle: the list and the conversation stay usable
  behind it. Minimised, it is a bar there, several side by side. In a session's pane it takes the pane's width.
- Archive, delete, move and discard act at once with Undo. Only "Delete for good", in Trash, asks.
- A notification, a chip in a chat and a linked session are about the conversation, not one message.
- No "Found:" line at sign-in: "Goes only to imap…, smtp…" already says it.
- When only sending is refused, the dialog shows the Outgoing server with the refusal: a refused key that was hidden must
  then show (to add to the dialog if it does not).
- No Start button: **Attach to chat** is in the toolbar. With chats in progress its press lists them under "New
  session"; with none it is a plain button that starts a session with the email. Several selected: the same button.
- The usual mail apps' keys (J/K, E, #, V, S, ⇧U, R, A, F, C, /, G then I…, Z), each in its button's tooltip, all on
  one sheet opened by `?`.
- ⌘K opens on what Mail shows: "This conversation" (or "3 conversations", or "This message" while writing), then
  "Mail", then Renshi's own. Every row shows its key, so the palette is where keys are learnt. Typed, Mail's commands
  rank with Renshi's and the sessions, each saying where it acts.
- Gmail and Google Workspace: three numbered steps under the App password field, and the line about 2-Step
  Verification. Google's own refusal of an account password is said under the field.
- Renshi's Install dialog drops Source, Publisher and License (they are on the app's page); "Not reviewed by Renshi"
  stays for an app from somebody else's repository.

## Framework changes this needs

- `AttachToChatButton` in `@renshi/app`: core's `AddToChatButton` for an app item (today apps only get the menu item).
- **Commands**: an app's page declares what it can do now (label, icon, key, group: "This conversation", "Mail"), as
  what is on screen changes. From that one declaration Renshi binds the keys while the page has the focus (never
  while typing, never over Renshi's own), opens ⌘K on those groups with the context line naming the app and the
  item, ranks them while typing, draws the `?` sheet, and lists them under the app in Settings, Shortcuts.
- `describeKeys` gains numbered `steps` beside its `line`.
- `InstallAppDialog` without `AppFactRows`.

Later, not in this build: ⌘-click on an app's item opens it apart (a tab or another way, to decide).

## Not in the first version

Microsoft's sign-in, "Sign in with Google", filters and rules, snooze, scheduled send, undo after sending, several
mailboxes in one list, contacts beyond people written to or from, a connector for agents to search the mailbox.

## Steps

1. Design, every state.
2. The signed-in connection: main, server host, `hosts`, the SDK's types, tests against a scripted server.
3. The app: mailbox (sync, threads, actions, sending), screens, sign-in, items, notifications.
4. Test on Dovecot and on real mailboxes (a regular one, Gmail), the 12 scripted actions of the skill's bench, review.
