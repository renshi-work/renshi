# The Tools tab

How the servers work is `main/connector/CLAUDE.md`. `AppToolsTab`, on the app's page (target `tab:tools`) and in a preview:

- One card per server that runs. An app with several has each under its name and where it is (`serverPlace`), with a
  switch that turns it off for the agents; its tools keep their choices.
- In a card: "Off for your agents", or "Add a … to connect" when a key the server names is missing (unless the server was found missing), else
  `AppConnectorTools`: the summary line, or what is wrong + Try again; Read-only folded, then Write and delete, then
  an app's own tools that say `asks: 'command'`, Run the project's code (`toolGroup`), where Ask is the commands' (once
  after an agent changed files) and Allow runs them unasked; `ConnectorAccessSelect` (Allow / Ask / Off) per tool and
  per group; a search from 12 tools.
- An app's own tools standing in for a vendor's server (`insteadOf`) that is given: "Not used while Odoo's MCP server is
  connected" as their first line (`standingAside`), their tools and choices still there; in use, their summary.
- `AppConnectorAgents`, the last line of a vendor's card on the app's page: which server each agent uses, and unfolded a
  toggle Its own | This one for an agent that has its own.
- The tab was called Connector: `connector` is still read as a saved tab and as a target.

`AppToolAnswer`, under a chat's opened row of an agent's call of an app's own tool (`ToolItem.app`): the files the tool
gave the person (pictures and videos small, served by `appToolFile`, others named) and its button (`showAppPage`: the
view's pill in the session moves to the page, else an item's tab opens).

`AppResult` (SDK 1.6), in core's `ResultFrames` for an installed app's own tool that names a `page`: Renshi's header and
border ("Mail · Draft replies": the tool's title, what was asked on hover, the page's `setTitle` after it; or the turn's
tabs), the tool answer's button at its end once the call ended ("Open in Mail", `AgentAnswer.open`, an installation's
only), then the app's page embedded in its own frame (`AppHostProps.result`), up to `APP_RESULT_MAX_HEIGHT` tall, its saved height kept. Only those near the visible area
run, `LIVE_RESULTS` a chat (`live-results.ts`); the others wait with Show. An app gone or a route not found: the call's row.
