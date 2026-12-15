# Agents (main): the runners

One `Runner` per chat, made by `createRunner(provider, host)`; core's `Chat` is its `RunnerHost` (`runner.ts`). The
runners keep their SDK imports; nothing else of the app reaches them.

## The host seams

- App-wide: `configureAgents(AgentsHost)` at startup (`src/main/index.ts`): app version, `settings()`,
  `onSettingsChange`, `agentEnv`, keychain `secrets`, `keysFolder`, `modelsFile`, `track`, `noteClaudeServers` (the apps keep what
  Claude Code reports of its MCP servers).
- Per chat, `RunnerHost`: reads `session` (`RunnerSession`: id, cwd), `chat` (`RunnerChat`), `profile`, `mcpUrls`;
  asks `env()`, `appRepository()`, `skillsPluginDir()`, `connectors()` (the apps', from core's `chatConnectors`), the
  briefing, the transcript (`upsert`: words, notices, a running call; its end
  `toolEnded`, `toolInBackground`), permissions, questions, background tasks, usage and commands (`setCommands`;
  core's `fromReported` shapes Claude's raw `reportCommands`).
- `settings.ts`: `loadoutPatch`, `fastModePatch`, `agentConnectionPatch`, `userOnlyField`, dispatched by core's
  `applySettingsAction`. `tools.ts`: `registerAgentTools(server, host)` + `AGENT_TOOLS` (spread in place by core's
  `access.ts`, in the `settings` server's tool order): `set_default_models` (only models the connection
  offers), `set_agent_connection` (method + non-secret fields; secrets, URLs, endpoints, Azure resources:
  `userOnlyField`, refused), `set_agent_models` (a gateway's model ids). `status.ts`: statuses, install, sign-in.

## Spawning

The SDKs spawn without a shell, so each runner resolves the npm shim itself: `codex.ts` to `codex.exe`, `claude.ts`
to the shim's target, `copilot-cli.ts` to the platform package's binary, `acp-launch.ts` DeepSeek's on the user's
`node`. An unreadable Claude shim runs through cmd.exe (`spawnable`): a line break in its arguments fails the turn.

## Keys in the agent's shell

- The session's variables reach the agent's shell whatever their name (for its tests): Codex gets
  `ignore_default_excludes`. Ours never do: `codexConfig` excludes `CODEX_API_KEY`, `RENSHI_MODEL_PROVIDER_API_KEY`
  and `MCP_TOKEN_VAR` (the chat's tool token, a `bearer_token_env_var`: `codex exec`'s argv has `bearerUrl`s).
- Claude's API key, gateway and OpenRouter keys reach Claude Code through a flag-tier `apiKeyHelper`, never its env:
  `claudeConnection` returns the key, `writeKeyFile` puts it in `<userData>/agent-keys/<pid>-<random>/claude-key`
  (0700 / 0600) for that process only (removed when it ends; a dead pid's swept at launch), the helper prints it
  (`printFileCommand`: `cat`, cmd's `type` on Windows). A deliberate read of that path stays possible (Claude asks).
- Accepted: Bedrock's and Foundry's keys stay in Claude Code's env (no helper takes a bearer key; only a local auth
  proxy would). Traces redact them (core telemetry).

## Copilot

- `copilot.ts` `CopilotRunner`: one `CopilotClient` + CLI process per chat, always
  `RuntimeConnection.forSpawnedStdio({ path })`, `mode: 'coding-agent'`, `github.useLoggedInUser`. Never the SDK's
  bundled runtime; COPILOT_HOME left alone, no token stored.
- `copilotExecutable` (`copilot-cli.ts`) resolves an npm install to the binary of
  `@github/copilot-<platform>-<arch>`; a leftover `.js` runs with `ELECTRON_RUN_AS_NODE=1`.
- Session: `enableConfigDiscovery` reads the user's `~/.copilot/mcp-config.json`, instructions, skills, plugins and
  the project's `.mcp.json` / `.github/mcp.json` once Copilot trusts the folder; `.vscode/mcp.json` is deliberately not
  read. `mcp.servers` = the profile's app servers (timeouts: qa and settings 900 s) and the apps' connectors;
  `skills.directories` = the `renshi` plugin's; `systemMessage` append = the briefing, again on every resume.
- Turns are `sendAndWait`. Any rejection but our Stop (`copilotTurnFailure`: the turn's signal, not the wording) is
  shown and forgets the process; the next message resumes in a new one. At start the model is checked
  against `listModels()` (a model this account lacks: a notice with its ids); `reasoningEffort` only when supported.
- Permissions like Claude: `approvedWithoutAsking` never approves what a managed policy wants a person to answer;
  then the app's own MCP servers, everything in bypass, reads in the session folder, the app repository (any profile)
  or the `renshi` plugin, in acceptEdits writes in the folder or, with a profile, the app repository, never an agent's
  config (below; any file in `writtenPaths`); a sandbox bypass is asked. Paths count where they really go
  (`containedPath` with `real`). `decide` denies requests between turns, else asks as Bash / Edit / Read / WebFetch /
  `mcp__server__tool`. "Allow for this chat" = `approve-for-session` (this process only, never `approve-permanently`;
  a read is allowed once).
- Status: a short-lived client asks `getAuthStatus()`; a failure reports "Installed". Sign-in only (no BYOK or Entra).

## Agents' config

- A write into `AGENT_CONFIG_PATHS` (core `agent-config-paths.ts`: `.claude`, `.github`, `CLAUDE.md`, `AGENTS.md`… at
  any depth in the folder or the app repository; `writesAgentConfig` resolves links) or the `renshi` plugin
  (`writesInside`) is asked in every mode but Full access, without "Allow for this chat": Claude through a
  `PreToolUse` hook (`claudeConfigGuard`, `'ask'` reaches `canUseTool` in acceptEdits), Copilot in
  `approvedWithoutAsking`, DeepSeek's asked edits in `decide` (`writesConfig`). Claude's hook also asks for a Bash, PowerShell or
  Monitor command that names one (`commandNamesConfig`: by the letters, so reads ask too; running git is not `.git`).
- Codex can't ask: short of Full access it runs in the `renshi` profile (`codexSandbox`: Codex's `:workspace` + the list
  at the folder's top, not deeper, and the plugin read-only, `keysFolder` denied, network on), without `--sandbox` (it would outrank it). DeepSeek:
  `../CLAUDE.md`.

## Claude Code

`claudeCanUseTool` is its permission callback: the app's own tools pass, `AskUserQuestion` goes to the composer's card
in every mode, the rest is asked ("Allow for this chat" = the suggestions with `destination: 'session'`). A stream
that fails after Stop's fallback abort (or `dispose`) ends the turn with no error. `claudeMcpServers` gives each
app server and connector its `timeout` (ms) from the table the others read (`APP_SERVER_TIMEOUT_S`,
`CONNECTOR_TIMEOUT_S`): without one Claude Code drops a silent HTTP call (and the question it asks) after 60 s.

## Tool rows

`tool-rows.ts`, one rule for the SDK agents (ACP's: `toolRow`). Saved transcripts hold these names: they never change.
The app's own servers' tools go by bare name (`record_check`, `browser_click`), any other server's as
`mcp__<server>__<tool>`. Copilot's shell, view, edit and create become `Shell`, `Read`, `Edit`, `Write` with
`file_path`; Codex's are `Shell`, `Edit files`, `Web search`. The kinds those names draw as (`toolKind`,
`SUBAGENT_TOOLS`, `ASK_TOOLS`) are `shared/tool-kinds.ts`, read by the renderer's transcript.

## Context usage and tokens

- Context ring (`RunnerHost.setContextUsage`): Claude adds input + cache + output tokens of each top-level assistant
  message, the window from the result's `modelUsage`, refined by `query.getContextUsage({ detail: 'summary' })`
  (as `/context`). `codex exec` reports only per-turn sums: after each turn `codex-usage.ts` reads the last
  `token_count` event from the thread's rollout file in `$CODEX_HOME/sessions` (`.jsonl` or `.jsonl.zst`).
  Copilot: `session.usage_info`.
- Turn usage (`RunnerHost.addUsage`; input counts cache reads and writes): Claude's result gives running totals (a turn
  = their difference), kept per conversation in `ChatMeta.usageTotals` for a resumed process (`turnShare` in
  `usage.ts`); Codex from `turn.completed`; Copilot sums `assistant.usage` (its `cost` is a premium-request
  multiplier, left out). Core puts them on `agent_turn_ended`.

## Tests

No SDK process or network: each runner's pure parts (permissions, config guard, sandbox, connection, key
file, rows, usage, Codex's rollout reader) and `copilotExecutable` on a fake install.
