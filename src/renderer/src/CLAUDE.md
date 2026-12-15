# Renderer core

The window's React app: `main.tsx` mounts `screens/App.tsx`. The `@` alias points here. Folders:

- `components/` – app-level reusable components (below).
- `lib/` – pure helpers; app code imports `cn()` from `@/lib/utils`.
- `hooks/` – reusable hooks.
- `editor/` – the TipTap editor stack (`editor/CLAUDE.md`), imported as `@/editor`.
- `screens/` – the screens (`App`, `NewSession`, `SessionView`, `Settings`, which only compose components) and their own parts (`SessionBar`, `Splash`, `AppScreen` / `AppViewScreen`). App composes `useBoot` (splash, `bootScreen`), `useAppScreen` (screen, session on it, `nextScreen`), `useTheme` and `AppDialogs`, and wires the starter's and the dispatcher's ports.
- `chat/` – the chat pane, its composer and transcript: `chat/CLAUDE.md`.
- `workspace/` – the session workspace, its tab registry and the list-tab shell: `workspace/CLAUDE.md`.
- `settings/` – the Settings screen's pages, registry and links: `settings/CLAUDE.md`.
- `sidebar/` (`AppSidebar` and its parts: `sidebar/CLAUDE.md`) and `palette/` (⌘K: `palette/CLAUDE.md`).
- `attachables/` – the renderer kinds' registry (`KINDS`; see `src/shared/CLAUDE.md`) and the helpers the chat asks.
- `commands/` – where every menu / palette command runs and how Session requests reach a session: `commands/CLAUDE.md`.
- `sessions/` – every way a session starts: `sessions/CLAUDE.md`.

## Calling main

Nothing reads `window.api` but the client modules (ESLint `no-restricted-properties`): the core contracts' clients
(`systemClient`, `projectsClient`, `settingsClient`, `sessionsClient`, `chatsClient`, `attachablesClient`) and
`homeDir()`, `filePath(file)`, `appEvents(cb)` come from `lib/clients.ts` (read on use: importing it touches no
`window`), a feature's from its `renderer/client.ts` (`browsersClient`…, exported from its entry when
core needs it), which also declares any other feature's contract that feature calls (apps: `agentArtifactsClient`).

No promise is dropped with a bare `void` (ESLint): a user action goes through `report(promise, 'Could not …')`
(`lib/report.ts`: a toast), a background read ends in `.catch(ignore)`, and a settings change with
no row to show a refusal is `saveSettings(action)`.

## Store

- Stores mirror state that lives in main. `lib/store.ts` `createStore(initial, start?)` + `useStore(store, select)` on
  `useSyncExternalStore`: `start` runs on first use, so importing a store touches no `window`, and `select` returns a
  part of the state, never a new object. Settings and projects (`hooks/`; `settingsLoaded()` /
  `projectsLoaded()` start them), the sessions (`store/`, below), notifications and updates are built on it.
- The session store (`store/sessions/`): `reduce.ts` is the pure, unit-tested `(state, StoreEvent) → state` over main's
  `sessions:*` / `chats:*` / `attachables:changed` events: every session's meta, and the session on screen with its
  chats; events of other sessions and of chats not loaded are dropped, untouched chats keep their object. `store.ts`
  listens to main once and fetches chats opened after the session loaded (a failed one again after 1, 2 and 4 s, then
  a toast); read it through `hooks.ts`. A session that cannot open gives a toast and the home screen.
- `s.open` is a new object on every streamed item, so App, SessionView and WorkspacePanel read narrow parts
  (`hooks.ts` over `select.ts`'s selectors; `useWaitingElsewhere` / `useChatPermissions` from a primitive key;
  handlers read `readOpenSession()` at call time). A chat's items are read by its `TranscriptView` only, the rest by
  `useChatPart`; the workspace's derivations are strings (`workspace-keys.ts`). Screens' meta and list come from
  `shareMeta` (unchanged objects kept, no context usage).
- Layout choices in localStorage go through `lib/prefs.ts` (`PREFS`, the core keys, never renamed; `readPref` /
  `writePref` fall back when storage fails). Not done: the features' own `renshi:*` keys, moved when touched.
- App keeps the screen, routing and the `command` subscription; UI signals (`show-artifact`, `browser-comment`…) stay
  subscriptions where they are used.

