# Mail, next: the build plan

Status: building from 2026-12-17 on `feature/mail-next`. Direction and answers: `mail-next-direction.md`. Screens:
"Mail, next", https://claude.ai/artifact/4MTZvS5sH2Ru7M2DKUcuDB (28 screens; v1's look: "Mail",
https://claude.ai/artifact/8LP2Gv9tm7YjymGVjaKcRX). This file is what the builders follow; each part below is the
spec of one area (A–D), then the Mail parts (M1–M4), then the waves.

## Decisions taken for the build

1. **SDK 1.6.0**, one bump for everything below (`packages/app-sdk`, `version.ts`, `api/v1.json`). All additive.
2. **Account `1` is the flat key set** of today's installations: nothing moves, no migration of keys. Other accounts
   are holders `<installationId>~<accountId>`. Today's separate Mail installations are **not merged** (several
   installations stay allowed, question 1).
3. **⌘J and ⌘B in an app page.** While a frame with an editor or a screen context has the keyboard, it claims the
   menu keys (`editorKeys`, part D): ⌘J goes to the page, where the editor (if the caret is in one with `ask`) writes
   at the cursor, else Ask agent opens. ⌘B is bold in a mail editor. Elsewhere both stay Renshi's.
4. **Own-tool pages are drawn by the app's own frame** (`AppFrame` embedded in the transcript), not as a `ui://` page in
   the interactive-results frame: that frame's CSP cannot load the app kit, and an installed app is code the user
   chose. The semantics follow MCP Apps: tools hidden from the model (`visibility: ['app']`), `chat.send` =
   `ui/message`, `chat.setContext` = `ui/update-model-context`.
5. **Change… in the reply review** is a chat turn (the agent updates its draft with `update_draft`). The editor's own
   selection bar (Ask agent ✦: Shorter…) uses `write()`, in the review card too.
6. **Writing help runs on Claude Code or Copilot.** Codex is left out (its SDK keeps every thread in its history on
   disk, so the email would stay there); DeepSeek has no one-shot path.
7. **A set (selection or search) is a field of an app item**, `AppItemData.set`, not a new kind (ADR 0002).
8. **The suggestion chip** shows only for an app page in the session's workspace; a sidebar view uses Ask agent.
9. Not in this build: drafts prepared ahead ("Draft ready" before the agent is asked), agent tools registered by the
   open page, Microsoft sign-in.

## A. Several mailboxes (framework + Mail data)

