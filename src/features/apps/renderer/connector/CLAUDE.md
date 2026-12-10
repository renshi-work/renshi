# The Connector tab

How connectors work is `main/connector/CLAUDE.md`. On the app's page (target `tab:connector`) and in a preview:

- `AppConnectorAgents`: one row per agent set up, toggle Its own | This app's ("Its own" disabled when the agent has
  none; the "i" compares them). Only one line when no agent uses the app's connector.
- `AppConnectorTools`: the summary line, or what is wrong + Try again; Read-only folded, then Write and delete;
  `ConnectorAccessSelect` (Allow / Ask / Off) per tool and per group; a search from 12 tools.
