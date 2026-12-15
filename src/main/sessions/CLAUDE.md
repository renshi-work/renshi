# Sessions

`Session` (`session.ts`), `SessionManager` (`manager.ts`), the store (`store.ts`), the context folder (`context.ts`),
the briefing (`briefing.ts`), the files folder and media protocol (`files.ts`), the Attachables ledger
(`attachables.ts`), the slice hooks (`slice.ts`) and each chat's real `ChatHost` (`chat-host.ts`).

Seams: `Session` imports `SessionManager` as a type only. The chat is `src/main/chats/`, which never imports `session`,
`manager` or `store`; IPC finds a chat's session with `SessionManager.chatSession(id)`. Session names its slices
(docs/adr/0006); `session.test.ts` builds a real one over temporary folders and tests the rules below. The renderer's ways of starting
a session: `src/renderer/src/sessions/CLAUDE.md`.

## Sessions and chats

- A session (`SessionMeta`) holds chats (`SessionMeta.chats`, `activeChat`; `ChatId` is branded and unique across
  sessions). The chats share the folder, branch, environment, artifacts, browsers, downloads, tests, files, changes,
  notes and terminal; each has its own agent, model, permissions, transcript and profile (`src/main/chats/CLAUDE.md`).
  Helpers and aggregates (`sessionStatus`, `sessionRunning`, `chatEmpty`…): `src/shared/chats.ts`.
- At most `MAX_OPEN_CHATS` = 6 open per session. Closed chats are kept, reopenable and do not count. `slot` is the
  badge number and colour (past 6 the colours cycle). A chat's name comes from its app items' keys, else its first
  message, else "Chat n"; renaming it pins it.
- `Session.newChat` (the tabs' +) shows the open empty chat if there is one, else creates one (only then tracked as
  `chat_created`). `closeChat` is refused while the agent runs and for the last open chat; an empty chat, or a branch
  nothing was sent in (`chatUnsentBranch`, draft or not), is deleted instead: never in Closed chats, its slot free
  again. Closing releases its browsers, disposes its runner and MCP transports and denies pending requests. Deleting
  one keeps the session's findings and artifacts. `branchChat`: `src/main/chats/CLAUDE.md`.
- `turnEnded` marks a chat unread when it is not on screen. Notifications read `Session › Chat` when the session has
  several open chats; their click opens that chat. Chat-scoped IPC takes the chat id only, browser-scoped IPC the
  browser id.

## Store

`store.ts`, format 2: `userData/sessions/<id>.json` (`{ version: 2, meta, findings, artifacts }`) plus
`sessions/<id>/chats/<chatId>.json` (`{ items, attached }`), through `platform/json-file.ts`, debounced per file (a
refused write retried every 5 s, logged once; a broken file kept aside). New fields are optional: version 2
stays. Format-1 files are converted on load (original in `sessions-v1-backup/`; the chat is `<id>-c1`, keeping the
`persist:oc-<id>` partition; older chats `persist:vqa-<session>-<chat>`, new ones none).

## Blank sessions and moving a session

- "New session" never opens a dialog: it goes to the project's **blank session** (`SessionManager.quickStart`: the
  project's one if it has one, at most one per project, else one created with no message on the starting defaults,
  the default environment and folder mode). Why: the composer and every workspace tab need a real session and chat
  before the first message.
- Blank = `sessionBlank(data)`, computed and never stored (one chat, not started, nothing attached or written, title
  still `NEW_SESSION_TITLE`, only private browsers); `Session.blank()` also asks the slices (notes). A launch deletes
  the blank sessions left over (`deleteBlankSessions`), except one whose worktree is dirty; nothing disappears while
  the app runs.
- While a session is blank, or only holds apps' items in its unsent first message (`sessionMovable`), its environment
  and branch are pickers under the message box (`PlaceLine`); after that, text there. A pick calls
  `SessionManager.reconfigure`: the same folder (and, for a separate copy, the same base branch) changes in place;
  otherwise the session is made again with its chat's agent, model, permissions, profile, notes and apps' items
  (`Session.takeAppItems`, same ids), and the old one is deleted with its copy.