## Registries

A feature plugs into a registry composed in one core file that `satisfies` a record over the ids, so a missing entry
fails typecheck. Features import the entry types, never `workspace/tabs` or `settings/pages` (ESLint).

- Workspace tab: a `WorkspaceTabEntry` (`workspace/tab-entry.ts`) exported by the feature's renderer side and listed
  in `workspace/tabs.ts`; its id, label and default slot stay in `shared/core/workspace-tabs.ts`, its keys are its
  `show-workspace-tab` shortcut. Tabs known only while Renshi runs (the apps' views, `app:<view id>`) are a
  `DynamicWorkspaceTabs` in `workspace/tabs.ts`.
- Settings page: a `SettingsPageEntry` (`settings/page-entry.ts`; its id in `STATIC_SETTINGS_PAGES` of
  `settings/page-ids.ts`) listed in `settings/pages.ts`, where a feature's searchable rows join `SETTING_ROWS`. A
  sidebar group of pages known only while Renshi runs (Settings → Apps) is a `SettingsPageGroupEntry` in
  `SETTINGS_PAGE_GROUPS`; its `searchRows(settings)` puts those pages in search.
- A row a feature adds to a core page is a `SettingRowEntry` in `FEATURE_SETTING_ROWS`: the page renders them after its
  own (only pages of `FeatureRowsPage` do: General so far), and search lists them after the page's own rows.

## Components

`components/` holds what more than one area uses or what encodes a product concept; an area's own live in its folder.
One component per file, named export, PascalCase file name. `CodeLines` shows code,
`CodeEditor` edits it (`components/code-editor/CLAUDE.md`). `ActivityIcon` is a chat's or session's state
(a spinner, or a mark per state: approval, question, error, queue paused, done; `chatActivity` / `sessionActivity` in
`shared/chats.ts`, the card's `cardStatus` in `lib/session-card.ts`). New chats and blank sessions start on `startingModel`
(agents feature). `ErrorBoundary` wraps the app, each workspace tab and an artifact's body: what throws while
rendering shows there.

## Session bar

- `SessionBar` spans both panes above the split: the chats over the chat pane (`--chat-pane`, `chat/CLAUDE.md`), then
  the workspace's slot (its pills and +, also while it is hidden: `workspace/CLAUDE.md`), `OpenInButton`
  (`src/features/open-in/CLAUDE.md`), `TitleBarSpacer`.
- `project › branch · environment` (the branch is git's, polled every 3 s) and `BranchStatus` (PR, CI, the one action:
  `src/features/changes/CLAUDE.md`) sit under each chat's message box (`PlaceLine`, `chat/CLAUDE.md`). `SessionView`
  polls git and passes the status to it and to `WorkspacePanel`.
- No tooltips on the bar or its pills (`aria-label`s only).

## File previews

`FilePreview` (`src/features/files/`, shared by Downloads, Uploads and Artifacts) and the tabs' "No preview" show the
format's full-colour icon, a folder's folder, else a plain page, never a question mark. Formats are one table,
`FORMATS` in `lib/file-formats.ts` (`fileType`, `FileTypeIcon`, `fileTypeArt` read it). The art is vscode-icons'
SVGs (MIT, `assets/file-types/`), each its own file (`?no-inline`), fetched when shown.

## The embedded browser

A browser is a native view drawn above the renderer. `useOverlayOpen` detects Radix overlays (portals in `<body>`,
plus anything holding `useOverlayHold`); `BrowserPanel` shows a snapshot instead while one is open. Anything drawn over the page area is hidden by the view, so toolbar tooltips open upward.

## Motion and launch

`tw-animate-css` for enter/exit (`animate-in fade-in …`); app keyframes live in `@theme inline` as `--animate-<name>`
(`weave-across`, `splash-out`, `boot-in`…) so `animate-<name>` is a valid class.

`Splash` covers the window while `AppLogo` (mark and name) plays its intro; it fades once that intro ended (4 s
fallback) and settings, projects and sessions are loaded, then sidebar and main stagger in (`animate-boot-in`). Under
`prefers-reduced-motion` the splash takes 1 ms (a rule outside the layers: the `@layer base` one loses to the
utilities, so `boot-in` and `dot-pulse` still move).
