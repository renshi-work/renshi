# The agents' model lists

`../catalog.ts` keeps each agent's list (`agentCatalogs()`, in memory, never waits) and reads it from the installed agent.

- The saved list (`agent-models.json`, no secret; `saved.ts`) shows at once. It is read again when the agent is first
  ready, when its version, executable, connection or account changes, and when a picker opens on an hour-old one.
- A failed or empty read keeps the last good list and sets `failed`. An answer for a connection changed meanwhile is dropped.
- `probes.ts` asks: Claude Code by a query that never sends a message (no token), Codex by its app-server's
  `model/list` (its own picker's list, every page) and `configRequirements/read` (Full access off by policy), else
  `codex debug models` on a Codex without it, Copilot by `listModels`. A probe throws in the CLI's words. DeepSeek is never asked (it would save a session): its chats tell (`noteAgentModels`).
- `lists.ts` reads the answers (pure) in the agent's own words: names untouched (the id when it gives none),
  descriptions, effort level names and descriptions (`effortOptions`), Codex's Fast tier (`fastOption`), every level it
  lists (Codex's `ultra` too), the model it runs by default (`defaultModel`). Copilot's levels only when listed. On an
  API key or a cloud Claude Code lists aliases only: not `complete`. Codex's bundled list is not the account's
  (`accountCatalog`); `codexModelChoice` replaces a model the account lacks.
- `saved.ts` `FORMAT` 2 keeps those words; format 1 is still read.
- `newSince`: in this live list, not in the last one of the same connection.
- Import from `../catalog`, never `./probes`, which imports the runners.
