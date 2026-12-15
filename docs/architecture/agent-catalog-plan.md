# Agents' models, options and CLI versions: the plan

Covers DUC-1361 (pickers offer only what the agent and model support) and DUC-1445 (survive CLI updates and new
models). Investigated 2026-12-15 on macOS with Claude Code 2.1.346 and 2.1.311 and Codex 0.175.0, both signed in.
Copilot and DeepSeek were read in source only: neither CLI was installed.

## Decision

The installed CLI's own model list is the source of truth. The lists in `shared/models.ts` become a fallback for the
first launch and for when a CLI cannot answer. A new model then shows up without a Renshi release; some still need the
user to update the CLI.

We do not add models from a remote list of our own. T3 Code did: its list offered GPT-6.3 Astra to a Codex that did not
know it, and the chats compacted in a loop until users' quotas were gone (pingdotgg/t3code#53949).

Agreed on 2026-12-15:

- Codex offers Sandboxed and Full access for now. Auto, then a real Ask first, are later tickets.
- Codex gets Fast, off by default, because it uses more of the user's plan.
- A Claude Code older than the SDK's bundled version is blocked until it is updated.
- A choice the new model cannot keep is told by a toast (the app's own, bottom right), never by a note in the picker.
- A model is marked New for a week when it appears in an agent's list. The agents give no release dates, so "appears"
  means: in this live list, not in the previous live one of the same agent and connection, and not shipped with Renshi.
- One default permission setting, with a line saying what each connected agent runs with it.
- Fast is set per loadout model. It replaces the "Claude Code fast mode" setting, which is read once to fill it.

## What each CLI reports

| | Claude Code | Codex | Copilot | DeepSeek |
|---|---|---|---|---|
| Call | SDK `initializationResult()`, no prompt | app-server `model/list`, else `codex debug models` | SDK `listModels()` | ACP `session/new` options |
| Time | about 0.1 s | 0.05 s cached, about 1 s refreshed | not measured | not measured |
| Efforts per model | yes | yes, with default | yes, with default | for the selected model only |
| Fast per model | yes (wrong for Opus 4.8) | yes (`service_tiers`) | no, separate `-fast` ids | no |
| Auto mode per model | yes | no | no | no |
| Evidence | run | run | source, signed out | source |

- **Claude Code:** launch the probe with `settingSources: ['user']`, `strictMcpConfig: true` and
  `settings: { disableAllHooks: true }`. Without `strictMcpConfig` it connects the user's MCP servers and takes 5 s.
  Key models by `resolvedModel` (the list uses aliases). API-key and cloud connections list aliases only, so their list
  is partial and is merged with the fallback.
- **Codex:** offline with no cache, `debug models` prints its bundled list and exits 0. A list equal to
  `debug models --bundled` says nothing about the account. Custom providers also get that list: ignore it there.
- **Copilot:** hide `auto` and the models a policy disables.
- **DeepSeek:** asking creates a saved session, so keep what real chats return rather than probing.

## The catalog

- `main/catalog.ts`: one probe per agent, giving `{ models, source: 'live' | 'saved' | 'fallback', complete }`, each
  model with `id`, `label`, `efforts`, `defaultEffort`, `fast`, `auto`. Saved to disk by executable, CLI version and
  connection. It uses `agentEnv`, as the chats do.
- It is its own contract with a `catalogsChanged` event, not part of `ProviderStatus`, which gates startup. The saved list shows
  at once and refreshes in the background: at launch, when the CLI's version or connection changes, and when a picker
  opens on a list over an hour old.
- A failed or empty probe keeps the last good list. Only a `live` and `complete` list may say a model is gone.
- Saved settings and chats are never rewritten by a catalog. Values are fitted when the user picks and when a chat starts.
- `shared/capabilities.ts` holds the pure part: look up a model, fit effort, fast and permission. A model nobody
  describes (typed by the user, a gateway's) gets an explicit "unknown": low, medium, high, no Fast.

## The pickers (DUC-1361)

- Effort lists the model's levels and is hidden when it has none. Changing model keeps the effort if it fits, else
  the closest lower level, else the model's default.
- Fast shows only on models that have it and turns off otherwise. It applies to Codex too.
- Auto shows only where the agent and model have it.
- Codex has Sandboxed and Full access. A saved Ask first, Auto-accept edits or Auto runs as Sandboxed. The saved
  value stays, so going back to Claude Code restores it.
- DeepSeek's first two modes are almost the same: also Sandboxed and Full access.
- Codex's `ultra` stays hidden until its delegated work shows in the transcript.
- The loadout, Default models, new sessions and `set_default_models` use the same functions.
- Claude Code takes model, effort, Fast and permissions on its running process (`applyFlagSettings`, tried on 2.1.346),
  so background work goes on. A refused change starts a new process.

## CLI versions

- **Too old: blocked, with Update** (what DeepSeek already does). Claude's minimum is `claudeCodeVersion` in the SDK's
  `package.json`, read at build time so it moves with the SDK. Copilot's is the SDK's protocol check.
- **Too new: never blocked.** When a turn fails on a CLI newer than the one we tested, the error says so.
- **Noticing first:** a nightly CI job installs the latest CLIs and runs the runners against a mock model server:
  start, list models, one turn, one tool call, one refused tool. A failure opens a Linear ticket.
- **Telemetry:** `agent_turn_ended` gains the CLI version and a fixed error category.
  No message text. Unknown event types are listed by the nightly check, not counted in the app.

## Bugs found on the way

1. Claude Code 2.1.311 (this Mac's Homebrew copy) fails at the first message: `mcpServersDelivery: 'initialize'`
   needs a newer CLI. Settings → Agents shows it as fine.
2. Codex: a dropped connection that recovers still ends the turn as an error (`runTurn` keeps the retry's message).
3. Codex: offline, a chat can be moved to another model and told the account lacks its own.
4. Copilot: a CLI with another protocol version shows "Installed", then fails at the first message.
5. DeepSeek: `minNode` 24.9 is out of date for `dsh` 0.3.0-rc.2 (`^24.22.3 || >=26.13.1`).
6. `modelLabel` ignores the agent, so a Copilot model can show Codex's label.

## Tickets, in order

1. **Old CLIs say "Update" instead of failing** (bugs 1, 4, 5).
2. **Codex: recovered connections and offline launches** (bugs 2, 3).
3. **The catalog, read from the CLIs** (bug 6).
4. **DUC-1361: the pickers on the catalog.** Needs 3.
5. **Nightly check against the latest CLIs, and the telemetry.**
6. **Copilot and DeepSeek checked on signed-in CLIs.**
7. Later: Codex "Auto" (its `auto_review` reviewer works with `codex exec`), then a real "Ask first" through
   `codex app-server`, which means replacing the Codex SDK runner.
