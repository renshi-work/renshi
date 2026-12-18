# Mail: writing

What Mail writes (`../CLAUDE.md` for the rest; the server side is `compose.ts`).

- `compose.tsx`: `useCompose`; `ComposeProvider` holds the drafts open, saves each a second after a change and in
  Drafts after 30 s of changes and on close, sends, discards with Undo. `ComposeOutside` stands in for it in a page
  without it (a chat page: a mailto link then says to open Mail).
- `writer.tsx`: one form, under the message or in a window; `dock.tsx`: the window, the bars, ⌘K's "This message";
  `recipients.tsx`, `attachments.tsx`. Open windows are kept in `useStored('compose.windows')`; a reply kept as a draft
  shows under its message again when its conversation opens. A draft's added files are the database's: `saveDraft`
  keeps them.
- The text is `MailEditor` (`writer.tsx`): Renshi's editor in `mode="mail"`, `RichTextToolbar` in the foot beside Send,
  and `ask` calling `write()` (Ask agent ✦ on a selection, ⌘J at the caret) with `ask.ts`'s context: the subject, the
  answered message's own words (≤20,000 characters, no quoted history, no signature), the reply so far without its
  signature block (`people.ts` `withoutSignatureBlock`, also for "Nothing is attached"). The reply review in a chat uses
  the same `MailEditor`, without `signatures`.
- The signature (Mail's writer only): one block at the text's end, the editor's `signatures` (`useDraftSignatures`:
  the From mailbox's choices, `signatureBlock`, Edit signatures… opening `/settings/m/<account>`) and the formatting
  row's Signature button.
- From, with several mailboxes (`from.ts`, pure): a refused one listed, not choosable, "Password refused"; the
  block becomes the new mailbox's default (`changeFrom`: `saveNow`, then `setSignature`; none when it has none; a
  failed save keeps the old From and block, "Could not change the mailbox."). Its
  marks are `parts.tsx`'s `MailboxMark`, its list `shell.tsx`'s `useMailboxes`, each named by its name in Mail, else its
  address (the address beside a name).

## Pictures

- The editor's `pictures` (`MailEditor`, so the reply review's too; the formatting row's picture button): `addPicture`
  keeps one in `draft_files` with a `cid` (`<uuid>@renshi`, written `cid:…` in the text, RFC 2392), PNG, JPEG, GIF or
  WebP up to 10 MB, refused while held (`HELD`). `imageSrc` reads only the draft's own (`pictureOf`, `page_picture` in a
  chat) as `data:`; a remote picture never loads. They are no attachment: `saveDraft` lists files without `cid`. A drop holding
  any other file (a HEIC or SVG picture too) is the writer's: all of it attached. In the review (a chat) the paste or pick is the
  user's press for `addPicture` (`src/features/apps/frame/CLAUDE.md`); a drop there is refused in words.
- Size: attachments and pictures go up to 25 MB in all (`draftBytes`): a picture counts while the saved text shows it,
  or for 5 minutes after it was added (the text is saved after it). One taken out of the text stays (the editor's Undo
  brings it back), is not sent, and goes with the draft when it is sent or discarded: nothing is pruned on save.
- Sent: `mailHtml` keeps an `<img>` only when its `cid:` is one of the draft's (its `alt`, a `width`/`height` of 16 to
  4000);
  `emailHtml` gives it `max-width:100%`; `mailOptions` adds those the text shows with nodemailer's `cid` (inline), so
  HTML and pictures go as `multipart/related`; `emailText` writes `[image: alt]`. The Drafts copy carries them alike,
  and `draftFromMessage` makes them pictures again with their Content-IDs, the text as written; its
  `data:` pictures become the draft's own (`ownDataPictures`, within the limits; one past them leaves its alt), as the
  editor shows only `cid:`.

## Revisions

A draft's `revision`, `by` and `previous` are the server's. Every change adds a revision, the user's too: `saveDraft`
when the draft differs (keeping `by` and `previous` as the page gives them), `writeDraft` (the agent's `update_draft`,
keeping the text before as `previous` for the review's change and Revert; `revertDraft`). `update_draft` and Send name
the revision they saw, and an older one is refused: the agent reads again, the review shows the draft again (its
`send_reviewed` takes the larger of the loaded revision and the user's own last save). A change the user makes, here or
in the review, sends `by: 'user'` without `previous`: the version is the user's, no longer shown as the agent's.

## Sending

`sendDraft` holds a draft `undoSeconds()` (Settings' Undo send: 5, 10, 20 or 30 s, `setPrefs`), whoever pressed Send:
`drafts.send_at` locks it (`HELD`: saves, `update_draft`, another send refused) until `undoSend`, or until it went. The
server process's timer sends it (`sendDue`, also at each start and each minute: one held when the app quit goes then).

Once the server took it, the draft and its files leave the database at once, before its copy in Sent and Drafts' are
tidied (`tidySent`): a process stopped meanwhile never sends it twice. `background` starts `sendDue` without waiting.
A failure brings it back unlocked with `send_error`, kept in Drafts, notified (`unsent:<id>`); a Send then is a hold of
its own. The pages: the toast "Sending in 8 s" with Undo, then Sent, or the writer again saying Not sent
(`compose.tsx`); `SendingLine` (`held.tsx`) in the conversation and a batch's top row, `SendingBar` in the review's
buttons' row; "Sending…" for its copy in Drafts
(`sending` of `lists.ts`' rows and messages).

Send first waits, showing Sending…, for the pictures being added (the editor's `settled()`, `setSettled`; the review's
Send too): held, the draft takes none.
