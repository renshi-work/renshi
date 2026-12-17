# The apps' MCP servers

An app's manifest names its servers (`mcp`: `AppServerDef` by name; `{ "url": … }` alone is `default`), given to the
agents for the holder: a vendor's (`AppConnectorDef`, url + headers with `{{KEY}}`; Linear's is
`https://mcp.linear.app/mcp` with `Bearer {{LINEAR_API_KEY}}`), the app's own `tools`, an npm `package`.
`runningServers` (shared) says which of them run; `openSource` opens each kind's source.

- `tool-source.ts`: `ToolSource` is where a server's tools come from (`list`, `call`, `close`), opened per holder and
  server; `call` is told the session and chat (`ToolCall`), which an app never names. It answers in MCP's form, or with an
  `AgentAnswer` that `toolResult` turns into text and pictures (`files` and `open` go to the person: `own-source.ts`).
  `remoteSource`: one MCP `Client`, in main, its headers' keys filled there under the keys' host rule (`filledRequest`,
  `../keys/CLAUDE.md`): they never leave main.
- `package-source.ts`: `packageSource`, a package's program (`program.ts`: its `bin`, run by Renshi's own Node over stdio, from
  the installed `dependencies`). One per session that calls it, in the holder's `files/`; ended with the session
  (`endSessionServers`), 5 minutes after its last call, by `resetConnector` (awaited before an uninstall deletes), at quit
  (`endPrograms`), with what it started (its process group). Listing starts one for that alone; the list is kept until a
  reset (`steady`), as listing again would end the sessions' programs.
