# Agents

The four agents a chat runs on: Claude Code, Codex, GitHub Copilot CLI and DeepSeek (beta). Each is driven against the
CLI the user installed (never a bundled one), by its vendor's SDK or over the Agent Client Protocol, one `Runner` per
chat. Also their connections, models, logos and pickers.

- The runners, their host, Copilot's session, tool rows, context usage and tokens: `main/CLAUDE.md`.
- The pickers, Settings → Agents and Default models: `renderer/CLAUDE.md`.

## The agents

- `ProviderId` `claude` | `codex` | `copilot` | `deepseek` (core `shared/core/agents.ts`); display names `AGENT_NAMES`,
  all of them in one phrase `agentList()` (UI text never lists them by hand, never says ACP or dsh). Anything
  keyed by agent is a `Record<ProviderId, …>` or an exhaustive `switch`, so a new agent shows up in `pnpm typecheck`.
- SDKs: `@anthropic-ai/claude-agent-sdk`, `@openai/codex-sdk` and `@microsoft/copilot-sdk`, pinned exactly at 2.0.1 (a
  preview: read its installed types); `@agentclientprotocol/sdk` pinned exactly at 2.12.1 for DeepSeek (below).
- Per-agent abilities are sets in `shared/agents.ts` (`FAST_MODE`, `AUTO_MODE`, `SUBAGENT_STOP`, `BACKGROUND_STOP`,
  `ASK_TOOL`, `SKILLS_IN_BRIEFING`, `BETA_AGENTS`, `INSTALL_DOCS`…), never `provider === 'claude'` tests.
- Too old = `ProviderStatus.outdated`: Claude Code below its SDK's `claudeCodeVersion` (`main/tested-versions.ts`,
  read at build), Copilot by protocol (`copilotMismatch`), DeepSeek by its descriptor; `runnablePath` refuses it.
  Newer is not blocked: a failed turn gets a line (`newerThanTestedNote`). `agentVersion`: no process.

## Connections

- Each agent has one `Settings.connections[provider]` (`AgentConnection`: `method`, non-secret `values`, user
  `models`). The catalog is `CONNECTIONS` (`shared/connections.ts`): kind `cli` (the CLI's own login), `api-key` or
  `provider`, with fields and where its models come from. Claude: account, API key, LLM gateway, OpenRouter, Bedrock,
  Vertex AI, Foundry (clouds run the `fable` / `opus` / `sonnet` / `haiku` aliases, pinnable). Codex: sign-in, API key,
  Azure OpenAI, OpenRouter, Groq, Ollama, a custom Responses-API endpoint. Copilot: sign-in only. DeepSeek: sign-in or
  API key.
- Secret fields go to the keychain (`agent-secrets.json`), never settings.json. `main/connections.ts` turns a
  connection into Claude's auth env vars and helper key (`claudeConnection`, which replaces the user's) or Codex's SDK options /
  a `renshi_<id>` model provider (`codexConnection`).
- Model lists follow the connection (`connectionModels`, `modelChoices`). The pickers only list connected agents (plus
  the one in use); with none connected the sidebar shows "Connect Claude Code, Codex, Copilot or DeepSeek" and "New session"
  opens Settings → Agents (`noAgentReady`, `providerUsable`, never an `outdated` agent). A changed connection
  restarts a chat's agent process at its next message (`connectionFingerprint`, resumed).

## Models, efforts and the loadout

- Model and effort are always explicit, never "the CLI's default": `DEFAULT_AGENTS` / `agentDefaults()`
  (`shared/defaults.ts`) fill any empty `Settings.agents` value (normalized on load and update) and any chat saved
  without one.
- The installed agent's own list is the truth (`main/catalog.ts`, contract `agents`): the saved one at once
  (`agent-models.json`, no secret), read again when the agent is first ready, changes (version, executable, connection,
  account) or a picker opens on an hour-old one. A failed read keeps the last good list. `main/catalog/`: the probes,
  `lists.ts` (answers), `saved.ts` (the file, `newSince`).
- Only a `complete` list says a model is gone: on an API key or a cloud Claude Code lists aliases. Codex's bundled list
  is not the account's (`accountCatalog`; `codexModelChoice` replaces a model it lacks). DeepSeek is never asked: its
  chats tell (`noteAgentModels`).
- `shared/models.ts`: the fallback, never marked new; `HIDDEN_EFFORTS`.
- The loadout (`Settings.loadout`, at most `LOADOUT_SIZE` = 5): its first model is the default, so it is always saved
  through the `loadout` action (`loadoutPatch`), which also sets `defaultProvider` and each agent's defaults. A fresh
  install's is Claude + Codex; `normalizeLoadout` builds one for older settings. `startingModel` (blank sessions, new
  chats) is the first loadout model whose agent is ready.

