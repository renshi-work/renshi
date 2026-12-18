# The modules an app imports

What an installed app's code gets from Renshi, and the SDK that freezes it. The modules live in `frame/kit/` and
`frame/runtime/` (they run in a page's frame); this folder keeps the window's side, which the frame's parent
(`host/frame-host.ts`) runs ops with: `app-runtime.ts` (`legacyHost`, `appActions`, `setViewActions`…).

- `@renshi/app-sdk` (`packages/app-sdk`, a source-only workspace package; docs/adr/0004) declares `UiModule`, `AppModule`,
  `ServerModule` (its `/server` entry, Node only) and the app-facing types. Renshi re-exports them, never the reverse: the
  package imports nothing of the app (ESLint holds it). `host-modules.d.ts` declares the modules for apps
  (`tsconfig.apps.json`, `pnpm typecheck:apps`).
- Surface v1 is frozen: `frame/kit/app-kit.ts` names every export, the `@renshi/app` module and server.ts's API are built
  `satisfies` the interfaces, and `packages/app-sdk/api/v1.json` lists each module's runtime names. Tests
  (`surfaceProblems`, `app-modules.test.ts`, `build/sdk.test.ts`) hold Renshi's modules and the d.ts equal to it. A new
  name: add it there and in the d.ts, raise the minor. Dropping one needs a major and a new `api/v<major>.json`.
- `@renshi/ui` = `app-kit.ts`: every component of `@renshi/design` plus MarkdownContent, RichTextEditor (SDK 1.2: `NoteEditor` on
  the app's HTML or Markdown, TipTap loaded on first use), StatusDot, cn, `toast`, `ViewLayout`
  and `AppToolbar` (+ `AppToolbarSpacer`): the app's own optional row under Renshi's, never a back arrow or refresh (Renshi's
  row has them).
- `@renshi/app` (and its POC name `@renshi/inbox`) = `frame/runtime/app-runtime.ts`: fetch through main, `useQuery`
  (re-run on Reload; with `key`, SDK 1.1, the answer is the installation's in `query-cache.ts`: per `appKey` and
  build, shown at once to every page asking, asked again quietly, Reload marks it stale), `useViewState`, `db` /
  `useSql` / `useStored` (a write reaches the same app's other running pages at once, relayed by `AppFrameHost`
  between frames), `server` (a Proxy calling server.ts), `mcp` (the app's own tools, op `tool`), sessions, projects, items (`items/CLAUDE.md`), views and `useCommands` (SDK 1.3: what the page can do, `renderer/commands/CLAUDE.md`). SQL
  and server calls go in the page's report. Its `api` is a getter that warns once that it is deprecated.
- `api` = `frame/runtime/legacy-api.ts` (kept for installed apps that still use it): every name it
  had in 0.6.0 (`LEGACY_API_NAMES`, frozen), but only reads answer, over the port (the parent's `legacyApi`; events
  cross only while the page listens): `homeDir`, `listProjects`, `listSessions`, `getSettings`
  (secret values blanked, `settingsForApps`), `gitStatus`, the git reads of a path that is one of the user's projects,
  and `onEvent` for `settings`, `projects`, `meta`, `deleted`, `apps`, `app-data`. Every other member rejects with
  "api.<name> is not available to apps", into the page's report. Never add a member that writes or reads files.
- The other host modules (`react`, `react/jsx-runtime`, `react-router` and its old name `react-router-dom`,
  `lucide-react`, recharts, date-fns) are the renderer's own copies.
- `composeSkill` (`../skills/compose-skill.ts`): the call of one of the app's own skills before what is typed in the chat on
  screen, never sent; only right after the user's press in that frame.
- A preview starts sessions in the project of the session it is built in; `send` creates the session with its prompt
  sent.
- Files (SDK 1.4, `AppFile`: name, type, base64 bytes): `saveFile`, `saveFiles`, `openFile` go up as frame ops
  (`shared/frame.ts`, checked by `appFileSchema`), run by `AppFrameHost` only on the user's press in the frame
  (`host/user-acts.ts`), then `apps.saveFile` / `saveFiles` / `openFile` to main (`main/files/handed-files.ts`, Electron's dialogs
  and `shell.openPath` in `main/electron.ts`). Names go through `safeAppFileName`; 50 MB a file, `saveFiles` 100
  files and 200 MB. `saveFile`: Renshi's Save dialog, the name proposed in Downloads. `saveFiles`: a folder picked,
  each file created there (`wx`), a name taken numbered ("report 2.pdf"), never written over nor through a link.
- `openFile` opens only `openableAppFile` kinds (`OPENABLE_EXTENSIONS` but zip: documents and pictures), else rejects
  with `NOT_OPENABLE` ("Save it to open it"). The copy goes in the app's data folder, `opened/<time>-<random>/`,
  swept after a day (each `openFile`; an uninstall takes the folder). `openAppSettings()` opens the installation's
  page with its Change key dialog (`CHANGE_KEY_TARGET`).
- SDK 1.6 (`docs/architecture/mail-next-plan.md`): `useAccounts`, `openAccountDialog`, `useScreenContext`, `askAgent`,
  `useToolCall`, `chat`, `useChatWorking`, `write`, `RichTextToolbar`, `RichTextEditor`'s `pictures` (`frame/CLAUDE.md`)
  and server.ts's `accounts()`, their ops in
  `shared/frame.ts`. `useToolCall`, `chat` and `useChatWorking`: `PageLink.chatPage` (`frame/runtime/tool-call.ts`),
  only in a page shown in a chat.
- A page in a chat draws what the agent wrote (its call's input), so there what may act beyond the app's own database
  runs only on the user's press in it (`AppFrameHost`, `host/CLAUDE.md`): server.ts's functions (`server`, op `call`:
  nothing says one only reads), a tool not `readOnly` (`mcp`) and a fetch other than GET/HEAD; `chat.send` sends one
  message a press. It reads freely: `readOnly` tools (`useData` over `mcp`), `db` / `useSql` /
  `useStored`, fetch's GET. An app's chat pages read through `readOnly` tools, not server.ts.
- `write` (SDK 1.6, apps with `renshi.write`): `pageWrite` checks the limits, the frame's op `write` (its id names
  `writeText` down and `writeCancel`) goes only on the user's press or a menu key the page claimed, one write each
  (`AppFrameHost`), main checks the manifest and runs 2 writes a page, 4 in all (`main/page-write.ts`), and the agents write (`writeText` of `src/features/agents/main/write.ts`).
  The kit's editor reports what the user did with it (`reportWriteOutcome`, `frame/runtime/writes.ts`): `app_write_outcome`.
- `useScreenContext` and `askAgent` (B): `frame/screen.ts`; Ask agent opens only on the user's press (or ⌘J) in the
  page, as `askAgent`'s promise says where it went (null when closed).
- Accounts (SDK 1.6): `useAccounts` reads `FrameState.accounts` (`../install/use-accounts.ts`, never a secret);
  `openAccountDialog` is op `openAccount`, run only on the user's press (`../install/CLAUDE.md`); server.ts's
  `accounts()` and `mailConnection({ account })`: `main/server/CLAUDE.md`.
