# Renshi

Renshi's desktop app (formerly vQA, and before that "Our Conductor"). Electron (electron-vite) + React 19 +
TypeScript 7. Package manager: pnpm. Every name says renshi / Renshi: the `.renshi/` folder where a session works,
the `renshi-artifact://` and `renshi://` schemes, `persist:renshi-*` partitions, `renshi:*` localStorage keys, the
`RENSHI_*` variables, the `renshi` skills plugin (`/renshi:<skill>`), `@renshi/*` packages, `~/renshi/` for clones and
worktrees.

Only one-time migrations and legacy aliases still name the old ones (the `vQA/` and `Our Conductor/` data
folders, `.vqa/`, `persist:vqa-*`, `vqa:*` keys, `VQA_*` and `OC_*` in saved settings and skills, `@vqa/*` imports and
the `vqa` manifest field in user apps, the `vqa://` and `vqa-artifact://` schemes, format-1 session files); a few
saved names keep `vqa` on purpose (the included apps' `vqa/` publisher, table `vqa_kv`, `refs/vqa/`).

## Agents

Four agents (`ProviderId` `claude` | `codex` | `copilot` | `deepseek`): Claude Code, Codex and GitHub Copilot CLI,
each driven by its vendor's SDK, and DeepSeek (`dsh`) over the Agent Client Protocol, always against the CLI the user
installed, one `Runner` per chat. All of it (runners, statuses, connections,
models, the pickers, Settings → Agents and Default models) is the `agents` feature: read `src/features/agents/CLAUDE.md`.
Anything keyed by agent is a `Record<ProviderId, …>` or an exhaustive `switch`, so a new agent shows up in
`pnpm typecheck`; avoid `provider === 'claude' ? a : b`.

UI words vs code words: a **Profile** (instructions + app tools, picked per chat, or "No profile") is a **profile** in
code too (`AgentProfile`, `ChatMeta.profile`, `Settings.profiles`/`defaultProfile`, Settings page id
`profiles`). Claude Code, Codex, Copilot and DeepSeek (the CLIs the agent runs on, set up in Settings → **Agents**) are the **provider** in
code (`ProviderId`, `ChatMeta.provider`, `Settings.connections`/`agents`, Settings page id `agents`, components
`AgentsSettings`, `AgentAuthentication`, `AgentModelColumns`). UI text uses "the agent" only for the AI
doing the work (never for a profile). In sentences, name the CLIs ("Connect Claude Code, Codex, Copilot or DeepSeek", `agentList()`) rather than writing "CLI".

## Commands

- `pnpm dev` – run the app
- `pnpm typecheck` – TypeScript (main + renderer)
- `pnpm typecheck:apps` – the included apps against `@renshi/app-sdk`'s declarations (part of `check`)
- `pnpm lint` / `pnpm lint:fix` – ESLint incl. Tailwind/design-token rules and the style (single quotes, no semicolons; no formatter)
- `pnpm test` – Vitest, the `*.test.ts` files (see Feature modules)
- `pnpm check` – typecheck (app and included apps) + lint + test (run before finishing any change)
- `pnpm smoke` – after `pnpm build`: launches the app on a throwaway data folder, calls the contracts, walks the UI (session, workspace tabs, a browser, terminal, Settings pages, palette), prints errors
  (more calls by path under `window.api`, arguments as JSON: `pnpm smoke '["updates.check", ["system.checks", true]]'`)
- `pnpm try <check>` – after `pnpm build`: a few lines that drive the built app (`scripts/CLAUDE.md`)
- `pnpm dist` – build the installers for the current OS into `dist/` (`scripts/dist.mjs`; also `dist:mac`, `dist:win`,
  `dist:linux`; unsigned unless signing credentials are present)
- `postinstall` names the dev `Electron.app` "Renshi" (`scripts/dev-app-name.mjs`): macOS takes the menu bar / Dock name from that bundle in `pnpm dev`

## Platforms

macOS, Windows and Linux. Main code never compares `process.platform` itself (ESLint): it goes through
`src/main/platform/` (`src/main/platform/CLAUDE.md`). In UI text never write "Finder", ⌘ or ⌥: use
`src/shared/core/platform.ts` (`IS_MAC`, `IS_WINDOWS`), `src/renderer/src/lib/platform.ts` (`isMac`, `FILE_MANAGER`,
`SHOW_IN_FOLDER`) and `shortcutLabel`. Nothing has been run on real Windows or Linux yet (Linear DUC-1494).

## Where things live

Read the folder's `CLAUDE.md` before changing it. Domain words: `GLOSSARY.md`; decisions: `docs/adr/`.
License: Apache-2.0 (`LICENSE`, `NOTICE`, `docs/adr/0008-apache-2-license.md`): no GPL or AGPL dependency in the app.
`src/docs.test.ts` (in `pnpm test`) holds every `CLAUDE.md` to a budget (root 14 KB, others 8 KB, 800 characters a
paragraph or bullet; its over-budget list only shrinks) and checks that backticked paths and `Class.member` names exist.

Core, `src/main/`:
- `index.ts` – the entry and composition root: the window, the IPC handlers, the services wired together.
- `sessions/` – `Session`, `SessionManager`, the store, the briefing, the context folder, the Attachables ledger: `sessions/CLAUDE.md`.
- `chats/` – `Chat` (runner, queues, transcript) and the "/" commands: `chats/CLAUDE.md`.
- `tools/` – the agent's MCP servers, the gating table, the `settings` server: `tools/CLAUDE.md`.
- `projects/` – projects, worktrees, environments, variables, HTTP sign-in: `projects/CLAUDE.md`.
- `settings/` – the one write path for settings: `settings/CLAUDE.md`.
- `platform/` – OS differences, tool lookup, shells, git and `gh` (plain Node): `platform/CLAUDE.md`.
- `shell/` – menu, data folder name, keychain, sounds, the window rules: `shell/CLAUDE.md`.
- `telemetry/` – Sentry crash reports and PostHog usage events: `telemetry/CLAUDE.md`.
- `ipc/` – the core contracts' handlers; `attachables/` – the main kinds' registry (`src/shared/CLAUDE.md`).

Core, `src/renderer/src/` (`src/renderer/src/CLAUDE.md`: folders, store, registries, components): `screens/`,
`chat/` (`chat/CLAUDE.md`), `workspace/` (`workspace/CLAUDE.md`), `settings/` (`settings/CLAUDE.md`), `editor/`
(`editor/CLAUDE.md`), `sidebar/` (`sidebar/CLAUDE.md`), `palette/`, `components/`, `store/`, `hooks/`, `lib/`, `attachables/`.

Core, `src/shared/` – `core/` types and helpers, the composition files, the IPC contracts: `src/shared/CLAUDE.md`.

Features, `src/features/<name>/` (each with its `CLAUDE.md`):
- `agents` – the runners for Claude Code, Codex, Copilot and DeepSeek, statuses, connections, models, pickers.
- `onboarding` – the first launch, the startup checks, adding a project.
- `browsers` – session browsers, identities, tabs, history, bookmarks, the agent's browser tools.
- `captures` – element comments, screenshots, recordings, the Captures tab.
- `uploads`, `downloads` – what the user gives the agent, what the browsers download.
- `agent-artifacts` – the Artifacts tab, comments, versions, the artifact tools.
- `tests` – Playwright suites, Test Cases and Test Results; `findings` – checks, bugs, the report.
- `changes` – git status, diffs, commit, the pull request, `BranchStatus`; `terminal` – the Terminal pill and Run.
- `project-files` – the Files tab, the @ file search, file refs; `notes` – the Notes tab; `find` – find and replace.
- `links` – links in the chat and the message box; `open-in` – the session's folder in another app.
- `quotes` – replies on a passage of the chat's transcript (kind `quote`).
- `skills` – the skill library, built-in skills, the skill tools.
- `apps` – apps the agent writes: building, running, keys, connectors, sharing, the Marketplace and views.
- `notifications` – what installed apps report; `updates` – the app's own updates; `star-prompt` – the GitHub star toast.
- `vqa-import` – the first launch after the rename: vQA's keys, the old vQA app.
- `feedback` – Send feedback, reported to Sentry.
- `dev-feedback` – the `pnpm dev` feedback widget (keep every call site behind `import.meta.env.DEV`).
- `files` – file helpers shared by Downloads, Uploads and Artifacts (sizes, extensions, safe file names,
  `FilePreview`) and the path containment every kept file goes through (`keptFile`).

Packages: `packages/design` (`@renshi/design`: primitives and theme, `packages/design/CLAUDE.md`), `packages/app-sdk`
(`@renshi/app-sdk`: what apps build against, `src/features/apps/CLAUDE.md`).

## Feature modules

A product feature lives in `src/features/<name>/` (why: `docs/adr/0001-feature-modules-span-processes.md`), whole,
with its own `CLAUDE.md`.
- `shared/`: its types and IPC contract (`src/shared/CLAUDE.md`, IPC contracts).
- `main/` and `renderer/`: each process's side. What it needs from the app (a session, Electron) comes through a host
  interface it declares, so its tests (`*.test.ts` next to the code, Vitest, `pnpm test`) run in plain Node. The
  renderer side calls main only through its `renderer/client.ts` and core's `@/lib/clients` (ESLint bans `window.api`
  elsewhere: `src/renderer/src/CLAUDE.md`).
