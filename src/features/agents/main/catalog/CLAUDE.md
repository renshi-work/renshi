# The agents' model lists

`../catalog.ts` keeps each agent's list (`agentCatalogs()`, in memory, never waits) and reads it from the installed agent.

- An agent's list is `loading` until it answers in this run, then `live` (a re-read keeps it, `refreshing`). It is read
  when the agent is first ready, when its version, executable, connection or account changes, and when a picker opens
  on an hour-old one. A connection whose models the agent does not know is `live` and empty (its own list is used).
- A failed or empty read empties the list: `failed`, `error` the CLI's words (300 characters, memory and window only;
  logs keep `errorKind`). An answer for a connection changed meanwhile is dropped.
- The saved list (`agent-models.json`, no secret; `saved.ts`) is not offered: its models are `remembered` (names and
  options of a model in use) and the last list for "New". Except for an agent never asked (DeepSeek): its connection's
  saved list is `live`, never `complete` (no model called gone), until a chat tells; none saved: `live` and empty.
- `probes.ts` asks: Claude Code by a query that never sends a message (no token), Codex by its app-server's
  `model/list` (its own picker's list, every page) and `configRequirements/read` (Full access off by policy), else
  `codex debug models` on a Codex without it, Copilot by `listModels`. A probe throws in the CLI's words. DeepSeek is never asked (it would save a session): its chats tell (`noteAgentModels`).
- `lists.ts` reads the answers (pure) in the agent's own words: names untouched (the id when it gives none),
  descriptions, effort level names and descriptions (`effortOptions`), Codex's Fast tier (`fastOption`), every level it
  lists (Codex's `ultra` too), the model it runs by default (`defaultModel`). Copilot's levels only when listed. On an
  API key or a cloud Claude Code lists aliases only: not `complete`. Codex's bundled list is not the account's
  (`accountCatalog`); `codexModelChoice` replaces a model the account lacks.
- `saved.ts` `FORMAT` 2 keeps those words; format 1 is still read.
- A model no list describes (a gateway's, a deployment, a typed id) is offered, shown and sent no effort or Fast
  (`launchOptions`); what was saved stays for the next model. A chat on one waits while its agent's list loads (`awaitCatalog`). A turn
  that cannot read the CLI's default logs no words of it (`Chat`'s `ModelsUnread`).
- `newSince`: in this live list, not in the last one of the same connection.
- Import from `../catalog`, never `./probes`, which imports the runners.
