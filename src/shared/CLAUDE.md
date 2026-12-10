# Shared core

Code both processes (and the preload) import. Three layers, from the bottom:

- `core/`: core types (ids, agents, transcript, sessions, context, projects, profiles, workspace, telemetry…) and the
  core helpers that need nothing but `core/` (environments, HTTP sign-in, app variables, session files, settings links,
  shortcuts, workspace tabs, mentions, messages, links, platform, errors, `NO_PROFILE`, `chatMcpServers`,
  `AGENT_CONFIG_PATHS`, `untrusted`). A feature may import any of it.
- The composition files, which list every feature and which features never import (ESLint `COMPOSITION`):
  `attachables/` (the `Attachable` union and `SHARED_KINDS`), `app-settings.ts` (`Settings`, `SettingsAction`),
  `contracts.ts` (`CONTRACTS`), `api.ts` (`Api`).
- Core helpers that read a composition file, so they stay out of `core/`: `chats.ts` (chat and session helpers),
  `profiles.ts`, `settings.ts` (`DEFAULT_SETTINGS`), `variables.ts`, `telemetry.ts` (`UI_EVENTS`, `toolTelemetry`…).

`ipc-contract.ts` is the contract plumbing (below).

## IPC contracts

Every call between renderer and main is a contract (ADR 0003); a feature's lives in its `shared/`, core's in
`src/shared/contracts/` with handlers in `src/main/ipc/` (deps injected, tested in Node).

- `defineContract<Calls, Events>(name, { calls: { x: 'invoke' | 'send' }, events: { y: true } })`: an `invoke` call
  returns a promise, a `send` call void; channel `<name>:<call>`. Every contract is listed in `CONTRACTS`
  (`src/shared/contracts.ts`, which features never import).
- Preload: `window.api.<name>` is built from it (`contractClients`): the calls (an error rejects with the handler's own
  message, Electron's prefix stripped by `errorMessage` of `core/errors.ts`, the one helper for any caught value) and
  `on(event, cb)` → unsubscribe; `window.api.events(cb)` is the raw stream. Besides the clients, `window.api` has only `homeDir` (read synchronously, passed on the preload's
  command line) and `filePath` (a `File` cannot cross IPC; `webUtils` reads it).
- Main: `contracts.implement(contract, handlers)` (`src/main/ipc/contract.ts`) answers only the app window's main
  frame, and handlers never see the IPC event; startup checks each contract of `CONTRACTS` is implemented once.
  `emitter(contract, …)` → `emit.y(payload)` travels on `app:event` as `{ type: '<name>:<y>', ...payload }`: one
  channel, so the order of all events holds. A feature gets its emitter from its host.

## Types

Types live with their owner: core types in `src/shared/core/*.ts` (ids, agents, transcript, sessions, context,
projects, profiles, workspace, telemetry), a feature's in its `shared/types.ts`, aggregates in composition files that features never import
(`shared/attachables` = the `Attachable` union, `shared/app-settings.ts` = `Settings` / `SettingsAction`,
`shared/api.ts` = `Api`). Every file imports a type from its owner: there is no barrel (the old `src/shared/types.ts`
is gone, and ESLint keeps it from coming back), and no import cycle between features may run through `src/shared`.

## Attachable kinds

Decision record: `docs/adr/0002`.

- Each kind has one entry per process, typed by a leaf a feature may import: `SharedKind`
  (`shared/attachables/kind.ts`), `MainKind` (`main/attachables/kind.ts`), `RendererKind`
  (`renderer/src/attachables/kind.ts`). The members are the questions core asks about a kind (its title, prompt,
  folder, pill, whether it is single-use or chat-bound, what a click opens…).
- Composition files list them all with `satisfies`, so a new kind fails typecheck until every process has it:
  `SHARED_KINDS` (`shared/attachables`), `MAIN_KINDS` (`main/attachables`), `KINDS` (`@/attachables`), each with its
  dispatch helpers (`attachableTitle`, `attachablePrompt`…). Features never import them (ESLint); each kind's entries
  live in its feature (`downloadSharedKind`, `downloadKind`, `downloadRendererKind`…).
- A new question core asks about kinds becomes a member, not an `a.kind === …` branch. Side effects of a kind stay
  session slice hooks (`src/main/sessions/CLAUDE.md`).
