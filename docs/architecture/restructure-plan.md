# Restructure plan: feature modules everywhere

**Done** (5.2, 2026-12-05): every step below is in. `ToolTarget`, the `src/shared/types.ts` barrel, `AppEvent` /
`onEvent` and the hand-written preload channels are gone. 22 contracts in `CONTRACTS` (core: `system`, `projects`,
`settings`, `sessions`, `chats`, `attachables`); the preload names no channel by hand (the dev-feedback widget's and
`app:event` are the only channels outside contracts); `window.api` = the contract clients + `homeDir`, `filePath`,
`events`, read only by `@/lib/clients` and each feature's `renderer/client.ts` (ESLint). `RUNTIME_CYCLES` = [], no
cycle between features; 90 test files, 491 tests; `pnpm lint` 0 errors, 5 warnings (`any` in main's MCP glue);
`pnpm typecheck:apps` clean and part of `pnpm check`. What remains to see in the app: `manual-checks.md`.

The plan the `refactor/modules` branch carries out, one step per commit. It extends ADR 0001 (feature modules span
processes) to the whole repo. Downloads (`src/features/downloads/`) is the finished template: read it and its
`CLAUDE.md` before moving anything. Domain words: `GLOSSARY.md`. Decisions that are hard to reverse: `docs/adr/`.

## Target shape

```
packages/                      pnpm workspace, source-only (exports point at .ts), React as peer
  design/      @renshi/design     the shadcn primitives (ui/), cn, use-mobile, theme.css (tokens, @theme, @utility)
  app-sdk/     @renshi/app-sdk    the contract installed apps build against: module interfaces for @renshi/ui,
                               @renshi/app, @renshi/server, HOST_MODULES, SDK_VERSION, api/v1.json (frozen export names)
src/
  features/<name>/             one product feature, whole
    CLAUDE.md                  what it is, its seams, the rules its code keeps
    shared/  index.ts          its types, its kind definitions, its IPC contract (calls + events)
    main/    index.ts          its session slice (behind a host interface), its agent tools, its briefing section,
                               its IPC handlers (implement), telemetry through the host
    renderer/index.ts          its panels, tab badge, settings rows, attachable pills/cards
    **/*.test.ts               Vitest, plain Node, through the host interfaces
  main/                        core main: composition root, regrouped by core domain
    shell/ (index wiring, window, menu, app-identity)   sessions/ (Session, SessionManager, store, context,
    attachables ledger, briefing assembly)   chats/ (Chat, runners host, queue, permissions, ask)
    tools/ (ToolServer transport + profile gating table)   settings/   projects/ (projects, worktrees,
    environments, variables, http sign-in, setup script)   platform/ (platform + git: node only)   telemetry/
  renderer/src/                core renderer: screens/, chat/ (composer, transcript), workspace/ (shell, tab
                               registry, list-tab shell), editor/ (TipTap stack), store/, lib/, hooks/, components/
  shared/                      core types (shared/core/*), composition files (Attachable union, Settings,
                               CONTRACTS, Api, AppHostApi), core contracts (shared/contracts/), ipc-contract
  preload/                     builds window.api from CONTRACTS; nothing hand-written per call
```

No `src/core`: `src/main`, `src/renderer`, `src/shared` are the core and the composition roots (ADR 0001: core is not a
feature, it is the host features plug into). The app stays at the repo root.

## Feature modules

| Module | Holds | Kinds |
| --- | --- | --- |
| downloads | done | download |
| files | file helpers (sizes, formats, FilePreview, CsvTable, keptFile) | |
| updates | updater, UpdateToast, UpdatesSetting | |
| uploads | uploads, folder copies, upload parts, Uploads tab | upload, upload-ref |
| tests | catalog, BatchProcess, reporter, Test Cases / Test Results tabs, test tools | test-batch, test-cases |
| findings | findings, report export, record_check / report_bug, results briefing | |
| open-in | app and browser catalog, OpenInButton | |
| links | ChatLink, LinkCard, favicons, links:* | |
| dev-feedback | the dev widget (still behind `import.meta.env.DEV`) | |
| find | FindBar, FindMarks, find hosts, use-find, use-dom-find | |
| notes | Notes tab, notes store | |
| project-files | Files tab, project file search, @-mention of files | file-ref |
| changes | git status/diff/commit/PR UI and main side, BranchStatus | |
| terminal | node-pty terminals, TerminalDrawer, Run | |
| agent-artifacts | store, versions, comments, editor/viewer UI, artifact tools | artifact-ref |
| captures | picker, recorder, screenshots, element comments, CapturesPanel | screenshot, annotation, recording |
| browsers | session browsers, tabs, views, identities/, history/ + bookmarks, agent browsers, overlay, page menu, Playwright bridge, per-chat `ChatBrowsers` | |
| onboarding | Onboarding screen, system checks, setup dialogs | |
| agents | providers (runners), CLI status, connections, model lists, Agents settings, pickers | |
| skills | skills model, built-in skills, skill tools and pages | |
| notifications | the list, checks, banners, screen, settings | |
| apps | build, packages, data, server, connector, sharing, marketplace, host, views, app items | app-item |

Stays core: sessions and chats (composer, transcript, queue, ask card), profiles, the settings platform
(`applySettingsAction`, access.ts, settings tools' write path, Settings shell, page registry), projects / worktrees /
git / environments / variables / HTTP sign-in / setup script, telemetry and tracing, the ToolServer transport, the
workspace shell and list-tab shell, the TipTap editor stack, platform, secrets, menu, window.

## Decisions

### Modules and seams
1. A feature needs from the app only what its host interface declares; Electron stays behind the host so tests run in
   plain Node. Features import each other only through `features/<x>/<side>` entries; core may import a feature's
   entry; a feature never imports core composition files (`shared/attachables` index, `CONTRACTS`, the store
   internals). No import cycles between features or packages, type-only included (architecture test).
2. A feature's settings actions, settings pages and workspace tabs are registrations into core registries, not core
   code. Its briefing section is a function it exports; `prompt.ts` keeps an explicit ordered list (order is part of
   the prompt, and the briefing hash must not drift: a snapshot test guards it).

### Attachables
3. Rename `Artifact` / `ArtifactKind` in code to `Attachable` / `AttachableKind` (one codemod commit). Persisted and
   wire names keep the old word: the session file's `artifacts` / `attached`, `artifactId`, `renshi-artifact://`.
4. `Attachable` stays a closed union, composed in `src/shared/attachables/index.ts` from type imports of each
   feature's shared entry. Each feature exports one kind definition per process (`downloadKind`…); core composition
   files hold `KINDS = {…} satisfies { [K in AttachableKind]: …Kind<…> }` so a new kind fails typecheck until it is
   registered in shared, main and renderer. No runtime register calls. Kind definition types live in a leaf
   (`shared/attachables/kind.ts`) that features may import; the composition files they may not.
   - Shared kind: `title`, `pageUrl?`, `problems?`, `singleUse` (swept when taken off unsent), `chatBound` (a copy
     pasted elsewhere becomes words); since the deepening plan's step A also `withheld?`, `key?`, `recordsChat`,
     `movesWithSession`.
   - Main kind: `folder`, `prompt(a, { tools, inlineImages })`, `mainFile(a)`, `images?(a)`.
   - Renderer kind: `label`, `icon`, `summary`, `thumbnail?`, `reveal(a) → { tab, id, file? }`, `mention?`,
     `quickPrompts?`, pill icon and details card.
   Side effects (cancel a running download, delete an upload's parts) are session slice hooks, not kind entries.
5. The Attachables ledger (add, attach, markSent, sweepDetached, wasSent, delete, clipboard hold) stays core, as its own
   class (`main/sessions/attachables.ts`); slices see a view filtered to their kinds through their host.

### Session and tools
6. Session core = identity and meta, lifecycle, chat lifecycle, persistence, first-message work, the ledger.
   Everything else is a slice: `session.<feature>`, a typed readonly field built in Session's constructor in an
   explicit order, with a host interface. Session also keeps `slices: SessionSlice[]` with optional hooks
   (`deleted?(attachable)`, `beforeSend?(chat, attachables)`, `turnEnded?(chatId)`, `chatClosed?(chatId)`,
   `blocksBlank?()`, `dispose?()`) and runs through them without knowing each one. Slices are built before chats load
   and before the sweep runs.
7. No file-format change: `StoredSession` stays format 2. A slice gets references to its own fields of the same `data`
   object (never copies), changes them in place and calls `host.changed()`. Repairs at load move into slice
   constructors.
8. SessionManager keeps lookups (`session(id)`, `chat(chatId)`, `browser(browserId)`) and app-wide work. Each feature's
   IPC handlers reach its slice through injected resolvers; its forwarders on SessionManager are deleted in the same
   commit.
9. `ToolTarget` is deleted. Each feature exports `register<X>Tools(server, ctx)` with its own narrow context;
   mcp.ts keeps the transport, the token, the 403 for a server the profile lacks, and one ordered gating table built
   from a per-request `ChatToolContext`. Per-chat browser state leaves Chat for `chat.browsers` (browsers feature).

### IPC, events, renderer state
10. Every IPC call is a contract call, core ones included. One contract per feature; core contracts (`sessions`,
    `chats`, `projects`, `settings`, `system`) in `src/shared/contracts/`. Channels `<contract>:<call>`, call keys
    camelCase. `defineContract(name, { calls: { x: 'invoke' | 'send' }, events: { y: true } })`.
11. Errors are plain `Error(message)` readable by the user; the client strips Electron's "Error invoking remote
    method" prefix in one place. Results that carry data stay result unions.
12. `implement` checks the sender once (the app window's main frame); handlers never see the IPC event.
13. Events are declared in contracts and travel on the one existing `app:event` channel as
    `{ type: '<contract>:<event>', ...payload }`, keeping today's global order. Main code emits through an `emitter`
    handed in by its host. Preload has one listener and exposes `window.api.<contract>.on(event, cb)` and
    `window.api.events(cb)`. `recording:frame` and `terminal:*` fold into it.
14. `CONTRACTS` (`src/shared/contracts.ts`) lists every contract; preload builds `window.api` from it; `Api` is derived
    from it; main asserts at startup that each is implemented exactly once.
15. Renderer state: a hand-rolled `createStore` (get / set / subscribe + `useStore(selector)` on
    `useSyncExternalStore`), no new dependency. The session store (`renderer/src/store/sessions/`) owns the sidebar
    list and the open session; its `reduce.ts` is pure (no `window` at module load) and unit-tested. Components read
    pushed state through store hooks and send commands through their feature's client. Settings, projects,
    notifications and updates hooks are rebuilt on `createStore`. At the end ESLint bans `window.api` outside client
    modules.
16. Before any rename, `@renshi/app`'s `api` becomes an explicit façade (`AppHostApi`), so user apps never see contract
    renames.
17. Tests stay Vitest in Node: reducers, slices and handlers through host fakes, one IPC plumbing test with a mocked
    electron, one registry test. No jsdom yet.

### Packages, types, platform
18. pnpm workspace with `packages/*` only, app at the root. Two packages: `@renshi/design` and `@renshi/app-sdk`, source-only,
    root `devDependencies` `workspace:*`, React as peer, `resolve.dedupe` for react in the renderer. Platform is a
    folder (`main/platform/`: node only, no electron, no settings), a package only when a second consumer appears.
19. Installed apps keep importing `@renshi/ui`, `@renshi/app`, `@renshi/inbox`, `@renshi/server`. `@renshi/app-sdk` declares them
    (the host modules are built `satisfies` its interfaces); surface v1 = today's surface frozen as explicit named
    exports (no `export *`); `api` gets a deprecation getter. A manifest may say `renshi.sdk` (missing = `^1`);
    `buildApp` refuses an incompatible app in plain words. A test holds `api/v1.json`; `tsconfig.apps.json`
    typechecks the included apps against the SDK (non-blocking until clean).
20. Platform cut: `normalizeUrl` moves to `shared/links.ts`; `platform` gets `setToolOverrides(resolver)` registered at
    the top of `index.ts` instead of importing settings.
21. `shared/types.ts` splits by owner (feature types to their `shared/`, core types to `shared/core/`, aggregates to
    composition files). It stays as a type-only barrel while features move: importing it is an error in
    `features/**` and `packages/**`; an architecture test ratchets its importer count down; deleted at zero.
22. Structure is checked by ESLint `no-restricted-imports` (seams, process sides, packages) and by
    `src/architecture.test.ts` (import graph through the TS JS API: runtime cycles may only shrink from a baseline,
    no cycles between features/packages, the types-barrel ratchet).

## Feature-move recipe

Every step 3.x followed this (Downloads and updates are the references). Kept as the record; a feature added now
skips what 5.2 removed (`AppEvent`, `ToolTarget`, the barrel's `TYPES_IMPORTERS`) and calls main from its
`renderer/client.ts`:
- `shared/`: its types (moved in 1.4), its contract (calls + events) added to `CONTRACTS`; old `AppEvent` variants it
  owns become contract events (still on `app:event`).
- `main/`: its code; a session slice behind a host if session-scoped (hooks per decision 6); Electron-touching code in
  one adapter file so the rest is testable; IPC handlers implementing the contract with injected deps (`track()` moves
  along); agent tools through `register<X>Tools` in the gating table; its briefing section exported.
- `renderer/`: its components and hooks, exported from `renderer/index.ts`; workspace tabs and settings rows through the
  2.5 registries (a row on a core page: add the page to `FeatureRowsPage` and render `{rows}` there).
- Delete what it replaces: flat preload / `Api` members, SessionManager forwarders, `ToolTarget` members. Installed apps
  keep the old names and event shapes through `AppHostApi` (`hostEvents` maps a moved event back).
- `CLAUDE.md`: its paragraphs move from the root into `features/<name>/CLAUDE.md`; the root keeps a one-line pointer and
  the "Moved so far" list.
- Tests next to the code through the host; lower `TYPES_IMPORTERS` in the architecture test to the count it reports.
- Verify: `pnpm check`, `pnpm build`, `pnpm smoke '["<contract>.<call>", ["<contract>.<call>", arg]]'` with no errors;
  add the new contract's cheap read call to the default list in `scripts/smoke.cjs`. Add a `## <step>` section to
  `manual-checks.md`, tick the step, one commit.

## Steps

Every step: keep the app working, run `pnpm check` and `pnpm build`, add tests for what moved, update the feature's
`CLAUDE.md` and the root `CLAUDE.md` (its paragraph becomes a pointer), then one commit. Telemetry `track()` calls move
with their handlers. A moved feature deletes its SessionManager forwarders, its flat `window.api` members and its
`ToolTarget` members in the same commit.

- [x] 0.1 Guardrails: `src/architecture.test.ts` (cycle baseline, types-barrel ratchet placeholder) and a
      `chatBriefing` snapshot test per profile shape.
- [x] 0.2 Platform cut (decision 20) and `main/platform/` folder with git.ts; lint rule.
- [x] 1.1 Contract plumbing v2 (decisions 10–14): send calls, events + emitter, preload dispatcher, error stripping,
      sender guard, `CONTRACTS`, startup assertion, plumbing tests. Downloads on the new form.
- [x] 1.2 `@renshi/app` `AppHostApi` façade (decision 16).
- [x] 1.3 `createStore`, session store lifted from App.tsx with reducer tests; App / SessionView / WorkspacePanel /
      Chat read it; settings / projects / notifications / updates hooks on `createStore`.
- [x] 1.4 Split `shared/types.ts` (decision 21): core types and aggregates out, barrel, lint rule, ratchet.
- [x] 2.1 Attachables ledger class + tests; `SessionSlice` hooks; downloads as the first slice on them.
- [x] 2.2 `ChatToolContext` and the gating table; downloads tools and agent-tools on it.
- [x] 2.3 Core contracts `system`, `projects`, `settings`.
- [x] 2.4 Core contracts `sessions`, `chats` (chat IPC calls `manager.chat(id)` directly); store on namespaced events.
- [x] 2.5 Renderer registries: workspace tabs and settings pages a feature can add.
- [x] 3.1 updates
- [x] 3.2 uploads + the Attachable kinds registry + the `Artifact` → `Attachable` rename (downloads is the first entry):
      3.2a the rename and the kinds registry, 3.2b uploads
- [x] 3.3 tests
- [x] 3.4 findings
- [x] 3.5 open-in, links
- [x] 3.6 dev-feedback
- [x] 3.7 find
- [x] 3.8 notes (+ core `renderer/src/editor/`)
- [x] 3.9 project-files, changes, terminal
- [x] 3.10 agent-artifacts
- [x] 3.11 captures
- [x] 3.12 browsers (+ `ChatBrowsers`)
- [x] 3.13 onboarding
- [x] 3.14 agents
- [x] 3.15 skills
- [x] 3.16 notifications
- [x] 4.1 pnpm workspace + `@renshi/app-sdk` (decision 19)
- [x] 4.2 `@renshi/design` (spike `shadcn add` first; compare the Linear and Jira CSS before/after)
- [x] 4.3 apps
- [x] 5.1 Core regroup: `sessions.ts` → `main/sessions/{session,manager}.ts`, main and renderer core folders as in
      Target shape, a short `CLAUDE.md` per core folder, root `CLAUDE.md` becomes a map.
- [x] 5.2 Cleanup: delete `ToolTarget`, legacy `Api` / `onEvent` / legacy `AppEvent` members, the types barrel; ESLint
      `window.api` ban.

## Known risks

- Briefing drift restarts every agent process after an upgrade: the 0.1 snapshot guards it.
- `deleteArtifact` cascade order and the load-time sweep: slices exist before chats load.
- A slice copying its data instead of referencing it loses writes.
- Event order holds only while every event shares `app:event`.
- User apps calling `api.*` break at runtime only: 1.2 lands before any rename.
- `file-ref` is single-use today but not chat-bound in the composer; keep today's behaviour, note it in its kind.
- Package `exports` pointing at `.ts` (4.1) and `.tsx` (4.2, `@renshi/design/components/*`) work with TS7 native,
  electron-vite and Vitest. `export type *` works (TS 7.0.2, 1.4).