- A program starts only for `trustedCode`: an installation (`renshi.system` not false), a preview once allowed. It gets the
  MCP SDK's few variables and the entry's `env` (`filledEnv`). Why it did not start is its last error on stderr
  (`lastWords`) through `AppsHost.cleanError` (the chat list's), never logged; its answers have their keys put back as `{{NAME}}`. Its failures are
  `SourceError`s: the source goes on, for the other sessions too; any other throw resets it.
- `own-source.ts`: `ownSource`, the app's own tools (`tools`, written with `tool()` of `@renshi/server`, run in its program:
  `../server/CLAUDE.md`). Listed from the build (`appToolListing`), so a chat that starts starts nothing; a call is the
  chat's (`agentCall`): `asks: 'command'` asks for the project's code through `ToolCall.approveJob` (Allow: unasked on
  the session's environment), never per call. `checkedAnswer` keeps only the app's files (`existingAppFile`); `files` and
  `open` reach the chat's row (`ChatApps.answered`, taken by `Chat.ended`; served by `appToolFile`), never the agent.
- `connector.ts`: the sources at work, by holder and server, so one that is down or reset touches no other. Tools are
  listed at install (`createInstallation` waits for it), 6 s after launch (`refreshConnectors`), on a key change and when a
  vendor's listing is over 10 min old, never for a server turned off or lacking a key it names (`serverKeys`).
- What is kept: `AppInstallation.connectors` by server name (`AppConnectorState`: tools without schemas, `readOnly` from
  `readOnlyHint`, `addedAt` for "New", `access` per tool, `agents`, `error`, `off`). `connector` is the `default` one again,
  for an older Renshi: read only without `connectors` (`savedConnectors`), always written (`connectorsToSave`).
- `connectorServer` is the proxy the agent talks to (ToolServer route `app/<holder>/<server>/<name>`, checked by
  `connectorRefusal`; any profile but "No profile"). Off tools are not listed; Ask tools go through
  `ChatApps.approveTool` (the AskCard; "Allow for this chat" = that tool for that chat; nothing asked in Full access). A
  server down gives one notice (`ChatApps.connectorDown`).
- After a call that worked, `noteCall` tells the window (`AppsHost.connectorUsed`): `wrote` (the tool is not
  `readOnlyHint`: the installation's pages refresh) and `links`, the app's items the answer names (`item-links.ts`: 200 KB
  read, 50 links, matched by the manifest's `pages`). Installations only, after the answer left; never logged.
- A 404 or 405 from the url is `error: 'missing'` (no MCP server there: an Odoo before 19.4): no tools, no notice, left
  out of the chats (`chatConnectors`); the Tools tab says "No MCP server at this address".
- Access defaults (`defaultAccess`, shared): read-only tools Allow, others Ask, an own tool's `asks` first (`never` Allow);
  `connectorSummary` words them ("Reads freely · asks before 30 changes"), `command` tools apart (`toolGroup`).
- Accepted risk: a vendor whose writing tool says `readOnlyHint` gets it run unasked. The user trusted the vendor at
  Install, and Ask by default would change the apps experience.

## Names

`connectorServerName`: the installation's short name and the server's (`release_desk_linear`), or the first alone for
`default` ("Linear · Globex" → `linear_globex`). With its longest tool it stays within 55 characters (Copilot cuts at 64):
the installation's part is cut, to 8 characters at least. A tool longer than what is left (`toolNameMax`) is named by
`check_app`. People read "Linear · Release desk" (`ServerNames`).

## Which agent gets which

- `agent-connectors.ts`: an agent's own server to a vendor's service (same host, or the service's word in its name;
  for a url on a site key, `{{ODOO_SITE}}/mcp`, the holder's site's host only, as another client's Odoo may be named
  "odoo"; an own server with no url, a stdio `mcp-remote`, is then not found), read from files when asked, nothing
  started: Claude Code's `~/.claude.json` (`mcpServers`, and the claude.ai connectors in `claudeAiMcpEverConnected` minus
  `~/.claude/mcp-needs-auth-cache.json`), corrected by what each chat's process reports (`noteClaudeServers` →
  `agent-mcp-servers.json` in userData); Codex's `config.toml`; Copilot's `mcp-config.json`.
- `agentFileServers` (the servers an agent's files name) and `chatApps` (the apps' servers and their state) feed the list of
  a chat's MCP servers (`src/features/mcp-servers/CLAUDE.md`). `env`: what the agent runs with, as Settings can move its files.
- `connectorUse`, per server: an agent without its own uses the app's; with one, the user's pick (`app.connector.agent`),
  its own by default. `chatConnectors` gives each runner the servers and turns the agent's own duplicate off in that process
  only (Claude `disallowedTools`, Codex `enabled=false`, Copilot `tools: []`).
- The briefing's Other tools names each server, with its `about` quoted as the app's words (`connectorBriefing`; an own
  server's as "the tools of" the app, `inApp`). `always` loads its tools up front: Claude `alwaysLoad`, Copilot
  `deferTools: 'never'`; Codex (one switch, for every server) and DeepSeek have none per server. While an
  app is built, its preview's servers go only to that session's chats, each once check_app listed it
  (`ChatConnector.building`; the briefing says to use it only to try what the user asked; the ToolServer refuses it to
  other sessions). They are told with their next message (`ChatApps.toolsChanged` updates their Context tabs).

## Pages

- MCP Apps, SEP-1865: a vendor's or a package's `Client` says it shows them (`CONNECTOR_CAPABILITIES`). A tool its server
  reserves for its page (`_meta.ui.visibility` without `model`) is never offered to the agent, nor run for it; tools and
  results keep their `_meta`. `callConnectorTool` is the one call path, the agent's and a page's: a server off or a tool
  Off refused, Ask asked (the card names the page), as `forAgent` / `forPage` allow. `ToolSource.read` gives a `ui://`
  page: a package's from the session's program; the app's own tools have none (the app shows them in its own pages).
- `connector-pages.ts`: `ConnectorPages`, each chat's (`ChatApps.pages`), gives features/interactive-results the pages,
  `ui://` reads and the page's calls, per server. The proxy notes each call of the agent (`called`) and its answer; a row
  takes it by the id the agent sent (`CALL_ID_META`: Claude Code, Copilot), else by server, tool and arguments (Codex,
  DeepSeek): the first running row of them at the call, the first call left at the row's end. `pnpm check:agents` proves each.