## Attachables and slices

Session core keeps the Attachables ledger (`attachables.ts`, `session.attachables`: add, attach per chat, markSent,
sweepDetached, the clipboard hold…) and runs its slices' hooks (`SessionSlice` in `slice.ts`; agent artifacts run
first, so a message's chips are filled before the others). A slice sees the ledger through `view(...kinds)`, an
`AttachablesView` (`src/main/attachables/kind.ts`) of which each feature's host takes a `Pick`; the `attachables` IPC
handlers (`src/main/ipc/attachables.ts`) reach it through resolvers.

Captures and every other kind: a new one is attached to the next message of the chat on screen (or the chat picked
when saving it), can be attached again or taken off without being deleted, and becomes a prompt section on send
(`attachablePrompt`). Files go in `<session files folder>/<kind>/`. Adding a kind: `src/shared/CLAUDE.md`.

Media protocol: `renshi-artifact://file/<sessionId>/<artifactId>/<file>` (`renshi-artifact://agent/…` for agent
artifacts), registered privileged in `src/main/index.ts` on the app window's default session only (browser partitions
cannot load it), served by `serveArtifactFile` (`files.ts`): images, videos, sounds and PDFs only (`nosniff`; never SVG, HTML
or text), the path kept inside the artifact's folder under `.renshi` (symlinks resolved), Range requests for seeking. The
CSP in `src/renderer/index.html` allows it; the app window has `plugins: true` for Chromium's PDF viewer.

## What the agent gets

- Briefing: `chatBriefing(session, chat, folder, connectors)` (Claude and Copilot: appended system prompt; Codex: prefixed to the first
  message). It starts with the profile's `instructions`, then the sections of the tools the profile has (wording that
  needs a tool that is off is left out), then the settings rules, Workspace, This computer, the environment, the other
  chats, variables, skills (Codex only), app repository and project instructions. `briefing.test.ts` snapshots it per
  profile shape: a change restarts every agent process, so update the snapshots only on purpose.
- Workspace section: a separate copy commits on its own branch, but with other open chats nobody commits, stashes,
  resets or switches branch; the project folder is the user's own working copy, where the agent never commits,
  stashes, resets, rebases or switches branches, reverts nothing it did not make, pushes only when asked. Its live
  facts (branch, other sessions working there: `ChatHost.session.folder`) reach the agent in a "Since your last
  message" note when they change (no restart); a separate copy's branch too (`Worktree.checkedOut`,
  `Session.syncCheckedOut`).
- Stale briefings: `Session.briefingsChanged` (a chat opened, closed, reopened or deleted; the project's settings
  changed) sets `ChatMeta.briefingStale` on the open chats. The next message compares the briefing (without the live
  folder facts) with the hash the agent last got (`ChatMeta.briefingHash`, `Chat.briefingChanged`): only when it
  differs is Claude's or Copilot's process restarted (resume), and Codex given it as an "# Update from the app" prefix.
- Context folder `.context/sessions/<id>/` (`.context` itself for older sessions; git-ignored), written at each agent
  start (`writeSessionContext`): `chat-<slot>.md` (that chat's briefing), `env.md`, `downloads.md`, `playwright/`.
  The `renshi` plugin (`skills/`, `.claude-plugin/`), shared by a folder's sessions, lives outside it (`skillsPluginDir`:
  `<userData>/agent-context/<hash>`), where no agent, browser tool or project code plants hooks. Files are rewritten
  only when their hash changed (no agent start pulls one from under another); others are the user's.
- Variables: the prompt lists names and descriptions, non-secret values only (`EnvVar.secret` is true unless `false`).
  Secret values go to Playwright MCP's `secrets` option: the agent types the variable's name, results show
  `<secret>NAME</secret>`, generated code uses `process.env['NAME']`. Its output folder is git-ignored.