Framework (`src/features/apps`):
- Manifest `accounts?: { keys: string[]; label: string; noun?: string; plural?: string }` (`shared/apps.ts`);
  `accountsProblem(manifest)` in new `shared/accounts.ts` (a key outside the manifest, `label` not a plain key of the
  set, a secret's `hosts` naming a key outside the set). Mail: `{ keys: [MAIL_ADDRESS, IMAP_SERVER, SMTP_SERVER,
  MAIL_PASSWORD], label: 'MAIL_ADDRESS', noun: 'mailbox', plural: 'Mailboxes' }`.
- `AppInstallation.accounts?: AppAccount[]` (`{ id; createdAt; keys?; keyValues?; keyChecks?; keyHosts? }`, ids 8
  random chars, never `1`). Helpers in `shared/accounts.ts`: `accountHolderId`, `parseHolderId`, `accountsOf(holder)`
  (lists `1` when the flat set has keys, then `accounts[]`). Never compare to `'1'` outside them.
- `main/keys/holders.ts`: `holder(id)` gives an account's holder view; `saveHolder` writes into `accounts[]`;
  `keyInUse` strips `~acct`. Keychain entries `<holder>~<acct>:<NAME>`. Access: `APP_INSTALLATION_ACCESS.accounts =
  APP_KEYS` (userOnly).
- `main/keys/keys.ts`: `addAccount(installationId, typed)` (checks as Change key; refuses a duplicate label value),
  `removeAccount(installationId, acct)` (keychain cleared, server.ts `onAccountRemoved(acct)`), `checkInstallationKeys`
  per account. Contract + handlers.
- To the app, never a secret: `AppAccountInfo { id; label?; values (plain keys); state: 'connected'|'refused'|
  'missing'|'unchecked'; line?; createdAt }`. server.ts `accounts()` (via `ServerLists.accounts`); pages
  `useAccounts()`.
- `openAccountDialog({ account?, remove? }) → Promise<string | null>`, frame op `openAccount` (only on the user's
  press). New `renderer/install/AccountDialog.tsx`: add (`useAppKeys` on the set's keys), edit (`ChangeAppKeyDialog` on
  the account holder), remove (AlertDialog). `marketplace/AppPage.tsx` lists the accounts with their state.
- `mailConnection({ protocol, account? })`: the account's keys and frozen hosts (account B's password never goes to
  account A's server); no `account` = `1`, else the first; unknown → `MAIL_NO_KEY`. `MAIL_CONNECTIONS` =
  `max(8, 2 × accounts + 4)`.

Tests: `shared/accounts.test.ts`; `keys.test.ts` (`~` holders, hosts per account, remove clears the keychain, flat =
`1`); `mail.test.ts` (account 2's password refused toward account 1's server, omitted = `1`, unknown); `frame.test.ts`
(`openAccount`, ignored without a press).

## B. Selection, what is on screen, Ask agent (framework)

- SDK: `ScreenContext { kind: 'item'|'selection'|'search'; label; count?; query?; scope?; ids? (≤50); item: () =>
  AppItemData | Promise<AppItemData> }`; `useScreenContext(context | null)` (one per page, last mounted wins). Frame ops
  up `screen`, `screenItem`; down `screenItem {request}`; resolvers in new `frame/screen.ts` (as `frame/commands.ts`).
- `AppItemData.set?: { of: 'selection'|'search'; count; noun?; query?; scope?; at; rows: {id,title,line?}[] (≤50);
  ids? (≤10,000); rest?: { server; tool; input } }`.
- The agent's section (`main/kind.ts`): "A search in Mail, as of 14:02 (2026-12-17); the mailbox may have changed
  since", fenced query/scope/count/rows; over 200 ids → `ids.txt` in the item's folder; `rest` checked against the
  holder's own servers and named as this chat's agent sees it ("Call `mail_mail` › `list_conversations` with {…}");
  tools off → "you have the first 50". No 10-item limit.
- The chip: `ScreenContextChip` (new `src/features/apps/renderer/screen/`), mounted in `Chat.tsx`: dashed, app logo,
  "Mail · 12 selected", ＋; shown when that app page is in a workspace tab of the same session, workspace visible, chat
  active; a click resolves and `apps.attachItem`s it; hidden when already in the draft or dismissed. The commands store
  (`renderer/commands/store.ts`) keeps `screen` per place, `screenFor(sessionId)`.
- `current_app_page` gains the screen context (fenced line).
- Hover card (`AppItemAttachmentDetails`, set branch): logo, "Search in Inbox", query in mono, "248 conversations ·
  as of 14:02", first 5 rows, "+243 more: the agent reads them with Mail's tools".
- **Ask agent box**, drawn by Renshi: `AskAgentBox` (new `src/features/apps/renderer/ask/`) over the page's place,
  bottom-anchored, ≤560 px: the context pill (removable), a textarea (page may prefill), the target menu (reuse
  `attachChoice`/`ChatChoices` exported from `frame/runtime/AttachToChat.tsx`; default: the chat beside the page, else
  the last used, else New session). Enter sends, ⇧Enter new line, Esc closes, ⋯ "Write in message box instead". A busy
  chat queues it; New session = `startFromApp([obj], { prompt, send: true })`; toast "Sent to ‹chat›" with Open.
- SDK `askAgent({ item?, prompt? }) → Promise<{ session; chat } | null>`, op `ask` (only on the user's press).
  Main: `apps.ask(chatId, object, prompt)` → new `Chat.sendOwn(parts)` (delivers only its own parts, leaves the draft's
  attachments).

Tests: `frame.test.ts` (ops, set limits), `frame/screen.test.ts`, `main/kind.test.ts` (fenced, as-of, server name,
tools off, ids.txt), `chat.test.ts` (`sendOwn`), page-tools, `renderer/screen/suggestion.test.ts`,
`renderer/ask/ask-box.test.ts`.

## C. Own-tool pages in the chat (framework)

- `ToolDef` (`packages/app-sdk/src/session.ts`) gains `page?: \`/${string}\`` (a route without params, checked by
  check_app), `visibility?: ('model'|'app')[]`, `untrusted?: true`; `asks` gains `'always'`. `ToolContext.asked?:
  boolean`. `ListedTool` carries `page`, `visibility`, `untrusted`. `mcpTool` emits `_meta.ui.visibility`, never
  `resourceUri`.
