# App connectors

The vendor's own MCP server (manifest `mcp`: `AppConnectorDef`, url + headers with `{{KEY}}`; Linear's is
`https://mcp.linear.app/mcp` with `Bearer {{LINEAR_API_KEY}}`), given to the agents as the holder's connector.

- `connector.ts`: one MCP `Client` per holder, in main, its headers' keys filled there under the keys' host rule
  (`filledRequest`, `../keys/CLAUDE.md`): they never leave main. Tools are listed at install (`createInstallation`
  waits for it), 6 s after launch (`refreshConnectors`), on a key change and when a listing is over 10 min old; kept
  as `AppInstallation.connector` (`AppConnectorState`: tools without schemas, `readOnly` from `readOnlyHint`, `addedAt`
  for "New", `access` per tool, `agents`, `error`). A connection that ends after a reset is closed and made again.
- `connectorServer` is the proxy the agent talks to (a ToolServer route checked by `connectorRefusal`; any profile but
  "No profile"). Off tools are not listed; Ask tools go through `ChatApps.approveTool` (the AskCard; "Allow for this
  chat" = that tool for that chat; nothing asked in Full access). A connector down gives one notice
  (`ChatApps.connectorDown`).
- After a call that worked, `noteCall` tells the window (`AppsHost.connectorUsed`): `wrote` (the tool is not
  `readOnlyHint`: the installation's pages refresh) and `links`, the app's items the answer names (`item-links.ts`: 200 KB
  read, 50 links, matched by the manifest's `pages`). Installations only, after the answer left; never logged.
- A 404 or 405 from the url is `error: 'missing'` (no MCP server there: an Odoo before 19.4): no tools, no notice, left
  out of the chats (`chatConnectors`); the Connector tab says "No MCP server at this address". Listed again at launch,
  on a key change and with Try again.
- Access defaults (`defaultAccess`, shared): read-only tools Allow, others Ask; `connectorSummary` words them ("Reads
  freely · asks before 30 changes").
- Accepted risk: a vendor whose writing tool says `readOnlyHint` gets it run unasked. The user trusted the vendor at
  Install, and Ask by default would change the apps experience.
- `agent-connectors.ts`: an agent's own connector to the same service (same host, or the service's word in its name;
  for a url on a site key, `{{ODOO_SITE}}/mcp`, the holder's site's host only, as another client's Odoo may be named
  "odoo"; an own server with no url, a stdio `mcp-remote`, is then not found), read from files when asked, nothing started: Claude Code's `~/.claude.json` (`mcpServers`, and the claude.ai
  connectors in `claudeAiMcpEverConnected` minus `~/.claude/mcp-needs-auth-cache.json`), corrected by what each chat's
  process reports (`noteClaudeServers` → `agent-mcp-servers.json` in userData); Codex's `config.toml`; Copilot's
  `mcp-config.json`.
- `agentFileServers` (the servers an agent's files name) and `chatApps` (a chat's apps and their state) feed the list of
  a chat's MCP servers (`src/features/mcp-servers/CLAUDE.md`). `env`: what the agent runs with, as Settings can move its files.
- `connectorUse`: an agent without its own uses the app's; with one, the user's pick (`app.connector.agent`), its own by
  default. `chatConnectors` gives each runner the servers, named after the installation (`connectorServerName`:
  "Linear · Globex" → `linear_globex`, so rows read like any MCP call), and turns the agent's own duplicate off in
  that process only (Claude `disallowedTools`, Codex `enabled=false`, Copilot `tools: []`).
- The briefing's Other tools names each connector (`connectorBriefing`). While an app is built, its preview's connector
  goes only to that session's chats (`ChatConnector.building`; the briefing says to use it only to try what the user
  asked; the ToolServer refuses it to other sessions). The session's agents are told of a connector
  listed for the first time with their next message (`ChatApps.toolsChanged` updates their Context tabs).
- Pages (MCP Apps, SEP-1865): the `Client` says it shows them (`CONNECTOR_CAPABILITIES`). A tool its server reserves for
  its page (`_meta.ui.visibility` without `model`) is never offered to the agent, nor run for it; tools and results keep
  their `_meta`. `callConnectorTool` is the one call path, the agent's and a page's: Off refused, Ask asked (the card
  names the page), as `forAgent` / `forPage` allow.
- `connector-pages.ts`: `ConnectorPages`, each chat's (`ChatApps.pages`), gives features/interactive-results the pages,
  `ui://` reads and the page's calls. The proxy notes each call of the agent (`called`) and its answer; a row takes it
  by the id the agent sent (`CALL_ID_META`: Claude Code, Copilot), else by server, tool and arguments (Codex, DeepSeek):
  the first running row of them at the call, the first call left at the row's end. `pnpm check:agents` proves each.
