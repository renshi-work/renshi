# Apps

React code the agent writes and Renshi runs. An **app** is a folder whose `package.json` `renshi` field (`vqa` before the rename) is its manifest
(`AppManifest`: id `publisher/name`, name, `icon`, `keys`, `pages`, `views`, `mcp`, `settings`, `sdk`…) and whose `app.tsx`
exports React Router 7 `routes` (a default-exported component is a one-page app).

## Words

- **Installation** (`AppInstallation` in `Settings.apps`): one named copy of an app with its own keys, data and views.
  An app may have several (not a `single` one). Its `slug`, made of its name at install, is fixed (`shared/names.ts`).
- **View** (`AppView`): a page of an installation placed in the sidebar or in sessions (all, or some projects'). A view IS
  its path (pathname + search): the path carries everything the page needs. Where an app's may be (`places`,
  `repository`), and in which projects it is (`appInProject`): `shared/places.ts`. "All projects" means those there
  now: a project added later starts without it (`app.views.pin`, main's `pinViews`).
- **App setting** (`AppManifest.fields`, manifest `settings` as a list): drawn by Renshi, its values kept per installation
  or project, or a preview's own (`shared/setting-values.ts`). `settings: true` = the app's own `/settings` page.
  Renshi adds its own to an app with `write` (`renshi.writingAgent`, "Writing help": `shared/writing.ts`, `appFields`).
- **Preview**: the app as a session's folder artifact, before Install. `AppSource` = a preview or an installation,
  named by `appKey`.
- **Account** (manifest `accounts`, SDK 1.6: Mail's mailboxes): one set of an installation's keys. The first is its flat
  keys (account `1`), the others `AppInstallation.accounts`, each holder `<id>~<account>`: `shared/accounts.ts`.
- **Holder** (`AppHolder`): who owns keys, their checks and the servers' state: an installation, or a preview not
  installed yet. The first Install moves them over.
- **Server** (`AppServerDef`, in `mcp` by name, alone `default`): an MCP server an app gives the agents (its Tools tab): a
  vendor's (a **connector**), an npm package run here, or the app's own **tools** (`tool()` in `mcp/<name>.ts`, run in its
  program with server.ts; its pages call them too, `mcp` of `@renshi/app`).
- **App page** (`AppPageDef`, manifest `pages`): a page that shows one item, and the item's address on the web, matched by
  `shared/pages.ts`: the item's links, chips and the agent open it in a session's tab. `docs/architecture/app-pages-plan.md`.
- **App item** (`AppItemData`): anything an app hands to a chat; an Attachable of kind `app-item`.

## Where things are

Read a folder's CLAUDE.md before changing its code.

- `shared/`: types, the rules (`apps.ts`, `keys.ts`…), the `app-item` kind and the contract `appsContract` (`window.api.apps`).
- `main/`: host, settings actions, where an app lives, running it, the agent's tools (`main/CLAUDE.md`); `main/keys/`,
  `main/build/`, `main/data/`, `main/files/`, `main/connector/`, `main/sharing/` (with `main/marketplace/`).
- `renderer/`: runtime modules, hosts, views, Marketplace, install, items (`renderer/CLAUDE.md`); `renderer/item-highlight/`
  the highlight of what pages hand to the agent (Settings → Appearance; `frame/CLAUDE.md`).
- `frame/`: an app's page in its own `renshi-app://` frame, a fourth side with no `window.api` (`frame/CLAUDE.md`).
- `packages/app-sdk` (`@renshi/app-sdk`, docs/adr/0004): the frozen contract installed apps build against; its rules are
  in `renderer/runtime/CLAUDE.md`.
- The `build-app` skill: `src/features/skills/CLAUDE.md`. Notifications: `src/features/notifications/CLAUDE.md`.

## Seams

- Core gives the feature everything through hosts: `AppsHost` (`main/host.ts`, at startup), `ChatAppsHost` per chat,
  `SessionAppItemsHost` per session… Only `main/electron.ts` reads Electron.
- Outside code imports only `main/index.ts`, `renderer/index.ts` and `shared/index.ts`. The notifications never import
  apps: apps implement their hosts (`main/notification-sources.ts`, `renderer/notifications.tsx`).
- Core keeps the screens (`AppScreen`, `AppViewScreen`), the sidebar's view rows and their drag, the composer's key
  card (`AskCard` with `AppKeyFields`).

## Rules a change keeps

- Keys never leave main: pages and server.ts write `{{NAME}}`, main fills it per request, a secret only toward the
  hosts frozen when the user entered it, or into the program a `local` key names (`main/keys/CLAUDE.md`). `keyValues`,
  `keyHosts` and a preview's `installation` are main's to write: the window cannot send `MAIN_ONLY_APP_ACTIONS` (it
  renames with `app.rename`).
- Installations, views and followed repositories are `userOnly` for the agent: it builds, checks and edits apps, the
  user installs and places them; it changes the settings an app declares (`set_app_setting`). Previews' state is `internal`.
- Nothing of a shared app is on this computer, or runs, before the user presses Install; a refused or cancelled
  Install leaves nothing (`main/sharing/CLAUDE.md`). An update checks and migrates a copy of every database before it
  swaps the files; one not brought up then is migrated when its app next opens.
- The SDK surface v1 is frozen (`renderer/runtime/CLAUDE.md`).

## Trust

- An installed app is code the user chose to run; a preview runs what the agent wrote. Apps reach every user.
- Pages run in a sandboxed cross-origin `renshi-app://` frame (F03, docs/adr/0007, `frame/CLAUDE.md`), never in Renshi's
  window: no `window.api`, only the SDK's powers over the frame's port, each op parsed and run as the frame's own app
  (`AppFrameHost`). What needs the user (sending a session's first message, a drag out, keys to Renshi, a lift over the
  window) needs their press in that frame (`renderer/host/user-acts.ts`). So the keys' host binding and
  `MAIN_ONLY_APP_ACTIONS` hold against any page, and the contracts trust the window's main frame, where only Renshi's code
  runs (docs/adr/0003): its CSP runs only Renshi's own scripts (`src/main/shell/window-csp.ts`). `@renshi/app`'s deprecated
  `api` gives only reads (`frame/runtime/legacy-api.ts`).
- server.ts runs in child processes (`main/server/process.ts`): one per holder, and a throwaway one for a key check,
  `describeKeys` or Install's last look, never with Electron or main's memory. An installation's and a throwaway
  child's tier is what its code and packages name (`main/server/powers.ts`): the included apps and typical apps run
  `confined`, an app naming commands or native code `system` as before. schema.ts runs in a confined one-shot child.
  A preview's runs `confined` until the user allows more at check_app's one question (`main/CLAUDE.md`), and an app
  installed or updated from it never gets more than it had.
- An app with `"session": true` runs commands only through Renshi, in a session a call came from, never one it names; the
  variables reach the command, never its code or pages (`main/server/CLAUDE.md`).

## Included apps

One marked `preinstalled` is installed once, at launch, for a new user or one who used what it took over
(`shared/preinstalled.ts`, `main/preinstall.ts`); uninstalled, it does not come back. Testing took over the built-in tests
(`shared/testing.ts`, `main/testing.ts`; `src/features/tests/CLAUDE.md`).

`resources/apps/vqa/<name>/`: `resources/apps/CLAUDE.md`.
