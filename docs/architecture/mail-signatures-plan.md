# Mail: mailbox settings and HTML signatures — the build plan

Status: contracts landed on `feature/mail-signatures` (from `rc`), builders A, B and C working in parallel from there.
Design: the "Mail settings" canvas, https://claude.ai/artifact/PrpkHME11johdw79kvyitT (sources:
`~/renshi/design-sources/mail-settings/gen.py`; board ids `1a`–`6` below). This file is what the builders follow.

## Decisions

1. **Two levels in Mail's settings** (`/settings`, shown in Settings → Apps → Mail → Settings). Level one: the
   mailboxes (a row opens its page, a chevron, no ⋯) and "General" (Remote images, Undo send). Each mailbox has its
   page at **`/settings/m/<account>`**: header (mark, name, Default badge, address, state) with "‹ Mailboxes"; Mailbox
   name, Colour (the 8 existing), Your name; Signatures; New messages (Make this the default); Servers and password;
   Remove from Mail. The row's ⋯ and the "Mailbox" select go. Add mailbox opens the new mailbox's page, the name field
   focused, Your name copied from the first mailbox. Remove is offered with one mailbox too; no mailbox = an empty state
   with one Add button. Mail's "Writing help" paragraph goes (Renshi's card stays on top).
2. **Several signatures a mailbox, one the default** (always one while there are any; the first added is; deleting
   the default makes the first left the default). Names above the editor, Add signature; a click edits one; ⋯ =
   Rename, Make default (greyed on the default), Delete (at once, Undo in a toast). Add and Rename: an inline name
   field, Enter keeps it. One signature: no Default mark.
