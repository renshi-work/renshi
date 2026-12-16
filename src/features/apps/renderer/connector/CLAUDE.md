# The Tools tab

How the servers work is `main/connector/CLAUDE.md`. `AppToolsTab`, on the app's page (target `tab:tools`) and in a preview:

- One card per server that runs. An app with several has each under its name and where it is (`serverPlace`), with a
  switch that turns it off for the agents; its tools keep their choices.
- In a card: "Off for your agents", or "Add a … to connect" when a key the server names is missing, else
  `AppConnectorTools`: the summary line, or what is wrong + Try again; Read-only folded, then Write and delete;
  `ConnectorAccessSelect` (Allow / Ask / Off) per tool and per group; a search from 12 tools.
- `AppConnectorAgents`, the last line of a vendor's card on the app's page: which server each agent uses, and unfolded a
  toggle Its own | This one for an agent that has its own.
- The tab was called Connector: `connector` is still read as a saved tab and as a target.