- Main: `ToolCall.forPage?(data)` → `{ answer, data }` (JSON ≤1 MB, else the row); `ConnectorPages.page()` returns
  `{ server, app: { holder, path } }` for own tools; `ChatResults` saves `{ server, app, input }` then `data`;
  `SavedCall` gains `app`, `data`, `context: { told?, pending? }`; `OpenedCall` an app variant. `'always'` is always
  `ask` (even under bypass, no "Allow for this chat"); the ask's result reaches `ToolContext.asked`. `untrusted` text
  is fenced.
- Window: `ResultFrames.CallFrame` → new `src/features/apps/renderer/connector/AppResult.tsx`: Renshi's header and
  border ("Mail · Reply review"), then `<AppHost embedded inScroller path={page} result={{chatId, callId}}
  onLeave={(p) => showAppPage(sessionId, …)} />`; ≤640 px; saved height reserved; mounted only within a viewport of the
  visible area, ≤4 live per chat (others: placeholder + Show); failure → `ToolCallRow` + `AppToolAnswer`.
- Frame ops, refused outside a result frame: `toolCall` (→ `{ tool, input, data, status }`), `chatMessage { text ≤4000
  }`, `modelContext { text ≤2000 }`; `FrameState.chatWorking`. SDK: `useToolCall<D>()`, `chat.send(text)`,
  `chat.setContext(text)`, `useChatWorking()`.