3. **The editor: Write | HTML, no Preview.** Write is always an editable rich editor (`RichTextEditor
   mode="signature"`), a pasted table signature too, caret in a cell. Text size and colour are visible controls in the
   formatting row, in Settings and in the message writer alike (the row's ⋯ goes; Paste as plain text stays on ⇧⌘V).
   Only HTML the editor cannot hold without changing its layout (`onFit(false)`) shows the one line "The editor cannot
   show this signature without changing its layout." with Edit as HTML; only then does the HTML tab show the result
   under the source. A picture being fetched shows "Adding…" in its place.
4. **Pasting an existing signature** keeps tables, inline styles and links. Its web pictures are fetched once by
   Renshi on that paste (the paste is the user's press; Mail runs `confined` and fetches nothing itself), kept with the
   signature (`signature_files`). One not fetched: the signature works without it (it is never sent), an empty frame
   in its place, "The logo was not added" with Choose the file and Try again. Scripts, forms, frames, style sheets and
   `on*` handlers are removed at save, and the page lists what went (3i).
5. **In a message the signature is one block** at the end of the text, above the quote of a reply or forward; never
   edited in place, removable. Selected, it shows its name as a small button; its menu: the mailbox's signatures, No
   signature, Edit signatures…; the same menu is a Signature button at the end of the formatting row (brings one back
   after No signature). Changing From puts that mailbox's default (none if it has none).
6. **What is sent:** the text through `mailHtml` + `emailHtml` as today; the block's saved, cleaned HTML **beside it,
   never through `mailHtml`** (which strips tables and styles), cleaned once more for sending; its pictures copied into
   the draft's `draft_files` with their `cid`s, so the rule stays: only a draft's own `cid:` pictures go, as
   `multipart/related`. The text part from `emailText`.
7. **No Renshi setting is added.** Signatures, colours and names are Mail's own prefs (its database), the user's: no
   agent tool changes them (`agent/CLAUDE.md`), `page_prefs` reads them. So `access.ts` is untouched.
8. Defaults taken (owner may overrule, see "To decide"): text sizes Small / Normal / Large as the canvas (Huge
   dropped from the row, still shown where written); a migrated v1 signature is named "Signature".

## Data (task B)

- `Prefs` keeps the first mailbox's fields at its top (as `name`, `mailboxName`), the others' in `accounts[id]`:
  `signatures?: Signature[]` (`{ id, name, html, savedAt? }`) and `defaultSignature?: string`. Read them only through
  `signature.ts` `signaturesOf(prefs, account)` (resolves a missing default to the first).
- **Migration of v1's text**, once, on read: `prefs()` runs `migrateSignatures` (pure) and writes back when it changed:
  each mailbox's `signature` text becomes `[{ id: 'v1', name: 'Signature', html: textSignatureHtml(text) }]`
  (escaped, lines joined by `<br>` in one `<p>`), default `v1`; empty text: none; `signature` dropped. `setPrefs`
  ignores `signature`, `signatures` and `defaultSignature` (only the signature calls write them, so the cleaner always
  runs). `forgetMailbox` resets the first mailbox's `signatures`/`defaultSignature` too.
- **Pictures**: table `signature_files` (`schema.ts`, migration `drizzle/20261218170716_signatures`, landed): `id,
  account, cid, name, type, size, data, source (the web address fetched from), added_at`, index `(account, cid)`.
  `cid` = `<uuid>@renshi`, written `cid:…`. `forgetMailbox` deletes the mailbox's rows. The same bytes are kept once a
  mailbox (a `data:` picture saved again reuses its row). At each `saveSignature` and `deleteSignature`, a row no
  signature shows gets `unused_at` (migration `20261218183629_signature_unused`), one shown again loses it, and one
  unused for 10 minutes goes (a deleted signature's Undo keeps them). Limits as a
  message's: PNG, JPEG, GIF, WebP, 10 MB a picture; a signature's pictures 10 MB together.
- Colour: `setMailboxColor(account, color)` writes the `colors` pref (`mailboxes.ts`), duplicates allowed.

## The cleaner (`signature.ts` `cleanSignature`, task B)

Pure, read tag by tag like `mailHtml` (never a pattern replaced in place), its own allow-list, idempotent, returning
`{ html, removed }`. Run at every save (`for: 'save'`) and again on the block when sending (`for: 'send'`).

- Tags kept: `table thead tbody tfoot tr td th colgroup col p div span br hr a img b strong i em u s sup sub small ul
  ol li blockquote h1–h6`; `font` becomes a `span` (its `color`, `size`, `face` as style); `center` a `div` centred.
  Others dropped, their text kept.
- Dropped with their content, each said once in `removed`: `script` ("a script (host/path)"), `style` ("a style sheet;
  the styles written on the elements are kept"), `link`/`meta`/`base`/`head`/`title`, `iframe frame frameset object
  embed applet` ("a frame"), `form` and its fields ("a form with a “Subscribe” field"), `noscript template svg math`.
  `on*` attributes ("event handlers"), `javascript:` and other links ("a link to javascript:…").
- Attributes: `style` (filtered), `width height align valign bgcolor border cellpadding cellspacing colspan rowspan dir
  title`; `a href` http, https, mailto, tel; `img src alt width height style`. `class`, `id` and `data-*` go silently.
- CSS properties kept, each by its whole name (no prefix match, so `border-image*` and every property that takes a
  picture go): colours (`color`, `background-color`, `background` as a colour only), `font`, `font-family`, `-size`,
  `-style`, `-weight`, `-variant`, `line-height`, `letter-spacing`, `text-align`, `text-decoration` (and its `-line`,
  `-color`, `-style`, `-thickness`), `text-transform`, `vertical-align`, `white-space`, `margin` and `padding` (and
  their four sides), `border`, its `-width`, `-style`, `-color`, its four sides (and theirs), `border-radius` (and its
  corners), `border-collapse`, `border-spacing`, `width`, `height`, `min-/max-width`, `max-height`, `display` (block,
  inline, inline-block, table values, flex, grid, none), `grid-template-columns`, `column-gap`, `gap`,
  `list-style-type`. A value goes when it calls any function but `rgb[a]`, `hsl[a]`, `calc`, `repeat`, `minmax` (so
  `url(`, `image-set(`, `-webkit-image-set(`, `cross-fade(`, `image(`, `element(`, `paint(`, `var(`…), holds a quoted
  string (but a font's names, in `font-family` or after `font`'s bare words), a `\`, a comment, `@`, `<`, `>`, `{`, `}` or `javascript:`. The editor's
  `cleanStyle` (`html-tree.ts`) keeps the same list.
- Pictures: `save`: `cid:` of the mailbox's kept, `http(s):` kept (a web picture not fetched yet: never sent), `data:`
  made the mailbox's (`own`) else its alt; `send`: only `cid:` of the draft's.
- Output ≤ 100 KB, else `saveSignature` refuses in words.

## Sending (task B)

`compose.ts`: `splitSignatureBlock(draft.html)` (balanced on `div`, the last block) → `before`, `after`, `block`.
`html = emailHtml(mailHtml(before)) + <div class="signature">cleanSignature(block.inner, send)</div> +
emailHtml(mailHtml(after))`, then the quote. `shown` = the cids of both, the pictures attached as today. Drafts' copy
keeps `draft.html` (the block included) and its pictures; `draftFromMessage` reads it back unchanged. `emailText`
learns tables (a row a line, cells apart by two spaces) and keeps `[image: alt]`.

Drafts: `newDraft` (user's and agent's) ends with the default's block, `signatureBlockHtml(id, name, inner)` with its
pictures copied (`signatureBlock`); none when the mailbox has none. `update_draft` keeps the draft's block after the
agent's new text (`mailHtml` would drop it); `review_status` and `ask.ts` read the text without it. Old drafts with v1's
`<p class="signature">` stay as written; `update_draft` keeps that trailing paragraph after the agent's text
(`v1SignatureOf`), and `review_status` reads the text without it.

## SDK 1.6 additions (types landed in `packages/app-sdk/src/types.ts`, `host-modules.d.ts`; no new runtime name)

- `RichTextEditorProps.mode: 'signature'` — mail's marks plus the tables, styles, sized pictures and links of the
  cleaner's list, all editable; `onFit(fits)` once `value` is read.
- `RichTextEditorProps.signatures: RichTextSignatures` (`choices()`, `block(id)`, `edit?()`), `RichTextSignatureChoice`;
  block markup `<div data-renshi-signature="id" data-renshi-signature-name="name">inner</div>` (Mail's
  `SIGNATURE_BLOCK_ATTRIBUTE`, `SIGNATURE_NAME_ATTRIBUTE`, `signatureBlockHtml`).
- `RichTextPictures.web`, `onWebPictures(failed)`, `onRefused(refused)`; `RichTextWebPicture`.
- `RichTextEditorHandle.fetchWebPictures()`, `choosePicture({ replace? })`, `setSignature(id | null)` (stubs reject).
- `RichTextToolbarProps.signature` (the row's Signature button).

## Fetch on paste (task A)

Frame op **`webPictures { urls: string[] }`** (1–20, asking; `shared/frame.ts`, landed), answered
`WebPictureResult[]` in order (`{ url, ok: true, name, type, data }` or `{ url, ok: false, error }`).
`AppFrameHost` runs it only on the user's act in the frame, once a press (`usePress('web')`, checked when the op
arrives: the kit sends it in the paste's task, beside `picturePress` for the `add` calls in a chat). Contract `apps.webPictures(source, urls)`
(landed; main's handler is a stub). Main (`main/server/web-pictures.ts`, new): http and https only, no credentials or
`{{` in the address, no key, cookie or Referer, `Accept` the four types; DNS checked at connect (no address of this
computer or its network: `isLocalAddress`, `isPrivateAddress`, IP literals too, every redirect, ≤5, never https→http);
15 s each, 4 at a time, 10 MB streamed, `content-type` one of PNG/JPEG/GIF/WebP **and** the bytes' signature agreeing.
Errors in the user's words: "‹host› did not answer.", "‹host› answered 404.", "Not a PNG, JPEG, GIF or WebP
picture.", "This picture is larger than 10 MB.", "Pictures on this computer or its network are not fetched."

## Tasks

Files are disjoint. `types.ts`, `signature.ts`'s signatures, the SDK types and the op shape are the contracts: change
one only by asking the lead. Mail's `CLAUDE.md`: B edits "Server" and "Tests", C "Pages". Each task runs `pnpm check`
and commits on its own branch from `feature/mail-signatures`.

### A. Editor and SDK (Renshi)

Owns: `src/renderer/src/editor/**`, `src/features/apps/frame/**`, `src/features/apps/renderer/host/frame-host.ts`,
`src/features/apps/renderer/runtime/**`, `src/features/apps/main/handlers.ts` (`webPictures`),
`src/features/apps/main/server/fetch.ts`, new `main/server/web-pictures.ts`, `src/features/apps/shared/frame*.ts`,
`packages/app-sdk/**`, their CLAUDE.md files.

Builds: signature mode (Table/Row/Cell/Header keeping the cleaner's attributes, `style` on blocks and images, a styled
`div` block, images with their size); `onFit` (the editor's HTML against `value`, compared as trees of tags, kept
attributes and style declarations, whitespace aside); size and colour as visible dropdowns in `NoteFormatBar`;
the signature block node (atom, last, inert render on white, pictures through `imageSrc`, name button and menu,
Backspace removes, `setSignature`, the toolbar's Signature button); paste keeping tables, styles and links; web
pictures fetched on paste through `webPictures` then kept through `pictures.add` ("Adding…"), failed ones left at their
address as an empty frame, `onWebPictures`, `fetchWebPictures`, `choosePicture`, `onRefused`; main's fetch.

Checks: `note-schema`/signature-mode round trips, the block's parse and write, `withoutWebPictures` still for mail
without `web`; `frame.test.ts` (op parsed, refused without a press); `web-pictures.test.ts` (refusals: scheme, private
and local addresses by name and literal, redirect to one, size, type and sniff, timeout); `pnpm check`; `pnpm build`
then `pnpm try` pasting a table signature with a web logo into Mail's settings.

### B. Mail server

Owns: `resources/apps/vqa/mail/` `signature.ts` (stubs → real), `compose.ts`, `mailboxes.ts`, `server.ts` (the
signature calls, `setPrefs`), `schema.ts`/`drizzle/` (only if the table must change: regenerate), `mcp/mail.ts`,
`text.ts`, `server.test.ts`, `skills/`, `agent/CLAUDE.md`, Mail `CLAUDE.md` (Server, Tests).

Builds: `cleanSignature`, `splitSignatureBlock`, `migrateSignatures` and the migration on read; `saveSignature`,
`deleteSignature`, `setDefaultSignature`, `addSignaturePicture`, `signaturePicture`, `signatureBlock`,
`setMailboxColor`; `accountPrefs` without `signature`; pictures pruned and forgotten; the sending path; `emailText`
tables; new and agent drafts with the default's block; `update_draft` keeping it.

Checks: `server.test.ts`: the cleaner (each removal and its words, styles kept, `url()` dropped, idempotent), v1 prefs
migrated once (first mailbox and others), save/delete/default rules, a sent message with a signature table and logo
(`multipart/related`, the cid the draft's, no web address in it, text part), Drafts' copy read back, `update_draft`
keeping the block, `forgetMailbox` dropping `signature_files`; `pnpm check`.

### C. Mail pages

Owns: `resources/apps/vqa/mail/` `settings.tsx` (and new `settings-*.tsx` beside it), `app.tsx`, `format.ts`,
`shell.tsx`, `parts.tsx`, `compose/**`, `src/features/apps/main/server/mail-pages.test.ts`, `mail-compose.test.ts`,
Mail `CLAUDE.md` (Pages).

Builds: level one, the mailbox page, Add/Remove flows, the colour picker; the signatures list (⋯, inline names, Undo
toast) and Write | HTML (`RichTextEditor mode="signature"` keyed by signature, `pictures` = `addSignaturePicture` with
`web`, `imageSrc` = `signaturePicture`, `onFit`; the HTML source as numbered lines, the result under it only when it
does not fit; saved 400 ms after typing, "Saved 14:46" / "Not saved" with Try again; the removed note from
`saveSignature` or, for a paste in Write, `cleanSignature(pasted).removed`; the errors of 3j); compose: `signatures`
on `MailEditor` (`choices` of the From's mailbox, `block` = `signatureBlock(draft.id, id)`, `edit` = navigate to
`/settings/m/<account>` in Mail, absent in a chat), the toolbar's Signature button, From calling
`setSignature(default)` instead of `swapSignature`; `ask.ts` and `mentionsAttachment` reading the text without the block.

Assumes: B's calls behave as their docs say (they throw until B lands; build against the types), A's props and handle
as the SDK types say (stubs until A lands). Checks: the pure parts in `mail-pages.test.ts` and `mail-compose.test.ts`;
`pnpm check`; after A and B merge, `pnpm try` over the boards 1a–5h.

## To decide (owner)

- Text sizes in the row: the canvas shows Small / Normal / Large; today's mail editor also has Huge. Default: three.
- A migrated v1 signature's name: "Signature".
- Changing From after No signature: the canvas says the block becomes the new mailbox's default. Default: so.
