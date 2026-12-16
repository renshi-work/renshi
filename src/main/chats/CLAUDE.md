# Chats (main)

`Chat` (`chat.ts`): one conversation of a session with one agent. It owns the runner (agents feature), the
permission queue, the message queue, the transcript and the chat's per-request tool context, and it is the runners'
`RunnerHost`. The session model it lives in: `src/main/sessions/CLAUDE.md`. The queue, `AskCard`, subagents and
background work: `src/renderer/src/chat/composer/CLAUDE.md`.

## ChatHost

`Chat` reaches its session and the app only through `ChatHost` (`host.ts`, also `StoredChat`): `session` (`folder()`:
its branch and peers), `ledger`, `app`, `agent` (`createRunner`, `connectors()`: the apps'
connectors, for the runner and the briefing…) and `emit`. The real one is `sessions/chat-host.ts`. Settings, telemetry,
the briefing and `getProject` are read from their modules on purpose.
`chat.test.ts` drives Chat with `fakeChatHost` / `fakeRunner` (`test-host.ts`).
A call ends through `Chat.toolEnded`: the session keeps its images (`keepToolImages`; not a read file's:
`toolImagePlace`), the row their files and sizes, never data. `Chat.mcp`: MCP. In a routine's run
`Chat.requestPermission` skips what `ChatAppHost.allowance` says was given, and answers the agent "once".

## Running the project's code

`run_tests`, `list_test_cases` and `run_setup_script` call `Chat.approveProjectCode` first: in Ask first and
Auto-accept edits it asks once after an agent changed files (an ended edit or shell row, a failed edit excepted, or a
file its browser tools saved), per working folder (`FolderWrites`, one per `cwd`): any chat's change there, in any
mode, makes every chat's next run there ask. Allow covers the changes so far; Allow for this chat its own later
ones until the app quits. Auto and Full access never ask.

## Outgoing message

The Outgoing message (GLOSSARY.md) is built by the pure `outgoing.ts` (`outgoingMessage`, `variablesSetNote`,
`resumeNote`); its snapshots (`outgoing.test.ts`) change only when the agent should read new text. `Chat.deliver`
keeps the side effects in order (beforeSend → opening item → markSent → changed → sweep). Notes: what changed
(below), then the session slices' (`SessionSlice.note`); after the words when they start with a command, none with
the CLI's own (`/compact`…). A throw before that item gives the message back: a queued one
goes first again (the error pauses the queue), a direct one rejects, so the composer keeps the draft.

