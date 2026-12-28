# Sessions

`Session` (`session.ts`), `SessionManager` (`manager.ts`), the store (`store.ts`), the context folder (`context.ts`),
the briefing (`briefing.ts`), the files folder and media protocol (`files.ts`) and each chat's real `ChatHost`
(`chat-host.ts`).

Seams: `Session` imports `SessionManager` as a type only. The chat is `src/main/chats/`, which never imports `session`,
`manager` or `store`; IPC finds a chat's session with `SessionManager.chatSession(id)`. Session names its slices
(docs/adr/0006). The renderer's ways of starting a session: `src/renderer/src/sessions/CLAUDE.md`.

## Sessions and chats

- A session (`SessionMeta`) holds chats (`SessionMeta.chats`, `activeChat`; `ChatId` unique across sessions). They
  share the folder, branch, environment and everything in it; each has its own agent, model, permissions, transcript
  and profile (`src/main/chats/CLAUDE.md`). Helpers: `src/shared/chats.ts`.
- At most `MAX_OPEN_CHATS` = 6 open per session; closed ones are kept, reopenable, uncounted. `slot`: the badge's
  number and colour. A chat's name: its app items' keys, else its first message, else "Chat n"; renaming pins it.
- `Session.newChat` (the tabs' +) shows the open empty chat if there is one, else creates one (only then tracked as
  `chat_created`). `closeChat` is refused while the agent runs and for the last open chat; an empty chat, or a branch
  nothing was sent in (`chatUnsentBranch`, draft or not), is deleted instead: never in Closed chats, its slot free
  again. Closing releases its browsers, disposes its runner and MCP transports and denies pending requests. Deleting
  one keeps the session's findings and artifacts. `branchChat`: `src/main/chats/CLAUDE.md`.
- `turnEnded` marks a chat unread when it is not on screen. Notifications read `Session › Chat` when the session has
  several open chats; their click opens that chat. Chat-scoped IPC takes the chat id only, browser-scoped the browser's.
- A routine's run (`SessionMeta.routine`, set by `SessionManager.create`'s second parameter, never the window's) is its
  session's first chat: `SessionManager.notify` asks the routines first, `Session.sliceNotes` starts with its note.
- A hidden window shows no chat: `SessionManager.windowShown`.

## Store

`store.ts`, format 2: `userData/sessions/<id>.json` (`{ version: 2, meta, findings, artifacts }`) plus
`sessions/<id>/chats/<chatId>.json` (`{ items, attached, knowledge }`), through `platform/json-file.ts`, debounced (a
refused write retried every 5 s; a broken file kept aside). New fields are optional: version 2 stays. Format-1 files are converted on load (original in `sessions-v1-backup/`; the chat is `<id>-c1`, keeping the
`persist:oc-<id>` partition; older chats `persist:vqa-<session>-<chat>`, new ones none).

Tools' images: beside `chats/` (`tool-images.ts`).

## Draft sessions

- A session is made by its first message (docs/adr/0009). Until then "New session" holds a **draft session**: a real
  `Session` (`meta.draft`) in memory, in `SessionDrafts` (`drafts.ts`), off the manager's list; nothing is written
  in its project. Attachments wait in `<userData>/session-drafts/`.
