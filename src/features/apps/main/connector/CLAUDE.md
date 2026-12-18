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
  (`endPrograms`), with its process group. Listing starts one for that alone; the list is kept till a reset (`steady`).
- A program starts only for `trustedCode` (an installation, a preview once allowed), with the MCP SDK's few variables
  and the entry's `env` (`filledEnv`). Why it did not start: its last stderr error (`lastWords`) through
  `AppsHost.cleanError`, never logged; its answers get `{{NAME}}` back for keys. Its failures are `SourceError`s (the
  source goes on); any other throw resets it.
- `own-source.ts`: `ownSource`, the app's own tools (`tool()` of `@renshi/server`, run in its program:
  `../server/CLAUDE.md`), listed from the build (`appToolListing`); a call is the chat's (`agentCall`): `asks: 'command'`
  asks for the project's code through `ToolCall.approveJob` (Allow: unasked), never per call. `checkedAnswer` keeps only the app's files (`existingAppFile`); `files` and
  `open` reach the chat's row (`ChatApps.answered`, taken by `Chat.ended`; served by `appToolFile`), never the agent.
- `connector.ts`: the sources at work, by holder and server (one down or reset touches no other). Tools are listed at
  install, 6 s after launch (`refreshConnectors`), on a key change and when a vendor's listing is 10 min old, never for a
  server off or missing a key it names (`serverKeys`).
- What is kept: `AppInstallation.connectors` by server name (`AppConnectorState`: tools without schemas, `readOnly` from
  `readOnlyHint`, `addedAt` for "New", `access` per tool, `agents`, `error`, `off`). `connector` is the `default` one again,
  for an older Renshi: read only without `connectors` (`savedConnectors`), always written (`connectorsToSave`).
- `connectorServer` is the proxy the agent talks to (ToolServer route `app/<holder>/<server>/<name>`, checked by
  `connectorRefusal`; any profile but "No profile"). Off tools are not listed; Ask ones go through `ChatApps.approveTool`
  (the AskCard; none in Full access). A server down: one notice (`ChatApps.connectorDown`).
- After a call that worked, `noteCall` tells the window (`AppsHost.connectorUsed`): `wrote` (not `readOnlyHint`: the
  pages refresh) and `links`, the app's items the answer names (`item-links.ts`: 200 KB read, 50 links, by the manifest's
  `pages`). Installations only; never logged.
- A 404 or 405 from the url is `error: 'missing'` (an Odoo before 19.4): no tools, no notice, out of the chats
  (`chatConnectors`); the Tools tab says "No MCP server at this address".
- Access defaults (`defaultAccess`, shared): read-only tools Allow, others Ask, an own tool's `asks` first;
  `connectorSummary` words them ("Reads freely · asks before 30 changes"), `command` tools apart (`toolGroup`).
- Accepted risk: a vendor's writing tool that says `readOnlyHint` runs unasked (the user trusted the vendor).

## Names

`connectorServerName`: the installation's short name and the server's (`release_desk_linear`), or the first alone for
`default` (`linear_globex`). With its longest tool it stays within 55 characters (Copilot cuts at 64), the installation's
part cut to 8 at least; `check_app` names a longer tool (`toolNameMax`). People read "Linear · Release desk" (`ServerNames`).

## Which agent gets which

- `agent-connectors.ts`: an agent's own server to a vendor's service (same host, or the service's word in its name;
  for a url on a site key, `{{ODOO_SITE}}/mcp`, the holder's site's host only, as another client's Odoo may be named
  "odoo"; an own server with no url, a stdio `mcp-remote`, is then not found), read from files when asked, nothing
  started: Claude Code's `~/.claude.json` (`mcpServers`, and the claude.ai connectors in `claudeAiMcpEverConnected` minus
  `~/.claude/mcp-needs-auth-cache.json`), corrected by what each chat's process reports (`noteClaudeServers` →
  `agent-mcp-servers.json` in userData); Codex's `config.toml`; Copilot's `mcp-config.json`.
- `agentFileServers` (the servers an agent's files name) and `chatApps` (the apps' servers, their state) feed the list of
  a chat's MCP servers (`src/features/mcp-servers/CLAUDE.md`). `env`: what the agent runs with, as Settings can move its files.
- `connectorUse`, per server: an agent without its own uses the app's; with one, the user's pick (`app.connector.agent`),
  its own by default. `chatConnectors` gives each runner the servers, the agent's own duplicate off in that process
  only (Claude `disallowedTools`, Codex `enabled=false`, Copilot `tools: []`).
- The briefing's Other tools names each server, with its `about` quoted as the app's words (`connectorBriefing`; an own
  server's as "the tools of" the app, `inApp`). `always` loads its tools up front: Claude `alwaysLoad`, Copilot
  `deferTools: 'never'`; Codex (one switch, for every server) and DeepSeek have none per server. While an
  app is built, its preview's servers go only to that session's chats, each once check_app listed it
  (`ChatConnector.building`; the briefing: only to try what the user asked; the ToolServer refuses other sessions). Told with their next message (`ChatApps.toolsChanged`: their Context tabs).

## Pages

- MCP Apps, SEP-1865: a vendor's or a package's `Client` says it shows them (`CONNECTOR_CAPABILITIES`). A tool its server
  reserves for its page (`_meta.ui.visibility` without `model`) is never offered to the agent, nor run for it; tools and
  results keep their `_meta`. `callConnectorTool` is the one call path, the agent's and a page's: a server off or a tool
  Off refused, Ask asked (the card names the page), as `forAgent` / `forPage` allow. `ToolSource.read` gives a `ui://`
  page: a package's from the session's program; the app's own tools have none (its own pages show them).
- `connector-pages.ts`: `ConnectorPages`, each chat's (`ChatApps.pages`), gives features/interactive-results the pages,
  `ui://` reads and the page's calls, per server. The proxy notes the agent's every call (`called`) and its answer; a row
  takes it by the id the agent sent (`CALL_ID_META`: Claude Code, Copilot), else by server, tool and arguments (Codex,
  DeepSeek): the first running row of them at the call, the first call left at the row's end. `pnpm check:agents` proves each.
- SDK 1.6, an own tool's `page` (`toolPage`): `ConnectorPages.page` gives `{ server, app }`, the app's frame draws the call
  in the chat (`AppResult`) with what `run` gave (`ToolCall.forPage`). `visibility` is `_meta.ui.visibility`
  (`forAgent`; the child checks too). `asks: 'always'` asks each call, in Full access too, never "for this chat".
  `ToolContext.asked`: a card answered for that call (no earlier Allow for this chat or routine's). An
  `untrusted` answer is fenced (`withUntrustedRule`), as when the listing failed. `ChatApps.contextNote`: the
  pages' `chat.setContext` for the next message (5 newest calls, "as of" their time, fenced); only those told,
  put back if it failed.