Text others wrote goes fenced (`untrusted`, `src/shared/core/untrusted.ts`): an app item (all but its app's name),
a page's title, element, steps and errors, a download's name and addresses, and those titles in "[Attachment n: …]"
(`MainKind.titleBy`). `UNTRUSTED_RULE` goes once, before the first fence. A fence
enforces nothing, the tools' gating does.

## What the sidebar reads

The chat keeps copies on its meta: `waitingFor` (the first pending request: questions or an app's keys are a question),
`turnStartedAt`, `queued` / `queuePaused` (saved, not bumped). A message sent, the agent asking or stopping moves the
session's `activityAt` (`ChatSessionHost.activity`; a message also unsettles it); streaming and showing a chat never
do. Settling, the 14-day rule and the pull request read at turn end: `Session.setSettled`, `shouldAutoSettle`,
`Session.pullRequestSeen`.

## Retry and branches

- `Chat.retry(itemId)` sends a user message of the transcript again with its own attachments (`deliver`'s `own`: the
  draft's stay), queued while the agent runs.
- "New chat from here" / Edit: `Session.branchChat(source, itemId, 'after' | 'before')` opens a chat tab with the
  items up to the cut (`ChatMeta.branch`: source, name, count, for the dimmed turns and the marker), the source's
  agent, model, permissions and profile, "Name 2" (`branchName`); never its queue, draft or browsers. The agents of
  `EXACT_BRANCH` (Claude Code) fork their conversation at the cut (`forkConversation`, at the turn-end's `agentRef`,
  the agent's id of its last message, `RunnerHost.conversationAt`); a copied `agentRef` is dropped (the fork has new
  ids). Others, or a failed fork, get a hand-over file in the context folder (`handoverFile`, `handover.ts`). The first message
  carries `branchNote` once: files may have changed since.

## What the agent knows

docs/adr/0010: a conversation's start is never rewritten; a change goes with the next message.

- `StoredChat.knowledge` (each field: `host.ts`): `Chat.deliver` tells `briefingChanges(known, now)`, saves, rewrites
  `chat-<slot>.md`. A failed send, or a turn ended with no sign of the agent, puts the former back, its sections
  `unsure`. After a compaction the notes count from `left`. Older chats: `ChatMeta.briefingHash`, else
  `newBriefingNote`.
- Secret values are in no note, `knowledge` or `Chat.context()` (the Context tab; its `context` event says to read it
  again). A new value is told by name (`variablesSetNote`).
- A new process (`needsNewProcess()`) is only for what a process takes: variables, connectors, skills, the app
  repository, the connection. A connector that waits for background work is told once a process has it. `Chat.continueWithVariables`: the turn after the user enters variables (`resumeNote`).

## Agent profiles

What a chat's agent is for: `AgentProfile` (`shared/core/profiles.ts`). Rules in `src/shared/profiles.ts`, settings
actions in `src/main/settings/profiles.ts`.

- None is built in: every profile lives in `Settings.profiles`. A new install starts with
  `STARTER_PROFILES` (the ids `builtin:qa` / `builtin:general` are historical).
  `storedProfiles` seeds them for an old file, never once deleted, and adds a later starter once
  (`Settings.starterProfiles`).
- "No profile" (`NO_PROFILE_ID` = `'none'`) runs the CLI with nothing of ours (less the vendors' own browsers):
  the briefing holds only what the user set up (environment, variables, app source, project instructions; empty when
  none, then no append, prefix or `chat-<slot>.md`), no app MCP servers or `renshi` skills, no `RENSHI_*` variables in
  the Context tab. The app repository stays an extra directory. With no skills or settings tools,
  it never runs the setup session.
- `Settings.defaultProfile` (QA by default, may be `'none'`, as after deleting the default); `resolveProfile`
  falls back to the default, then "No profile". A new chat takes `lastProjectProfile` (the newest chat of the
  project's sessions, "No profile" included, else the default).
- A chat keeps the profile it started with: `Chat.freezeProfile` copies it into `ChatMeta.profileSnapshot` at the first
  message, and `chatProfile` returns that copy, else `ChatMeta.profile` as Settings define it (unset = QA). An edited
  or deleted profile reaches only unstarted chats; `chats.configure { profile }` is refused once started.
- A profile never restricts the app's tools: every chat with one gets all of the app's servers (`chatMcpServers`,
  `hasAppTools`), "No profile" none. A stored `tools` (settings, snapshots) is never read, only written all on for
  older versions (`withLegacyTools`). Servers' tools: `src/main/tools/CLAUDE.md`. A chat switched to "No profile"
  before its first message lets go of its browsers (`Chat.syncProfile`).
- `profiles` and `defaultProfile` are user-only for the agent (they decide its instructions and tools). Telemetry: `'none'`, a starter id or `'custom'` (`profileTelemetry`).

Skills: `src/features/skills/CLAUDE.md`.

## Commands and skills in the "/" menu

`/` at the start of a message (`$` for Codex; `COMMAND_PREFIX`) opens the composer's command menu, fed by
`chats.commands` → `commands.ts`: a disk scan cached 15 s, merged with what a running agent reports (Claude's `supportedCommands()` / `commands_changed`, Copilot's `skills.list()`). The text goes as-is.

- Claude: builtins, `.claude/skills`, `.claude/commands` (user folder, project folders up to the repository root) and
  enabled plugins.
- Codex: skills in `$CODEX_HOME/skills` (incl. `.system`), `~/.agents/skills`, the project's `.agents/skills` /
  `.codex/skills`, enabled plugins (`$name `).
- Copilot: the project's `.github/skills` / `.claude/skills` / `.agents/skills`, `$COPILOT_HOME/skills`,
  `~/.agents/skills` and `installed-plugins/*/*/skills`.