- `SessionDrafts.place` (the first `Chat.send`): the branch and copy (the turn's "New branch" row), the files moved in
  and their paths rewritten, saved, listed, the setup script started; same ids. A failure undoes it all and gives the
  message back; so does the next launch when the app stopped meanwhile (`recover`).
- `SessionDrafts.move` (project) and `SessionDrafts.reconfigure` (environment, `draft.copy`) change choices and the
  browsers' HTTP sign-ins.
- Its browsers stay at `place`. Send stops their recordings (renderer) and waits for their downloads
  (`SessionDownloads.settled`) before copying; `settle` rewrites each folder's record (`RECORDS`), then the slices'
  `placed` (downloads.md). `discard`: `SessionBrowsers.discard`, the window told nothing.

## Blank sessions

"Edit with the agent" writes in a session at once, before any message; at most one per project
(`SessionManager.quickStart`). Blank = `sessionBlank(data)`, computed, never stored (`isPlaceholderTitle`);
`Session.blank()` also asks the slices (notes). A launch deletes those left, except with a dirty worktree. While
`sessionMovable`, its place can change (`SessionManager.reconfigure`; not in No project): in place for the same folder,
else made again with its chat's choices, notes and apps' items, the old one deleted.

## Attachables and slices

Session core keeps the Attachables ledger (`attachables.ts`, `session.attachables`: add, attach per chat, markSent,
sweepDetached, the clipboard hold…) and runs its slices' hooks (`SessionSlice` in `slice.ts`; agent artifacts run
first, so a message's chips are filled before the others; `note`: Catch-up notes, `Session.sliceNotes`). A slice sees the ledger through `view(...kinds)`, an
`AttachablesView` (`src/main/attachables/kind.ts`) of which each feature's host takes a `Pick`; the `attachables` IPC
handlers (`src/main/ipc/attachables.ts`) reach it through resolvers.

Captures and every other kind: a new one is attached to the next message of the chat on screen (or the chat picked
when saving it), can be attached again or taken off without being deleted, and becomes a prompt section on send
(`attachablePrompt`). Files go in `<session files folder>/<kind>/`. Adding a kind: `src/shared/CLAUDE.md`.

Media protocol: `renshi-artifact://file/<sessionId>/<artifactId>/<file>` (`…//agent/…`, `…//project/…`, `…//tool/…`,
`…//app-tool/…`), on the window's session only (`src/main/index.ts`), served by `files.ts`: images, videos, sounds and
PDFs only (`nosniff`), inside the artifact's or session's folder (symlinks resolved), with Range. The CSP in
`src/renderer/index.html` allows it; `plugins: true` shows PDFs.

## What the agent gets

- Briefing: `chatBriefing(session, chat, folder, connectors)` (Claude and Copilot: appended system prompt; Codex: prefixed to the first
  message). It starts with the profile's `instructions`, then the sections of the app's tools (every profile has them all;
  "No profile" gets only the project's settings), then the settings rules, Workspace and the rest:
  `briefing.test.ts` snapshots it per profile. Change it on purpose only; new wording reaches new conversations only.
- Workspace section: a separate copy commits on its own branch, but with other open chats nobody commits, stashes,
  resets or switches branch; the project folder is the user's own working copy, where the agent does none of these nor rebases, reverts nothing it did not make, pushes only when asked. The branch
  checked out: `Session.syncCheckedOut` (`Worktree.checkedOut`).
- What changed since (docs/adr/0010): `briefingOf` gives the sections with the facts each states,
  `briefing-changes.ts` the notes between two. A new fact in a section needs its rule there. `Session.briefingsChanged`
  (a chat opened, closed, renamed; any setting; a checkout; an agent working in the same folder) only has the Context
  tabs read again: each chat compares at its next message (`src/main/chats/CLAUDE.md`).
- An environment's URL edited reaches the sessions on the old one (`Session.followUrl`), not one started on another.
- Context folder `.context/sessions/<id>/` (`.context` itself for older sessions; git-ignored), written at each agent
  start (`writeSharedContext`): `env.md`, `downloads.md`, `playwright/`; `chat-<slot>.md` is what that chat's agent knows.
  The `renshi` plugin (`skills/`, `.claude-plugin/`), shared by a folder's sessions (but one building an app with skills), lives outside it (`skillsPluginDir`:
  `<userData>/agent-context/<hash>`), where no agent, browser tool or project code plants hooks. Files are rewritten
  only when changed (no agent start pulls one from under another); others are the user's.
- Variables: the prompt lists names and descriptions, non-secret values only (`EnvVar.secret` is true unless `false`).
  Secret values go to Playwright MCP's `secrets` option: the agent types the variable's name, results show
  `<secret>NAME</secret>`, generated code uses `process.env['NAME']`. Its output folder is git-ignored.