- Rules: only installations (a preview's `chatMessage` becomes a draft, its `modelContext` is refused);
  `chatMessage` sends only after a press in that frame (else a draft), as the user's message tagged `from: { app,
  callId }` ("via Mail"), ≤1 per 3 s; page-only tools never listed to the agent, and a page-only writing tool from a
  chat frame needs a press. **Fix:** `AskCard.tsx` takes keys only when `e.isTrusted` and not inside
  `[data-app-frame]` (a page could forge Enter = Allow); check the pane's other key handlers; test it. Embedded pages
  register no commands and get no relayed keys; Tab enters, Esc leaves; `@container` queries, not `md:`.
- Context to the agent: `ChatApps.contextNote()` in `Chat.deliver`'s notes, after `browsers.note()`: the latest text
  per call, "as of HH:MM", fenced, ≤5 calls, with the next user message (all four agents); told text saved in
  `SavedCall.context.told`; the Context tab lists it.

Tests: visibility filter, `app`-only refused for the agent, `always` under bypass, `asked`, data capped, frame ops
refused (outside the chat, preview, no press), **forged Enter refused by AskCard**, live-frame cap, context note
(replaced, fenced, capped, not resent after a restart), `pnpm check:agents` row matching for all four.

## D. Writing help and rich text (framework)

- `src/features/agents/main/quiet-turn.ts` (taken out of `title.ts`): `QuietAsker { usable(); ask({ system, prompt,
  model, effort?, signal, onText? }) }`, `QUIET_ASKERS: Record<ProviderId, QuietAsker | null>`; `title.ts` uses them.
  `shared/agents.ts` `WRITE_AGENTS` = Claude Code, Copilot (decision 6).
- `main/write.ts`: `writeText(req, { provider, source, signal, onText }) → WriteOutcome` (`{ ok: true; html; agent }` |
  `{ ok: false; code; message }`). Agent: the installation's `renshi.writingAgent`, else the first usable of
  `WRITE_AGENTS` in the loadout. Its default model, effort low. `tmpdir()`, 60 s. The instruction is the user's words;
  `text` and `context[i]` fenced with `untrusted()`. Answer: HTML of `p br strong em u s a[href] ul ol li blockquote
  span[style]`, cleaned (`cleanAnswer`). Codes: `no-agent`, `signed-out`, `not-installed`, `outdated`, `timeout`,
  `canceled`, `failed`, `empty`, `not-allowed`, `too-long`. Telemetry `app_write { provider, model, kind, preset,
  result, ms, inputChars, outputChars }`, `app_write_outcome { outcome }` (never text).
- SDK: `write(req: WriteRequest, { signal?, onText? }) → Promise<WriteResult>` (`WriteRequest { instruction ≤2k; text?
  ≤20k; context?: {label,text}[] ≤40k; format: 'html'; preset? }`); manifest `write: true`. Ops `write`, `writeCancel`,
  `writeOutcome`; down `writeText`. Only on the user's press or key, only with the manifest flag.
- Setting: Renshi adds `renshi.writingAgent` (choice Claude Code / Copilot, empty = "Renshi's default (‹name›)") to an
  app with `write`, stored in `AppInstallation.settings` (edited by `set_app_setting`); `AppSettingsCards` draws these
  fields for an app with `settings: true` too; app field ids may not start with `renshi.`.
- `RichTextEditorProps.mode?: 'notes'|'mail'`: mail drops code, code block, tables, to-do from the schema and "/" menu;
  adds TextStyle, Color, FontSize (`@tiptap/extension-text-style`, MIT, pinned to the installed TipTap version).
- `RichTextToolbar({ editor, foldBelow = 420 })`: B, I, U, Link, bulleted, numbered, quote, clear; ⋯ Text size (Small
  13 / Normal / Large 18 / Huge 24), Colour (8 mid-tones + Default), Paste as plain text; folds behind "Aa".
  `editor/NoteFormatBar.tsx`; `editor/plain-paste.ts` (⇧⌘V).
- Menu keys: `shortcuts.ts` gives `toggleSidebar` `editorKey: 'bold'`, `toggleTerminal` `editorKey: 'ask'`;
  `system.setEditorKeys(keys)`; `MenuState.editorKeys` hides those items while claimed; frame op `editorKeys` while
  focused (mail editor claims `bold`; an editor with `ask` or a page with a screen context claims `ask`).
- One bar on selected text (`NoteBubbleMenu`): mail mode under the selection, B I U S Link, then the slot `after` with
  **Ask agent ✦** → `editor/ask/NoteAskPanel.tsx` below: presets (Shorter, Clearer, Friendlier, Fix, Translate ▸) and a
  field. "Writing…" + Stop; then Accept / Retry / Discard + "via Claude Code" in the bar's place; Esc discards.
  ⌘J at the caret: "Tell the agent what to write", streamed in marked, same buttons.
- Props/handle: `ask?: { presets?; run(req, { signal, onText }) → Promise<{ html; agent? }> }`; handle `selection()`,
  `propose(range | 'caret', html) → 'accepted'|'discarded'|'retry'`, `openAsk(instruction?)`, `format(mark)`.
- Diff (`editor/ask/`): `answer-html.ts` (`safeAnswer`, `fitAnswer`), `proposal-diff.ts` (`@tiptap/pm/changeset`,
  already installed; `carryMarks` keeps bold/lists), `proposal.ts` plugin (decorations `.note-ask-ins`/`.note-ask-del`,
  no history while proposed, Accept = one undo step, `onUpdate` skips proposals). CSS with `success`/`destructive`.

Tests: `write.test.ts` (fencing, look-alike close tag, agent order, signed-out, timeout, cancel, cleanAnswer),
`title.test.ts` still green, frame-host (press, flag, routing, cancel on close), settings-tools, manifest,
`note-editor.test` (mail "/"), `plain-paste.test`, menu `editorKeys`, diff tests in Node (word changes, carryMarks,
list kept, fit/safe, Accept one undo, Discard exact, no onChange while proposed).

## M. Mail

**M1 Server and data** (`schema.ts`, `drizzle/`, `imap.ts`, `sync.ts`, `store.ts`, `lists.ts`, `actions.ts`,
`body.ts`, `compose.ts`, `server.ts`, `sign-in.ts`, `mcp/mail.ts`, `skills/`, `package.json`):
- Schema: `account text not null default '1'` on folders (PK `(account, path)`; check the rebuilt-table SQL by hand),
  messages (index `(account, folder, uid)`, `(account, message_id)`), drafts, thread_sessions; prefs name/signature per
  account, `defaultAccount`. `threadOf(m, account)`: account `1` keeps today's hash (v1 links, views, notifications,
  sessions still resolve). New tables `agent_sets`, `agent_set_items`, `agent_actions`; drafts gain `revision`, `by`,
  `previous`.
- Per account: IMAP connections map, sync (`Promise.allSettled`, a problem per account), one `notifications.sync` with
  every account's rows, `password:<acct>` notifications, `onAccountRemoved`, `accountsView()`. Reply From = the
  account of the message; New = route's account, else default, else first; a refused account cannot send.
- Search across all or one account. `matchCount(query)` (UID SEARCH, no limit) and `bulk(query, except, action,
  cursor?)` (500 UIDs a call, one Undo token for the run).
- Tools (`mcp/mail.ts`, `mcp.mail = { tools, about, always: true }`): `list_mailboxes`, `search_mail` (page
  `/agent/list`), `list_conversations` (the set's rest), `read_conversation`, `draft_replies` (page `/agent/review`;
  recipients from the thread, never chosen by the agent), `update_draft` (body and subject only), `archive`/`move`/
  `label`/`mark_read`/`star` (page `/agent/action`; above 5 conversations from the agent and not already asked: a
  pending action to confirm), `send_draft` (`asks: 'always'`), `review_status`; page-only `confirm_action`,
  `undo_action`, `review_step`, `send_reviewed`. `search_mail`/`read_conversation` are `untrusted`.
- Skill `skills/reply-batch/SKILL.md` (`mail:reply-batch`): search, read, one `draft_replies` for the batch, never
  send, one line to end; "Change the reply for …" → only `update_draft`; page notes are the user's state;
  `review_status` when unsure; `send_draft` only when asked in words.
- Manifest: `accounts`, `write: true`, `mcp`, `sdk: ^1.6`.

**M2 List, selection, mailboxes** (`app.tsx`, `shell.tsx`, `folders.tsx`, `list.tsx`, `row.tsx`, new `selection.ts`
and `selection-bar.tsx`, `keys.tsx`, `conversation.tsx`, `items.ts`, `settings.tsx`):
- Routes: `/inbox`… = every account; `/m/:account/:box[/:thread]`, `/m/:account/folder/:folder[/:thread]`; v1
  `/folder/:folder` → the first account with it; `/set/:set` (M4).
- Sidebar: All inboxes, then each mailbox with its folders; the row's coloured initial before the time; the
  conversation head names the mailbox; none of it with one mailbox. Search scope "All mailboxes / ‹address›".
- Selection (`selection.ts`, pure): `MailSelection = { mode: 'ids'; ids; anchor? } | { mode: 'all'; query; count;
  except }`; `toggle`, `rangeTo` (selects or clears per the anchor), `extend`, `isSelected`, `selectedCount`. Hover
  checkbox in the lead; with ≥1 selected a row click toggles; X, ⇧J/⇧K, Esc. Selection bar over list and reader,
  bottom: count, Select all N that match, Show only selected (unticked rows dimmed until leaving), Clear, Archive,
  Delete, Move, Read, ⋯, **Ask agent**; two lines when narrow. Dragging a selected row drags the selection.
- `useScreenContext` from the shell (conversation, selection, search); the set item (`items.ts`, synchronous rows +
  `rest`). Ask agent replaces Attach to chat in the conversation toolbar.
- Settings → Mailboxes: each mailbox's address, state, Default mark, ⋯ Change password / Remove, its name and
  signature; Add mailbox (`openAccountDialog`). "Writing help" row points to the `renshi.writingAgent` field.

**M3 Writing** (`compose/*`, new `compose/ask.ts`): `mode="mail"`, `RichTextToolbar` in the foot beside Send, `ask`
calling `write()` with the email as context (subject, the answered message ≤20k, no quoted history or signature);
From menu with several accounts (refused one disabled, "Password refused"); email-safe HTML on send (inline margins
for `p`, `blockquote`).

**M4 Chat pages and Open in Mail** (new `agent/*.tsx`, the `/agent/*` and `/set/:set` routes): Conversations (header,
rows with initial/from/subject/snippet/date/unread/draft chip, hover actions, Open in Mail), Reply review (progress
"4 of 8 · 2 sent · 1 kept", stepper, the email folded, the draft in `compose/writer.tsx`, Send ⌘↵ / Save draft / Skip /
Archive, Change… → `chat.send`, "Asking the agent…" while working, the new revision as a diff with Keep / Revert),
Done (5 sent · 2 kept · 1 skipped, each with Open/Undo), Confirm ("Archive 12 conversations?", first 5, Archive /
Cancel, then Undo); each reports with `chat.setContext`. `/set/:set`: `MailShell` on the set, bar "From the agent: 8
conversations · Back to Inbox", drafts in place, "No longer in this mailbox", expired → 404.

Tests: `mail-app.test.ts` (Dovecot, two users: both sync, unified inbox, same message twice = two threads, reply From,
removal purges, a v1 database keeps its thread ids; matchCount, bulk with Undo; tools: draft appended at once, update
keeps id, >5 pending + confirm/undo, recipients fixed), `mail-pages.test.ts` (places, paths, `selection.ts`, From with a
refused account), `mail-compose.test.ts`.

## Waves

| Wave | Task | Worktree branch | Owns |
|---|---|---|---|
| 0 | Contracts: every SDK type, op schema, stub, `api/v1.json`, 1.6.0; Mail `types.ts` | `feature/mail-next` | the SDK, `shared/frame.ts`, `shared/apps.ts` types, `shared/accounts.ts`, contract types, Mail `types.ts` |
| 1 | A accounts (main + window) | `mail-next-accounts` | `main/keys`, `main/server`, `install/AccountDialog`, `marketplace/AppPage` |
| 1 | B screen context + Ask agent | `mail-next-screen` | `main/kind.ts`, `page-tools`, `chat.ts` `sendOwn`, `renderer/commands`, `renderer/screen`, `renderer/ask`, items details, `Chat.tsx` mount |
| 1 | C own-tool pages | `mail-next-pages` | connector, interactive-results, `AppResult`, `ResultFrames`, `AppFrame`, `AskCard` fix, `chat-apps` note |
| 1 | D1 writing help | `mail-next-write` | `agents/main/quiet-turn.ts`, `write.ts`, `title.ts`, apps write plumbing, settings fields |
| 1 | D2 editor | `mail-next-editor` | `src/renderer/src/editor/**`, kit editor and toolbar, menu `editorKeys` |
| 1 | M1 Mail server | `mail-next-mail-server` | M1's files |
| 1 | M2 Mail list | `mail-next-mail-list` | M2's files |
| 1 | M3+M4 Mail writing and chat pages | `mail-next-mail-agent` | `compose/*`, `agent/*` |
| 2 | Merge, `pnpm check`, `build`, `smoke`, `try`, Dovecot, review, fixes | `feature/mail-next` | |

Shared files touched by several wave-1 tasks (`frame-host.ts`, `frame/runtime/app-runtime.ts`, `src/main/chats/chat.ts`,
`shared/contract.ts` handlers, Mail's `app.tsx`, `server.ts`): each task adds only its own block; the lead merges.
Each task updates the `CLAUDE.md` of the folders it touches (8 KB budget, `src/docs.test.ts`).

## Risks kept in view

The rebuilt `folders` table (test on a real v1 database); bulk on thousands (IMAP throttling, a run failing halfway);
`inScroller` frames in a long transcript; row matching by arguments for Codex/DeepSeek; IMAP draft replace changes the
uid ("Draft gone · Recreate"); prompt injection from emails (fences, fixed recipients, Send always asked or page-only);
hiding menu items on focus on Windows/Linux; the clipboard in a frame; TipTap's FontSize export to verify.
