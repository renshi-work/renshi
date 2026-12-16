# Apps

React code the agent writes and Renshi runs. An **app** is a folder whose `package.json` `renshi` field (`vqa` before the rename) is its manifest
(`AppManifest`: id `publisher/name`, name, `icon`, `keys`, `pages`, `mcp`, `settings`, `setup`, `sdk`, `system`) and whose `app.tsx`
exports React Router 7 `routes` (a default-exported component is a one-page app).

## Words

- **Installation** (`AppInstallation` in `Settings.apps`): one named copy of an app with its own keys, data and views.
  An app may have several.
- **View** (`AppView`): a page of an installation placed in the sidebar or in sessions' workspace tabs. A view IS its
  path (pathname + search): the path carries everything the page needs.
- **Preview**: the app as a session's folder artifact, before Install. `AppSource` = a preview or an installation,
  named by `appKey`.
- **Holder** (`AppHolder`): who owns keys, their checks and the servers' state: an installation, or a preview not
  installed yet. The first Install moves them over.
- **Server** (`AppServerDef`, in `mcp` by name, alone `default`): an MCP server an app gives the agents (its Tools tab). A
  vendor's is a **connector**; only those run yet.
- **App page** (`AppPageDef`, manifest `pages`): a page that shows one item, and the item's address on the web, matched by
  `shared/pages.ts`: the item's links, chips and the agent open it in a session's tab. A page throws
  `new Response(null, { status: 404 })` while it renders when its item does not exist. `docs/architecture/app-pages-plan.md`.
- **App item** (`AppItemData`): anything an app hands to a chat; an Attachable of kind `app-item`.

## Where things are

Read a folder's CLAUDE.md before changing its code.

- `shared/`: types, the model's rules (`apps.ts`), the keys' rules (`keys.ts`), the `app-item` kind and the contract
  `appsContract` (`window.api.apps`).
- `main/`: host, settings actions, where an app lives, running it, the agent's tools (`main/CLAUDE.md`); `main/keys/`,
  `main/build/`, `main/data/`, `main/files/`, `main/connector/`, `main/sharing/` (with `main/marketplace/`).
- `renderer/`: runtime modules, hosts, views, Marketplace, install, items (`renderer/CLAUDE.md`).
- `frame/`: an app's page in its own `renshi-app://` frame, a fourth side with no `window.api` (`frame/CLAUDE.md`).
- `packages/app-sdk` (`@renshi/app-sdk`, docs/adr/0004): the frozen contract installed apps build against; its rules are
  in `renderer/runtime/CLAUDE.md`.
- The `build-app` skill the agent follows: `src/features/skills/CLAUDE.md`. Notifications apps report:
  `src/features/notifications/CLAUDE.md`.

## Seams

- Core gives the feature everything through hosts: `AppsHost` (`main/host.ts`, once at startup), `ChatAppsHost` per
  chat, `SessionAppItemsHost` per session, `AppsHandlersHost`, `AppToolsContext`. `main/electron.ts` is the only file
  reading Electron.
- Outside code imports only `main/index.ts`, `renderer/index.ts` and `shared/index.ts`. The notifications never import
  apps: apps implement their hosts (`main/notification-sources.ts`, `renderer/notifications.tsx`).
- Core keeps the screens (`AppScreen`, `AppViewScreen`), the sidebar's view rows and their drag, the composer's key
  card (`AskCard` with `AppKeyFields`). Core's attachables compose the `app-item` kind from each side's `kind` file.

## Rules a change keeps

- Keys never leave main: pages and server.ts write `{{NAME}}`, main fills it per request, a secret only toward the
  hosts frozen when the user entered it (`main/keys/CLAUDE.md`). `keyValues`, `keyHosts` and a preview's
  `installation` are main's to write: the window cannot send `MAIN_ONLY_APP_ACTIONS` (it renames with `app.rename`).
- Installations, views and followed repositories are `userOnly` for the agent: it builds, checks and edits apps, the
  user installs and places them. Previews' state is `internal`.
- Nothing of a shared app is on this computer, or runs, before the user presses Install; a refused or cancelled
  Install leaves nothing (`main/sharing/CLAUDE.md`). An update checks and migrates a copy of every database before it
  swaps the files; a database not brought up then (a crash, a full disk) is migrated when its app next opens.
- The SDK surface v1 is frozen (`renderer/runtime/CLAUDE.md`).

## Trust

- An installed app is code the user chose to run; a preview runs what the agent wrote. Apps reach every user of a
  build: there is no "Apps (preview)" switch.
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

## Not done

- Apps in the sidebar's count.

## Included apps

`resources/apps/vqa/<name>/`, shipped as `extraResources`; `main/build/sdk.test.ts` builds them and
`pnpm typecheck:apps` checks them against the SDK.

- Linear: `/` sends on to `/issues` (with a replace: the reason `renderer/host/CLAUDE.md` times replaces), under the
  layout route `shell.tsx`, showing only the teams picked on `/settings` (none = every team). The list's query state
  (`tab`, `closed`, `group`, `order`, `filter`, `q`) is written with a replace, defaults left out; previous / next
  (j/k) follow the list named in the link's state. Key `LINEAR_API_KEY` goes as its `Authorization`; `checkKey` asks
  `viewer`. Table `issue_sessions`: the sessions linked to an issue, by Renshi (`onSession`) or Link session.
- Jira (Jira Cloud): keys `JIRA_SITE`, `JIRA_EMAIL`,
  `JIRA_TOKEN`; a token with scopes goes through api.atlassian.com. `types.ts` is the contract between its parts.
  Everything put in an address goes through `enc`: other people's text must never bring a `{{KEY}}` there.
- Jira's API has no comment replies: a reply mentions and quotes its parent and stores it in the comment property
  `vqa.parent`. Its menus never name the current value as an item. Drag to rank offers Undo on the toast.
- Odoo Project (17 to 19): `client.ts` speaks JSON-RPC up to 18 and JSON-2 from 19, asking the version without a
  key; `describeKeys` shows the fields that version needs (`ODOO_LOGIN` and `ODOO_DATABASE` up to 18, sent in the
  body). `types.ts` is the contract, `tasks.ts` the data, `news.ts` the minute's notifications (read synced with
  Odoo's inbox for an "inbox" user). On 18 and 19 only an administrator's key reads tracked values: History says the
  change's kind for others (`activity.ts`).
- Odoo's connector is Odoo's own MCP server, `{{ODOO_SITE}}/mcp`, with the same key (and `X-Odoo-Database`): Odoo 19.4+/20
  or a module adding `/mcp`; elsewhere its Tools tab says "No MCP server at this address". Odoo lists only the
  tools its administrator exposes.
- Azure DevOps (Boards): keys `ADO_ORG` (plain, the name after dev.azure.com/) and `ADO_PAT`. Writes are JSON Patch,
  their text never carrying `{{`. No connector: Microsoft's signs in with Entra ID only. People are found in Graph:
  Azure DevOps' own searches match only a name's start.