- Outside code imports only `features/<name>/main`, `/renderer` or `/shared` (each one's `index.ts`), each process only
  its own side: ESLint's "module seams" rules (`eslint.config.js`).

## Rules that hold everywhere

- **Every setting is editable by the agent, or explicitly not.** Adding a setting (a field of `Settings`,
  `ProjectSettings`, `ProjectEnvironment`, `AppSkill`, `AgentConnection`, `BrowserIdentity`, `Bookmark`) fails
  `pnpm typecheck` until `src/main/tools/settings-server/access.ts` says how the agent edits it:
  - `'change_setting'`: a simple value; add its entry to `src/main/settings/preferences.ts` (label, page/row, zod
    schema, allowed values) and the generic tool lists, validates and describes it with no more code;
  - `{ tools: [...] }`: the tools that edit it (add or extend one in `tools/settings-server/` on a settings action);
  - `{ userOnly: reason }`: secrets, addresses keys go to, anything widening the agent's own powers (shown read-only
    by `get_settings`);
  - `{ internal }`.

  Also give it a `SettingRow` and a search row (`settings/core-pages.ts` or its feature's).
- Keyboard shortcuts are defined once in `src/shared/core/shortcuts.ts` and become menu accelerators in
  `src/main/shell/menu.ts` (they fire even when the embedded browser has focus; the accelerator map knows
  `mod`/`ctrl`/`shift`/`alt`/`tab`/arrows/`pageup`/`pagedown`, `lib/shortcuts.ts` their glyphs; `keys(mac, other)`
  gives a shortcut other keys off macOS: avoid Ctrl+Alt+letter there, it is AltGr on many layouts); the renderer
  receives them as `{ type: 'command' }` events. Don't add renderer keydown handlers for them.
- Focus rings are keyboard-only: `lib/input-modality.ts` sets `<html data-pointer>` after a pointer press (cleared by
  any non-modifier key) and `theme.css` redefines the `focus-visible` variant to skip it, except on text fields. Keep
  using `focus-visible:` for rings; don't add `focus:` rings or per-component `onCloseAutoFocus` workarounds.
- Telemetry (`src/main/telemetry/CLAUDE.md`) is always on in packaged builds. Events carry counts, agent/model ids and
  flags only: never prompts, page content, URLs, paths or credentials. The interface sends only `UiEvent`s that
  `UI_EVENTS` (`src/shared/telemetry.ts`) allows.

## Design tokens (enforced by ESLint)

- Tokens live in `packages/design/src/styles/theme.css`; ESLint checks the renderer's classes against `globals.css` and
  `packages/design`'s against `theme.css` (the primitives in `components/` keep only the correctness rules).
- Colors come only from the semantic tokens in `theme.css`: `background`, `foreground`, `card`,
  `popover`, `primary`, `secondary`, `muted`, `accent`, `destructive`, `border`, `input`, `ring`,
  `sidebar-*`, plus app tokens `success` and `warning` (each with a `-foreground`).
- Banned and reported by `pnpm lint`: raw palette classes (`bg-blue-500`), arbitrary colors
  (`text-[#fff]`), `bg-white`/`text-black`, `dark:` color overrides, `space-x/y-*`, arbitrary
  sizes (`p-[13px]`), `!important`, and classes unknown to Tailwind.
- Need a new color? Add a CSS variable in `:root` and `.dark` in `theme.css` and expose it in `@theme inline`
  as `--color-<name>`. Then `bg-<name>` / `text-<name>` become valid.

## Conventions from the shadcn skill (`.claude/skills/shadcn`)

- `className` is for layout, not restyling component colors/typography.
- `flex gap-*` not `space-*`; `size-*` for equal width/height; `truncate`; `cn()` for conditionals.
- Forms: `FieldGroup` + `Field`; option sets: `ToggleGroup`; callouts: `Alert`; empty states: `Empty`;
  loading: `Skeleton` / `Spinner`; separators: `Separator`; status chips: `Badge`.
- Dialogs/Sheets always get a `DialogTitle` (use `sr-only` if hidden).

## Release

- Versioning: semver in `package.json`. Release = `pnpm version <patch|minor|major>` then `git push --follow-tags`.
  `.github/workflows/release.yml` checks the tag matches, runs `pnpm check`, builds and publishes with release notes
  listing every commit since the previous tag (`scripts/release-notes.sh`: merges, version bumps and "WIP" left out;
  edited on GitHub while the release is a draft), so write commit subjects for readers. CI on PRs and main: `ci.yml` (Node 24;
  `pnpm audit --prod` fails it on a high or critical advisory).
- Packaging: `electron-builder.yml`. `scripts/after-pack.cjs` keeps only the packed platform's node-pty prebuild, sets
  `spawn-helper` executable, stops a Linux build whose node-pty was not compiled (Linux has no prebuild) and writes
  `THIRD-PARTY-NOTICES.txt` beside `LICENSE` (`scripts/third-party-notices.cjs`: every package in app.asar). The
  agents' bundled CLI binaries and the CSS toolchain are left out of the app: it runs the user's own `claude` /
  `codex` / `copilot` (`@microsoft/copilot-sdk-*` alone is a ~185 MB runtime).
- Releases go to this repository, `renshi-work/renshi`, which must be public (an updater cannot read a private
  one; `release.yml` stops when run from a repository of another name). A draft release gets one upload per OS/arch
  and becomes latest once all succeed. Signing: Developer ID and notarization on macOS, Azure Trusted Signing on
  Windows, each only when its secrets are set. Without a Developer ID the mac build is ad-hoc signed
  and cannot update itself; unsigned Windows builds trigger SmartScreen.
- Updates (the app's own, electron-updater, the toast, Settings → General's row): `src/features/updates/`, see its
  `CLAUDE.md`.

## TypeScript 7 note

`typescript` is aliased to `@typescript/typescript6` (JS API, used by typescript-eslint) and TS 7 is
installed as `@typescript/native` (provides `tsc`). Keep both; do not "fix" the alias.
