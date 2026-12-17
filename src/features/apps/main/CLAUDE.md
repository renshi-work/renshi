# Apps, main side

The feature's words and rules: ../CLAUDE.md; a subfolder with rules of its own has a CLAUDE.md.

## Layout

- `host.ts`: `AppsHost`, given once by core (`configureApps` in src/main/index.ts): settings and `apply`, the user's
  secret variables (none may leave inside an app's files), the keychain store, projects, sessions, the contract's events…
- `keys/holders.ts` is a leaf the rest reads (whose keys, data folder and servers). `apps.ts`: an app at work (the
  version it runs, building, server.ts calls, its database, installing, reports).
- Per chat: `ChatApps` (`chat.apps`, `connector/chat-apps.ts`): the tools allowed, the server-down notices, the
  keys check_app asked. Per session: `SessionAppItems` (`session.apps`): the app items attached and sent,
  `beforeSend` tells an app once a message carries its item.
- `skills.ts`: the skills apps bring (`src/features/skills/CLAUDE.md`). `tools.ts` (building apps), `page-tools.ts`: rows
  of core's `TOOL_GROUPS`. `handlers.ts`: the contract. `notification-sources.ts`: the notifications' hosts
  (installations, and previews whose pane is up).

## Where an app lives

- Included apps: `includedAppsDir` (read-only). The user's: git repositories under `~/renshi/apps/<publisher>/<name>/`
  (`userAppsDir`; `RENSHI_APPS_DIR` in tests).
- "Install" / "Update app" on a folder artifact (`installAppFiles`): copies it to `~/renshi/apps/you/<slug>/` (all but
  `.git` replaced), gives `package.json` its id and, unless raised, the next patch version, commits (as
  Renshi when git has no identity) and bumps every installation's `updatedAt`. It refuses an app whose tables check_app
  did not check, whose migrations fail or whose skills are wrong.
- Data: `<userData>/app-data/<installation id>/`, or `preview-<session>--<artifact>/` for a preview: `data.sqlite`,
  `files/` (server.ts's `dataDir`), `backups/`. A preview made from an installed app gets a copy of its data.
- `createInstallation` fixes the slug (a taken one is refused) and makes the app's first view where the dialog said; the
  first one made from an artifact copies its preview's data and takes over its holder. `uninstallApp` removes it, its
  views, data and keys, not the app's folder; a `single` app's data stays (`uninstalled.json`) for its next installation,
  under the same id.
- `settings.ts` holds views and settings to the manifest (`viewProblem`, `settingProblem`). `settingChoices` asks
  server.ts; `settings-tools.ts` is the agent's `set_app_setting`.
- Older manifests (`LEGACY_APP_MANIFESTS`) are still read, and moved into package.json at the next Install / Update app.

## Running an app

- `runnableApp` migrates before an app is built or its server called, however the new version came, and keeps the
  last version that opened in the installation's `app/` (`keepVersion`; `.version` names it, so a launch copies
  nothing new): when a migration fails that one runs (`data/CLAUDE.md`).
- server.ts (optional) is bundled for Node with packages external. `server/server.ts` `loadServer` runs it in its
  holder's server host (`server/process.ts` `startServerHost`): `child_process.fork` of
  Electron with ELECTRON_RUN_AS_NODE (a `utilityProcess` ignores `--permission`), started on the first call, killed past
  a call's timeout (60 s, `background.run` 5 min) or after 5 idle minutes, and replaced when the code changes.
- Main binds the child's `fetch` to the holder (never what the child names), runs its notifications in the calling
  check's async context and sends `sessions()`, `projects()` and `setting()`'s values when they changed. The child is gone before
  its database is replaced: a migration (`runnableApp`, an update's `applyStaged`), a preview's fresh data, an uninstall.
- Key checks, `describeKeys`, Install's last look run server.ts in a throwaway child with scratch data
  (`withFreshServer`). schema.ts goes to Drizzle Kit in a one-shot child (`runSchema`,
  `server/schema-entry.ts`, app-schema-host.cjs beside the host's), confined: it reads only its entry, writes nothing,
  opens no database nor socket.
- Tiers `confined` / `files` (reads all, writes its data) / `system` set Node's permission flags and env; a start
  below `system` refuses over a link leading out of a folder it may use (`linkLeaving`), and a child without the
  permission model refuses the code (fail closed). `tierFor` (server.ts) picks it from `appUses` (`server/powers.ts`:
  the builtins and native code the bundle and its packages name, the packages' scan kept in `.powers.json`): none →
  `confined`, files only → `files`, commands, workers, addons, WASI, inspector or install scripts → `system`, as does an
  installation's `renshi.system` or `system` (the user's Allow, carried). Reading `process.env` gets main's variables.
- A preview's server.ts (the agent's) runs `confined` whatever it names or its `renshi.system` says, a few safe
  variables if it reads `process.env`, no package script run, until the user allows it (`AppPreviewState.allowed`):
  then `system`, as its throwaway children (`withFreshServer`'s `of`, Install's and Publish's last look too). What it
  refused is kept (`previewRefusals`: the child tells commands, workers, native code, other databases, local sockets
  and addresses; files and fetch come with failed calls). Install / Update app write the Allow as `renshi.system` true,
  else false: it then runs as its preview did. Publish carries true only.
- Inside, `server/host-entry.ts` (bundled with Drizzle by `server/host-bundle.ts` into app-server-host.cjs next to main's
  index.js, unpacked from the asar) loads the module (Drizzle and date-fns are its own: a confined child reads none of
  Renshi's node_modules), answers calls by path (`server/remote.ts`) and asks main for
  fetch and notifications; `server/guards.ts` keeps `node:sqlite` writing in the data folder, ATTACH off, sockets
  off Renshi's ports (every tier), .asar archives closed (below `system`). Process tests: Node 24+ (CI;
  locally `ELECTRON_RUN_AS_NODE=1 electron node_modules/vitest/vitest.mjs run src/features/apps/main/server/`).
- Every request an app makes, page or server.ts, goes out from main with the holder's keys filled in (`appFetch`,
  `server/fetch.ts`; `keys/CLAUDE.md`), never to Renshi's own ports, nor a confined preview's (`pageFetchScope`) to this
  computer or its network (`refuseLocal`), redirects and names resolving there included.

## The agent's tools

- `check_app` (artifacts tools): compiles, shows the preview in the Artifacts tab (`page` sets its path), waits for a
  settled report (a page change is a render), returns errors and requests (fenced: `check-report.ts`) and a
  screenshot. It writes and tries migrations, asks for missing keys, runs the notifications check once in the
  previews' center (`previewNotificationLines`) and takes `whats_new` / `merged` (`sharing/CLAUDE.md`).
- `call_app_api`: a service's API with the keys of the app being built (`path`; an installed app through `edit_app`).
  A read (`server/read-only.ts`: GET/HEAD, or a decoded GraphQL query without mutation/subscription, to the holder's
  key hosts) runs at once; anything else asks (not in Full access). `app_sql`: the preview's database. `edit_app`: an
  installed app's latest version in a session.
- `open_app_page`, `current_app_page` (on `settings` for every chat with a profile): an installation's
  pages, by web link (`renshi.pages`) or path, in tabs of the session's workspace, unasked. A path
  never brings a `{{KEY}}`, however encoded; what the page on screen (`shown-page.ts`) says goes fenced. The briefing
  names the items (`appPagesBriefing`).
- check_app's one question (`allow.ts`): when a preview runs a program (`localPrograms`: asked before it starts), its
  confinement refused something, its code names more than files (`namedNeeds`) or its packages have install scripts not
  run, it asks once with `call_app_api`'s card (Full access allows), then renders with all of Node; a Deny is kept
  (`declined`), asked again only for something new. Fetch, db and notifications never ask. A child's refusal needs a
  known power, its example a plain shape (`knownRefusal`).
