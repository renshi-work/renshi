# MCP servers

The list of a chat's MCP servers, opened from an icon in the message box: Renshi's own (Browser, Renshi tools,
Settings), the installed apps' servers and the user's own. Each row says how its server is and leads to the place
where it is set up or fixed. Nothing is configured in the list.

## Rules

- A status is only what Renshi or the agent knows, else the row is bare (`unknown`). Renshi's own servers and the
  apps' are connected once the agent asked the ToolServer for their tools (`toolsListed`): true on every agent.
  Codex's own servers read "Used" or "Failed" after a call, never connected (`codexCallSays`: a refused or cancelled call says nothing); DeepSeek's are not seen (`unseen`).
- `mcpRows` (`main/rows.ts`) is the only place that builds what the window gets, from named fields. An address is cut to
  its host, a command to its name, an error goes through `cleanError`. Never send a `ReportedServer`, log one or put one
  in telemetry. A path outside the session's folder stays in main: `open` takes a row's id and finds the file again.
- `cleanError` (`main/scrub.ts`) reads 2,000 characters at most, as the text is a stranger's, and hides the chat's secrets
  and that server's own values, its files' included (`fileSecrets`). A setting word (`LOG_LEVEL=error`) stays readable
  unless a secret's name, a login or `Bearer` announces it. Values are looked for as text, escapes (`%40`, `\u0040`)
  read, never made into a RegExp: one that is too large throws with all of them in its message.
- What a call throws reaches the window as a fixed message, unless it is a `PlainError` (`main/handlers.ts`); the log
  gets its class and place (`logUnexpected`), never its words.
- The vendors' own browsers, which Renshi turns off (`src/features/agents/main/CLAUDE.md`), are not listed: `codex mcp list` runs
  with the same plugins off, `copilotReported` drops them, but keeps a server of the user's own that had to go with them.
- The agents' files are read, never written. Claude Code's `toggleMcpServer` is never called: it is saved for the repository.

## Pieces

- The runners report (`RunnerHost.setMcpServers`: a list, `'unknown'` for a process that cannot say, `null` for none):
  `src/features/agents/main/runner.ts` `ReportedServer`, `claude-mcp.ts`, `codex-mcp.ts`.
- `main/chat-mcp-servers.ts` `ChatMcpServers`: one per chat (`Chat.mcp`), in memory for the life of the agent's
  process. `main/config.ts`: the names in the files before an agent runs, the file of a server, the digest of the
  servers' part of the files.
- `chatApps` (apps feature): the installed apps' servers, and the agent's own server to the same service. One of an app's
  several has the app's name in grey (`McpServerRow.app`); one of an app that comes with Renshi says so (`where`).
- The order: problems, the apps (an app's servers together, in its order), the user's own by name, Renshi's. A server not
  used goes right after the one used instead, unless its app has several.
- `renderer/`: `McpServersButton` (the icon; its dot is for a problem not seen yet), `McpServerList`, `McpServerCard`,
  and `view.ts`, the pure part: order, words, what a row's click does, the card's place. Opening the list only reads, and never starts an agent again;
  "Check again", and the window getting the focus while the list is open, reconnect what the agent says is not connected.
- `seen.ts`: the problems seen, shared by every chat. `noteServers` runs when a chat's list changes or opens, never when
  the store does: the same server can work in one chat and not in another, and they would undo each other for ever.
- The event `changed` carries no list: the window asks again (`list`).

## Starting the agent again

`needsRestart` at the next message: a check found that the agent is to use another connector (the user signed in to their
own Linear: the app's reads "Not used" at once), claude.ai was opened from the list, or the files' servers changed
since the start (Claude Code and Copilot read them once). Only a check that reconnects compares connectors, in its chat:
what Claude Code reports is kept in one file for the whole computer.

None of these ends the chat's background work (a dev server): `needsRestart` waits for it, and the agent is told
of a connector a check chose once a process has it (`Chat.news`). Nothing else
waits: an app installed, changed or removed starts the agent again at the next message.

## Signing in

The agent gives the address, the browser opens it, http(s) only: Claude Code's `mcpAuthenticate` (not in the SDK's types:
`claudeSignInUrl`, with a test that fails when an update drops it), `codex mcp login --no-browser` with its input kept
open, Copilot's `mcp.oauth.login`. If Claude's call goes, `claude mcp login <name>` in a hidden pseudo-terminal was
tested and works. Try sign-ins only with a throwaway home and no session bus: Codex writes to the keyring.

A reconnect while the user signs in breaks nothing (tried on Claude Code 2.1.347 and a fake OAuth server, also during
its token exchange), so the pending server is reconnected like the others.

## Tests

Node only. `rows.test.ts` and `scrub.test.ts` plant secrets: a new field of a row needs a planted one there.