## Permissions

`PermissionMode`: `ask` | `acceptEdits` | `auto` | `bypass` (Ask first / Auto-accept edits / Auto / Full access).
Auto is Claude Code's own mode (its classifier approves or blocks each action, asking only after repeated blocks);
`agentPermission` turns it into `acceptEdits` for agents outside `AUTO_MODE` (new chats, `Chat.configure`, Copilot's
decisions, the menu). Without auto mode for the model or account, Claude Code falls back to its default: the runner
posts a notice once.

## DeepSeek over ACP

- The user's `dsh` (npm `@deepseek-ai/dsh`, `minVersion` 0.2.2-rc.5, on its own `engines` or
  `nodeRange`) driven by the generic `AcpRunner` (`main/acp.ts`). An ACP agent
  is an `AcpAgent` descriptor (`main/acp-agents.ts`; DeepSeek's is `main/deepseek.ts`), started by `acpLaunch`; what it
  can do is read from `initialize` and what it sends, never assumed. A new ACP agent = a `ProviderId`, its entries and
  a descriptor. Pure parts in `main/acp-tools.ts`, tested against `main/testing/fake-acp-agent.mjs`.
- Connections: the sign-in runs on what the CLI holds (`readDeepseekCredential` reads only names in
  `$DSH_HOME/.credentials.yaml`); "Sign in" opens `dsh web`. The API key connection replaces `DEEPSEEK_API_KEY` /
  `DEEPSEEK_BASE_URL` (`deepseekConnectionEnv`). A key saved in DeepSeek wins over ours: the status says so
  (`ProviderStatus.attention`, `ConnectionNotice` in Settings and the onboarding).
- Launch patch (`deepseekPatch`, 0600 in a 0700 `privateFolder` of `agent-keys`, removed once dsh answers `initialize`: its
  URLs carry the chat's token): route, model (a change restarts), the app's skills
  folder ("/name") and the app's servers with `toolCallTimeoutMs` from `APP_SERVER_TIMEOUT_S`. Briefing and `ask_user`
  as Codex (`briefedMessage`). Sandboxed like Codex (`DSH_PERMISSION_MODE`); it asks only to leave the sandbox,
  answered by `decide` with Copilot's rules. Resume = `session/resume`, else `session/load`, else a new session.
- Its `workspace-write` can write other agents' config (`dsh` has no read-only subpaths we know of); only an
  edit it asks for is held to `AGENT_CONFIG_PATHS` (`decide`).
  Its shell never gets `DEEPSEEK_API_KEY`: `dsh` drops every `KEY|PASSWORD|SECRET|TOKEN` name from its children's env,
  session variables included (`scrubbedParentEnv`, read in its source).

## Seams

- `shared/`: the vocabulary (`agents.ts`, `connections.ts`, `models.ts`, `defaults.ts`, `choices.ts`,
  `tool-kinds.ts`) and the types, including `AgentSettings` (the Settings slice it reads) and `AgentAction` (its
  members of core's `SettingsAction`). Core's `Settings` and normalization import its defaults. Statuses, install,
  sign-in and secrets stay on core's `system` / `settings` contracts.
- `main/`: `configureAgents(AgentsHost)` once at startup, `createRunner(provider, host)` per chat, the settings actions
  and the `settings` server's agent tools (`main/CLAUDE.md`); `forkConversation` for the agents of `EXACT_BRANCH`
  (branches: `src/main/chats/CLAUDE.md`).
- Session titles: `Session.adoptTitle` names a new session after its first message's words, then `titleFromMessage`
  (`main/title.ts`) asks the sending agent's quick model (`TITLE_MODELS`), else another usable one's
  (`titleProviders`), for 3–4 words (one turn, no tools, 45 s), kept if the name is unchanged. `TITLE_ASKERS`, none
  for DeepSeek; a failure or a long answer (`cleanTitle`) keeps the words. Never in telemetry.

## Still outside this folder

`src/shared/core/app-servers.ts` (which of the app's MCP servers a profile gets: `chatMcpServers`, core because the
ToolServer gates on it too), `ProviderId` / `PermissionMode` / `ContextUsage` / `TurnUsage` / `AgentItem` (core
`shared/core/agents.ts`), core's `Chat` (the transcript, permissions queue, telemetry and traces of turns), the apps'
connectors (`src/features/apps/main/connector/agent-connectors.ts`), `listCommands` (`src/main/chats/commands.ts`) and
the keychain store (`src/main/shell/secrets.ts`).
