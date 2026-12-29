# The app's folder

| File | What |
|---|---|
| `package.json` | the app's name, version, npm packages, and its manifest in `renshi` (below) |
| `app.tsx` | `export const routes: RouteObject[]`: the pages |
| `*.ts`, `*.tsx`, `*.json`, `*.css` | your own files, imported as `./file` |
| `icon.svg` / `icon.png` | the app's logo, named by the manifest's `icon` (below) |
| `schema.ts`, `drizzle/` | only when the app has tables of its own: the tables (Drizzle), and the migrations Renshi writes from them (below) |
| `server.ts` | only for code that must run in Node, and the tables' queries (below) |
| `skills/<name>/SKILL.md` | only for skills the app brings to the agents (below) |

## package.json

```json
{
  "name": "sentry-errors",
  "version": "1.0.0",
  "private": true,
  "description": "Unresolved errors per release, one click from a session.",
  "dependencies": { "fuse.js": "^7.0.0" },
  "renshi": {
    "name": "Sentry errors",
    "icon": "icon.svg",
    "keys": [
      { "name": "SENTRY_TOKEN", "label": "Sentry token", "service": "Sentry", "link": "https://sentry.io/settings/account/api/auth-tokens/", "description": "An auth token with event:read" }
    ],
    "settings": true,
    "setup": true
  }
}
```

`version`: raise it for a change worth a number (1.1.0); otherwise Renshi raises the last digit at each Update app. `description`: one line. An older app has its manifest in `vqa-app.json` or a `vqa` field, and imports `@vqa/…`: move them to `renshi` and `@renshi/…` when you change that app. The `renshi` field:
- `name` (required): the app's name and the default name of an installation.
- `icon`: the app's logo, one file in the app's folder: a square SVG, or a square PNG of 256 px or more, in full colour. Draw it like a phone app's icon: the mark on its own background, filling the square, so it reads in both light and dark themes. Renshi rounds the corners and shows it everywhere the app appears, from 40 px down to about 14 px: the Marketplace card, the install dialog, the Settings sidebar, the app bar, session tabs, sidebar views. With no icon, Renshi shows the app's initial on a quiet tile. For an app that stands for a service, use that service's own mark.
- `keys`: the secrets the app needs. Each installation has its own, typed by the user in the install dialog and changed later on the installation's page in Settings; they are kept in the keychain, per installation.
  - `{ "name": "LINEAR_API_KEY", "label": "Linear API key", "service": "Linear", "link": "https://linear.app/settings/account/security", "description": "…" }`. `name` (required): the placeholder name. `label`: what the install dialog and the installation's page show. `service` (optional): the service's name, used in "Linear did not accept this key". `link` (optional): opened by "Get a key". `description` (optional).
  - Write `{{LINEAR_API_KEY}}` in a header or the address of a `fetch`, from a page or from `server.ts` (`headers: { Authorization: '{{LINEAR_API_KEY}}' }`, `Authorization: 'Bearer {{SENTRY_TOKEN}}'`, `?token={{SENTRY_TOKEN}}`): Renshi puts the value in, in main; the app's code never sees it. Not in a body. Never ask the user for the value in chat: when `check_app` finds a key with no value, Renshi asks the user for it in a card above the message box (once per key and chat) and the check goes on with it; its report says whether the key is connected, refused or skipped. A skipped key's requests fail until the user adds it with **Add key** in the app's header. The key entered while building goes with the app at its first Install.
  - What else signing in needs and is no secret (a site, an email) goes in `keys` too, with `"secret": false`: a plain field, shown to the user, filled in through the same placeholders. Renshi asks for all of an app's keys together, in their order, and changes them together. `placeholder`: an example shown in the empty field. `"format": "site"`: the field takes any link to the service and keeps its origin (`https://acme.atlassian.net`); when the user changes it, they enter the secrets again.
  - A service that signs in with Basic (Jira Cloud and Azure DevOps API tokens): `{{basic:USER_KEY:SECRET_KEY}}` is the base64 of `user:secret`. Jira's keys and a request:

```json
"keys": [
  { "name": "JIRA_SITE", "label": "Site", "service": "Jira", "secret": false, "format": "site", "placeholder": "acme.atlassian.net" },
  { "name": "JIRA_EMAIL", "label": "Email", "service": "Jira", "secret": false },
  { "name": "JIRA_TOKEN", "label": "API token", "service": "Jira", "link": "https://id.atlassian.com/manage-profile/security/api-tokens" }
]
```
```ts
fetch('{{JIRA_SITE}}/rest/api/3/myself', { headers: { Authorization: 'Basic {{basic:JIRA_EMAIL:JIRA_TOKEN}}' } })
```

  - A secret goes only to its **hosts**, over https (http only to this computer): `"hosts": ["https://api.sentry.io", "https://*.example.com", "{{JIRA_SITE}}"]` (origins without a path; `*.` covers subdomains only, with at least two labels after it; `{{SITE_KEY}}` is the value of a `format: "site"` key; `http://localhost` with no port is any port). Without `hosts`: the `link`'s host (without `www.`) and its subdomains, the origin of the `mcp` server that uses the key and every site key. Declared `hosts` replace that default. A request elsewhere fails before it leaves ("SENTRY_TOKEN only goes to sentry.io and its subdomains, not https://api.other.com"); `check_app` says where each key goes, and the user sees it under the key's field. A redirect to another origin drops the headers that held a key, and a value the service echoes back reads `{{NAME}}` again.
  - `"optional": true`: the field may stay empty, and the app installs and checks without it. A plain key then fills `{{NAME}}` as `""`, and a header it leaves empty is not sent. A secret never fills empty: a request naming it fails as for a key not entered, and an `mcp` server whose headers name it waits for it (its Tools tab asks for it, or says there is no MCP server at the address when nothing answers there); a blank field keeps the saved one.
  - `"inBody": true`: Renshi also fills that key's `{{NAME}}` in a string body (JSON-RPC sends the key, database and login in its JSON). Only such keys are filled in a body, a secret only toward its hosts as in a header. Any other text you put in a body (titles, notes, search words) must not be able to carry `{{`: escape it (in JSON, write `{` as `\u007b`).
  - Checking the keys is optional: export `checkKey`, or `checkKeys` when there are several, from `server.ts` (below). `describeKeys` shapes the fields from the site typed (below).
- `settings` as a list: the app's settings, drawn by Renshi behind the gear of its views and on its page in Settings. Prefer it to a page of your own for a few simple choices; the agent can change them too when the user asks:

```json
"settings": [
  { "id": "branch", "label": "Release branch", "type": "choice", "choices": "server", "per": "project", "empty": "Found automatically" },
  { "id": "notes", "label": "Notes", "type": "choice", "choices": [{ "value": "short", "label": "Short" }, { "value": "full", "label": "Full" }] },
  { "id": "greeting", "label": "First line", "type": "text", "description": "Starts every note" },
  { "id": "drafts", "label": "Show drafts", "type": "switch" }
]
```

  - `per: "project"`: one value per project, else one for the app. `empty`: what shows while nothing is chosen; the app then decides.
  - A page reads `useSetting('notes')` (its session's project for a `per: "project"` one), `server.ts` `setting('branch', projectPath)`; both follow a change. Nothing chosen = `undefined`, a switch = `false`.
  - `"choices": "server"`: `server.ts` exports `settingChoices(id, project)` and returns the values, or `{ value, label, hint }`.
- `settings: true`: the app has a `/settings` route. Renshi shows it as the Settings tab of the preview while you build (on the preview's database, which the first installation starts from) and on the installation's page in Settings → Apps, without Renshi's row (no Back / Forward there), so it is a plain form saving with `useStored`. Secrets go in `keys`, not there.
- `setup: true`: `/settings` must be filled before the app works; a new installation (and the preview, the first time) opens there. The other pages show an `Empty` with a link to `/settings` while it is not filled.
- `mcp` (optional): the service's own MCP server: `{ "url": "https://mcp.linear.app/mcp", "headers": { "Authorization": "Bearer {{LINEAR_API_KEY}}" } }`. For a service whose address differs per installation (a self-hosted one, such as Odoo), the url may be `{{SITE_KEY}}/mcp`, a `format: "site"` key and a path, nothing else. Renshi signs in to it with the app's keys (placeholders as in `fetch`, filled in main) as soon as `check_app` has them, already while you build it: the report says "Server: connected, n tools" or why not (a refused key means the headers are wrong or the key lacks a scope the server wants, unreachable the url). The preview's Tools tab lists the tools, and this session's chats get them from the user's next message; use them only to try what the user asked, never to change their data on your own. Once installed, every chat gets them, which the user allows tool by tool on the installation's Tools tab. Declare it only when the service publishes a Streamable HTTP MCP server, and write no tools of your own for what it does, but where it may be missing or not connected (an older version of the service, a key the user may not have): there tools of the app's own stand in for it, `"mcp": { "default": { "url": … }, "odoo": { "tools": "mcp/odoo.ts", "insteadOf": "default", "about": "…" } }`. `insteadOf` names a server of the same app with a `url`; the chats get the app's tools only while that one is not given (turned off, its key not entered, not listed yet, or any error: no server at its address, a refused key, unreachable), else the vendor's alone, never both. The Tools tab shows both cards, and the report says which is in use. Give them the vendor's tool names, arguments and answers where you can, so an agent and a skill work the same with either. When the MCP server does not take the API's key, give it a key of its own, `optional` (above), so the app still installs where the server is missing or the user has no right to it; `describeKeys` shows that field only where the server answers, and `checkKeys` tries it.
  - Odoo: its MCP server (`{{ODOO_SITE}}/mcp`) comes with saas~19.4 and 20 (and with some modules before). From saas~19.4 an API key has one **scope** and opens only what asks for that scope: RPC for the external API (`/json/2`, `/jsonrpc`, `/xmlrpc`), MCP for `/mcp`; any other is refused with a 401 that reads as a wrong key. So an Odoo app asks for two keys there: the API key (scope RPC, the default in Odoo's New API Key dialog) and the MCP key (scope MCP, a choice only where Odoo's MCP server is installed). Before 19.4 a key made in Preferences has no scope and opens both. Odoo 20 also signs MCP clients in with OAuth, which Renshi's servers do not do. Odoo Project (`vqa/odoo`) does it this way: `ODOO_MCP_KEY`, its hints "Scope: RPC" / "Optional · scope: MCP", its check against `/mcp`; before 19.4, or without an MCP key, its own tools (server `odoo`, `insteadOf: "default"`) stand in, on the API key. Agents that already have a server to the service keep theirs unless the user picks the app's.
  - An app that uses several services names each: `"mcp": { "linear": { "url": …, "headers": … }, "sentry": { … } }` (a name is a-z, 0-9 and _, at most 20 characters). Each has its own card in the Tools tab, where the user can turn it off, and its own line in the report; one whose key is missing waits for it alone. The agents know it as `<app>_<name>`, and the server named `default`, or written alone, by the app's name. Renaming one loses the choices made for its tools.
  - A service with no server of its own at an address, but one on npm: `{ "package": "@acme/mcp", "args": ["--read-only"], "env": { "ACME_TOKEN": "{{ACME_TOKEN}}" } }`, the package listed in `dependencies`, `"bin"` naming its program when it has several (Node programs only). Renshi runs it on the user's computer, one per session that uses it, stopped after 5 idle minutes; write files by relative paths, its folder is the app's data. `check_app` asks the user once before it starts, and says "could not start" with its last error. It gets only `PATH`, `HOME` and the like plus `env`: keys go there, never in `args`. A secret key written there needs `"local": true` in `keys` (the user then reads that a program on this computer gets it); one entered before that is asked again with Change key. Prefer the service's own server by `url` when there is one.
  - Tools of the app's own, for what only the app knows (its batches, its runs): `"tests": { "tools": "mcp/tests.ts", "about": "One line on when to use them", "always": true }`, written as below ("Tools for the agents"). `about` goes in the agents' briefing; `always` keeps them on hand from the start of a chat instead of behind the agent's tool search (Claude Code, Copilot): only for an app the user wants used often. `insteadOf`: the service's own server they stand in for (above).
  - `"about"` (300 characters): what the server is for, when its name does not say it. The agents read it at the start of every chat.
- `views`: the views the app brings, `[{ "name": "Releases", "path": "/", "icon": "rocket" }]` (`icon`: a lucide icon for its tab; none = the app's logo). Installing it adds the first one where the user says; without `views`, its home.
- `places`: where its views may be, `["sessions"]` or `["sidebar"]`; missing = both. An app in sessions only opens as a tab beside the chat, and its tools are only in the projects it shows in. `repository: true`: made for Git repositories, so "All projects" leaves out the others; the user may still add it to one. `single: true`: installed once at most (what it saved is kept if it is uninstalled).
- `session: true` (SDK 1.5): the app works in sessions, on their folder (tests, a build, a linter): its pages get `useSession()` and its server.ts functions the session they are called from ("The session a call comes from", below). It needs a session's tab: give it `places: ["sessions"]` (from the sidebar there is no session). Ask for it only to run or read the session's code: what the app runs gets the session's variables.
- `pages`: the app's pages that show one item, so that a link to the item in a chat opens in the app, and the agent can open it when the user asks to see it. Every app that shows items declares them; add them to one that has none when you change it. One entry per kind of item:

```json
"pages": [
  {
    "name": "Work item",
    "path": "/items/:id",
    "url": ["https://dev.azure.com/{{ADO_ORG}}/*/_workitems/edit/:id", "https://*.visualstudio.com/*/_workitems/edit/:id"]
  }
]
```

  - `name`: what the page shows, in the singular. `path`: its route with the item's parameter (`/issues/:key`, `/board?open=:id`).
  - `url`: the item's address on the web, or a list when the service has several; every parameter of `path` is in each. It starts with an origin: `https://linear.app`, `https://*.visualstudio.com` (any subdomain), or `{{SITE_KEY}}`, the value of a `format: "site"` key (`{{JIRA_SITE}}/browse/:key`). Then `:name` takes one segment or one query value, `*` any one segment, a last `/*` whatever follows, if anything (`https://linear.app/*/issue/:key/*`), and `{{NAME}}` the value of a plain key (`secret: false`), as a whole segment. Query values you name must be there (`?selectedIssue=:key`), others are ignored, like the hash.
  - A plain key keeps the links of another organization out of this installation (above, `ADO_ORG`). Write `*` in its place when the app has no such key, or shows every organization's items.
  - Take the addresses from real ones (the API's `url` field, what the user pastes), never from memory. First the one that says all of the item's address. No `url` at all when the item has none: the agent still opens it by its `path`.
  - Lists, boards and `/settings` are not declared. `check_app` refuses an entry that breaks these rules and says which.
- `sdk` (optional): the range of Renshi's app SDK the app needs (`"^1"`; missing = `^1`). Renshi refuses to run an app whose range it does not meet and says so; leave it out unless the app uses something a later SDK added.
- `id` is set by Renshi when it installs the app: leave it out.

The app can be installed several times (two Linear workspaces, two Jira sites), each with its own keys: the Marketplace card's Open menu has "Add another…", and the second one is named "Linear 2" by default (the user can rename it). Never hard-code a site, team, project or organization: let the user pick it on the page (into the path) or in `/settings`.

# Routes and paths

```tsx
// app.tsx
import { Navigate, type RouteObject } from 'react-router'
import { IssueList } from './list'
import { IssuePage } from './detail'
import { Settings } from './settings'

export const routes: RouteObject[] = [
  { path: '/', element: <Navigate to="/issues" replace /> },
  { path: '/issues', element: <IssueList /> },
  { path: '/issues/:key', element: <IssuePage /> },
  { path: '/settings', element: <Settings /> }
]
```

Each place that shows the app runs its own memory router; Renshi draws its row above it (icon, name, Back, Forward, Reload, the page's path, Add as view, ⋯). From `react-router`: `Link`, `useNavigate`, `useParams`, `useSearchParams`, `useLocation`, `Navigate`, `Outlet` (shared parts of nested routes, like a loader for a list and its items). A path no route matches shows Renshi's "This page does not exist".

**A page is its path.** Renshi saves a view as the path with its query and reopens it from that alone, with no other state: the tab, filters, grouping, sort, search and the open item all live in `pathname` + `search`. Readable params (`?group=status&filter=priority:high`, words not ids when the API allows), the defaults left out, so the plain page is just `/issues`. Read them with `useSearchParams` and fall back to the default on an unknown value. A page opened straight at its path (a saved view, a link) must work.

```tsx
const [params, setParams] = useSearchParams()
const group = params.get('group') ?? 'status'
const setGroup = (g: string) =>
  setParams((p) => {
    if (g === 'status') p.delete('group')
    else p.set('group', g)
    return p
  }, { replace: true })
```

**An item that is not there**: an item's page (one of the manifest's `pages`) throws `new Response(null, { status: 404 })` from the component, while it renders (never from an event, an effect or the load), once the service has answered that the item does not exist or that the user may not see it. Renshi shows "This item can't be opened" over the page, with Try again. Have the load return `null` for it. No connection, a refused key or any other error is not a 404: it keeps its own message on the page.

```tsx
const { data: item, error, loading } = useQuery(() => loadItem(key), [key]) // null: no such item
if (item === null && !loading) throw new Response(null, { status: 404 })
```

With `key` in `useQuery`'s options, a kept `null` would be thrown before the page asks again, and Try again would change nothing: throw only once this page has asked.

```tsx
const { data: item, error, loading } = useQuery(() => loadItem(key), [key], { key: 'item' })
const [asked, setAsked] = useState<string>()
useEffect(() => setAsked(key), [key]) // after useQuery
if (item === null && asked === key && !loading) throw new Response(null, { status: 404 })
```

**Push or replace:**
- `navigate('/issues/ENG-12')` (or a `Link`): a new page, one Back step. Opening an item.
- `navigate(to, { replace: true })` / `setParams(next, { replace: true })`: the same page refined, no Back step. A filter, tab, sort, search, previous / next item.
- Several params at once (Clear filters) in one navigation: `navigate({ search: '' }, { replace: true })`. Two setters in one click: the second wins.
- A search field types into its own `useState` and writes the query with `replace` on each change (a router update per key would move the caret).
- Esc on a detail page goes back: `navigate(-1)` when it was opened from the app (pass `state` when opening it: `navigate(to, { state: { list: location.search } })`), else to its parent path (`navigate('/issues')`): a view or a link can open it first (layouts.md, recipe 8).

`location.state` may carry what came with a link (the list an item was opened from, for previous / next), but the page must also work without it.

# What an app can import

| Module | What |
|---|---|
| `react`, `react-dom` | the app's own React 19 (`createPortal`, `flushSync`…) |
| `react-router` | React Router 7 |
| `@renshi/ui` | every shadcn/ui component with Renshi's theme, `AppToolbar`, `ViewLayout…`, `toast`, `cn()` (see components.md) |
| `@renshi/app` | Renshi (below) |
| `lucide-react` | icons: `<BugIcon />`, `<PlayIcon />`… |
| `recharts` | charts, with `ChartContainer` from `@renshi/ui` (layouts.md) |
| `date-fns` | dates: `formatDistanceToNow`, `differenceInDays`… |
| `./file` | your own files in the app's folder (.ts, .tsx, .json, .css) |
| `drizzle-orm`, `drizzle-orm/sqlite-core`, `drizzle-orm/node-sqlite` | the app's own tables, in `schema.ts` and `server.ts` only (below) |
| `zod` | a tool's `input`, in `mcp/` and `server.ts` only ("Tools for the agents", below) |
| any npm package | listed in the app's `package.json` `dependencies` at a registry version (`"^7.0.0"`, `"latest"`; never a git, file or URL spec: refused); Renshi installs it with npm at the next `check_app` (never run npm in the folder). Browser packages in the pages, Node packages in `server.ts`. Never a UI kit, a router or a second React. |

# `@renshi/app`

## Data
- `fetch(url, init)`: the browser's `fetch`, made by Renshi. `{{NAME}}` in a header or the address is replaced by the installation's key (see `keys`); the response is the API's own. Check `res.ok` and throw with the body when not, so the error shows.
- `fetchDataUrl(url, { headers }?)` → the picture at that address as a `data:` URL for an `<img>`: for pictures only the app's keys open (attachments, avatars). Pictures only, 20 MB at most; it throws otherwise. The keys never follow a redirect to another host.
- `useQuery(async () => data, deps?, { key?, fresh? }?)` → `{ data, error, loading, reload }`. Runs now, when `deps` change, on `reload()`, and on Renshi's Reload. `loading` stays true during a reload while `data` keeps the previous result: show the skeleton only when there is no data yet.
  - `key` (SDK 1.1): the answer is kept for the installation while Renshi runs, by `key` and `deps` (JSON values). Every page asking the same (the view in the sidebar, the same view in a session, a page opened again) shows it at once and asks again quietly. Give one to the loads of lists and items the user goes back to. A load whose answer depends on something outside `deps` must not have one.
  - `fresh`: ms during which a kept answer is shown without asking again (default 0). For what rarely changes: the user, teams, labels, statuses (minutes, not hours).
- `useRefresh()`: a number that changes on each reload, for effects outside `useQuery`.

```tsx
const { data, error, loading } = useQuery(async () => {
  const res = await fetch('https://api.linear.app/graphql', {
    method: 'POST',
    headers: { Authorization: '{{LINEAR_API_KEY}}', 'Content-Type': 'application/json' },
    body: JSON.stringify({ query: 'query { viewer { assignedIssues(first: 100, filter: { state: { type: { nin: ["completed", "canceled"] } } }) { nodes { id identifier title url priority state { name type } } } } }' })
  })
  const json = await res.json()
  if (!res.ok || json.errors) throw new Error(JSON.stringify(json.errors ?? json))
  return json.data.viewer.assignedIssues.nodes as Issue[]
})
```

Load what a page needs in one query when the API allows it, page through when it does not (Jira `nextPageToken`, Linear `pageInfo`), and stop at a sensible limit (500). A page that depends on its query passes the params as `deps`.

Looking at the data first, with `call_app_api` (the keys go in `headers`, as in the app):
- Jira fields and custom field ids (story points, sprint): `GET <jira>/rest/api/3/field`
- Jira search: `GET <jira>/rest/api/3/search/jql?jql=<url-encoded JQL>&fields=summary,status,assignee,priority,customfield_10016&maxResults=50` (Data Center: `/rest/api/2/search`)
- Linear: `POST https://api.linear.app/graphql` with `{"query": "…"}`
- GitHub: `GET https://api.github.com/search/issues?q=…`
- `path: "<folder>"`: with the keys of the app you are building. An installed app: `edit_app`, then `path`.

## The page
- `setTitle(title)`: the page's name ("Assigned", "ENG-12 Login fails"). The user's "Add as view" names the new view with it, and an item opened in a session has it on its tab: start an item's with its key, then its title, and give the key alone until it has loaded. Call it in an effect on every page, with what the page shows.
- `useEmbedded()`: whether the page shows inside Renshi's Notifications screen. `AppToolbar` draws nothing there (Renshi's bar has the title and the actions) and a link to another page opens the app full window. The pane is narrow (about 500 px), so put a sidebar's content under the title, and add no window-level key handlers (j / k, Esc): `useCommands`' keys do nothing there.
- `setCount(n)`: the number on a sidebar view's logo in the sidebar's footer bar (and on its row in the bar's ⋯ menu). Count what waits for the user (not everything loaded); `undefined` hides it.

## What the page can do: `useCommands` (SDK 1.3)
- `useCommands(groups)` (an app using it says `"sdk": "^1.3"`): what the user can do on the page now, as titled groups of `{ id, label, icon?, keys?, run }`. From that one declaration Renshi lists them in ⌘K (the page's groups first, each row with its key), runs their keys on the page, shows them on its `?` sheet, and lists the keys in Settings → Shortcuts. Never listen to keys yourself (`keydown` on `window` or `document`): declare them here.
  - Call it in each component that owns actions, with what it shows now; it is declared again each render and taken back when the component unmounts. A page's groups come before its layout's: the conversation's "This conversation", then the shell's "Mail".
  - `title`: what the group acts on, in sentence case ("This conversation", "3 conversations", "Mail"); ⌘K shows it lower case after the app's name when searching ("Mail · this conversation").
  - `id`: stable for the same action across pages and groups (`'archive'`): Renshi remembers the user's recent picks by it. `label`: starts with the verb, and says the state it leads to ("Mark as unread" on a read item). `icon`: a lucide name in kebab case (`'reply-all'`).
  - `keys`: one key or a list (`['enter', 'o']`): a key with shift or not (`'e'`, `'shift+u'`, `'#'`, `'?'`, `'/'`, `'enter'`, `'esc'`, `'up'`), or two in a row (`'g i'`, shown "G then I", the second within a second). Letters in lower case; a character that is not a letter is the one typed (`'#'`, not `'shift+3'`). Never `mod`, `ctrl` or `alt`: those are Renshi's, such a key is dropped. A key that starts a sequence (`g`) is no key of its own.
  - The keys work while the page has the keyboard, never while the user types in a field or a menu or dialog of the page is open, and not in Notifications (`useEmbedded()`). Enter and Space on a focused button press the button. `?` opens Renshi's sheet of the keys unless a command has it.
  - `run()`: what the command does, the same as the page's button for it. An error it throws goes in the page's report.

```tsx
useCommands([
  {
    title: 'This conversation',
    commands: [
      { id: 'reply', label: 'Reply', icon: 'reply', keys: 'r', run: () => setReplying(true) },
      { id: 'archive', label: 'Archive', icon: 'archive', keys: 'e', run: archive },
      { id: 'read', label: unread ? 'Mark as read' : 'Mark as unread', icon: 'mail', keys: unread ? 'shift+i' : 'shift+u', run: toggleRead }
    ]
  },
  { title: 'Mail', commands: [{ id: 'inbox', label: 'Go to Inbox', icon: 'inbox', keys: 'g i', run: () => navigate('/inbox') }] }
])
```

## Sessions and chats
- An **item** is what the app hands to Renshi, the same shape for an issue, a comment, a test run or anything else:
  `{ title, id?, key?, kind?, meta?, text, url?, path? }`. It becomes a pill in the chat's message box (the app's logo, the key in
  mono, the title) that goes to the agent with that message; Renshi adds which app and installation it came from.
  - `id`: the service's id for it, which never changes; never shown, given back to `onSession` (below).
  - `key`: its short id (`ENG-12`), shown before the title; a chat whose first message carries one is named after it.
  - `kind`: what it is, one word (`Issue`, `Comment`, `Test run`). `meta`: one line about it (`In Review · High · Mara Keller`).
  - `text`: what the agent gets, the content as the page has it now: for an issue its description, status, priority,
    assignee, labels, comments when loaded, and link (markdown). Build it from what the page already loaded: never fetch on
    drag. The pill's card shows its start, so put the description first.
  - `url`: its page on the web. `path`: its page in this app (`/issues/ENG-12`): a click on the pill opens it there.
  - `file` (SDK 1.4, `"sdk": "^1.4"`): an item that IS a file (an email's attachment): `{ name, type?, data }`, its bytes as base64, 50 MB at most. It goes into the chat as the file itself (an upload the agent reads), not as a pill of the app; `title` is still required (the file's name). Attach it, start a session with it or drag it only from the user's press, with the bytes already loaded.
  - Offer items on rows and pages, and on their sub-objects (comments) too: `const item = issueItem(issue)` in data.ts, used everywhere below.
- `startSession(item, options?)`: opens a new Renshi session with the item's pill in the composer, followed by `options.prompt`,
  for the user to send.
  - `item`: an item, or `null` for a session on no item (then `prompt` is required).
  - `options.prompt`: the words after the pill. Offer the actions that make sense, each with its prompt: "Test it", "Write test cases for it", "Reproduce this bug", "Review its acceptance criteria".
  - `options.project`: a project's `path`, only when the user chose it in the app (layouts.md, recipe 6). Without it Renshi asks which project, the likely one first: never pass a guess.
  - `options.send`: `true` sends the first message at once (the agent starts working), when the user's press in the page started it; in the preview, and when the page calls it on its own, the message waits in the composer.
  - It returns a promise of the new session's id (`undefined` when none started: the user may dismiss the question). To keep which sessions work on an item, export `onSession` (server.ts), never save it here.
- `useLinkedSessions()` → `(item: { key }) => { id, title, status, unread }[]`: the sessions on one of the app's items, by the item's `key` (started on it with `startSession`, or with it attached). `status` is `'running'`, `'waiting'` (on the user), `'error'` or `'idle'`. Renshi shows an idle session green while `unread`, else grey (`StatusDot status="off"`).
- `useSessions()` → every session: `{ id, title, status, unread, project, createdAt }`.
- `openSession(id)`: shows that session.
- `openUrl(url)`: opens a page in the user's browser.
- With `session: true` (SDK 1.5), in a session's tab:
  - `useSession()` → `{ id, title, project, branch?, environments: { id, name, session? }[], changed }`, followed as it changes; `undefined` in the sidebar and before the session's first message. `changed` moves when the session's files change (not those git ignores): put it in a query's `deps` to ask again ("3 files changed since").
  - `openVariables(names, environment?)` → Renshi's dialog where the user enters these variables' values, for an environment's id (else the session's own). `openEnvironments()` → the project's environments in Settings ("Edit environments…"). Both only from a press. The page never sees a value.
- The app's files (SDK 1.5). A path is the absolute one server.ts has (`dataDir`, a session's `filesDir`) or one relative to `dataDir`: store the relative one, it stays right in every copy of the app.
  - `fileUrl(path)` → an address for `<img>`, `<video>` or `<audio>` (png, jpeg, gif, webp, mp4, webm, mp3, m4a, wav, ogg; a video seeks). Call it while rendering and never store it: it ends with the page. HTML, SVG and PDF are not served.
  - `readFile(path)` → the text of a file, 1 MB at most (a log); for a bigger one, return the part you need from server.ts.
  - `showInFiles(path, { line }?)` → a file or folder of the session in its Files tab, `path` absolute or relative to the session's folder. Only from a press, in a page shown in a session: it rejects with the reason otherwise, so show that (`toast.error`).
  - `showInFolder(path)` → one of these files in the file manager, from a press.
- Into a chat:
  - `draggable(item)`: props for an element the user drags onto a chat's message box: `<div {...draggable(issueItem(issue))}>`. The pill lands where it is dropped. Not on a `Link` or `<a>`: a link drags its own address too. A draggable row opens with `onClick={() => navigate(…)}`.
  - `<AttachToChatButton item={item} size? variant? iconOnly? />` (SDK 1.3, `"sdk": "^1.3"`): "Attach to chat" with a paperclip, for an item's page or toolbar and for a selection. With no chat in progress its press starts a session with the item (its tooltip says "Start a session with this ‹kind›"); when the only chat in progress is the one on screen it goes there; otherwise it shows a chevron and its press lists "New session", then "Chats in progress", each with its status dot and its project, the one on screen first. Into a chat not on screen the page stays and a toast "Attached" names the chat, with Open. `size`: `'xs'`, `'sm'` (default) or `'default'`; `variant`: `'ghost'` (default, in a toolbar) or `'outline'` (beside outlined buttons); `iconOnly`: the paperclip alone, for a narrow toolbar. The pill lands at the end of the message. Prefer it to your own button: the choice and the chats are Renshi's.
  - `<AttachToChatMenuItem object={item} />`: the same choice inside a `DropdownMenuContent` (an item's ⋯): one item when its press has one place to go, else a submenu of "New session" and the chats in progress. Only in a `DropdownMenu`. Use it where the item has a ⋯ menu and no room for the button.
  - `attachToChat(item, chat?)`: the same from code: into the chat given (an id), else the one on screen; with none on screen, or `'new'` (SDK 1.3), a new session starts with it.
  - An item may bring `files` (up to 10 of 50 MB, 100 MB in all) and `image` (its picture on the pill, 8 MB): paths of the app's files as above, copied when it is attached; the agent is told where the copies are. A file that cannot come is left out, and the user and the agent are told.
  - `problems` (SDK 1.5): how many things went wrong in it (a batch's failed tests); above 0 its pill has a red dot. Set it as it is when handed over: the pill keeps it.
  - `composeSkill(name, { text }?)`: writes the call of one of the app's own skills (below), then `text`, in the message box of the chat on screen, before what is typed; the user sends it. Only from a press (`onClick`), else it throws. → a promise of `'written'`, `'off'` (the user turned the skill off: say so, and that Settings → Skills turns it on) or `undefined` (no chat on screen).
  - `useChatOnScreen()`: whether a chat is on screen, so whether `attachToChat(item)` goes into one rather than starting a session.

## Renshi
- `useProjects()` → `Project[]`: the user's local projects (`{ path, name, git, github?, addedAt }`), most recent first. `path` identifies a project everywhere.
- The installation's views (the pages the user put in the sidebar or in the sessions). In a preview there are none, and these do nothing:
  - `useAppViews()` → `{ id, name, place, project?, path }[]`: `place` is `'sidebar'` or `'sessions'`, `path` the page it opens.
  - `addAppView({ name, path, place? })`: opens Renshi's Add view dialog, filled in; the user adds the view. Not on the `/settings` page nor in Notifications.
  - `renameAppView(id, name, path?)` (`path` when the page's own path changed with its name), `removeAppView(id)`.
- `openAppSettings()`: the installation's page in Settings with its Change key dialog open (SDK 1.4; before, the page alone), for a "Change key" button on a refused request or on the app's own `/settings`. Nothing in a preview.

## Files (SDK 1.4)
A file is `{ name, type?, data }`: its name (Renshi makes it safe: no folder, no leading dot), its media type (`application/pdf`), its bytes as base64. 50 MB a file. The page never names a path: the user picks where, or Renshi does. Each call needs the user's press in the page (a click handler), within a few seconds. When the bytes must be fetched first (an attachment), pass the promise itself, `openFile(download())`, not its result: Renshi takes the press at once and the file when it arrives, within 2 minutes.
- `saveFile(file)` → `Promise<boolean>`: Renshi's Save dialog, the name proposed, in Downloads; `false` when the user cancels.
- `saveFiles(files)` → `Promise<boolean>`: a folder the user picks, each file saved there under its name, a name already taken numbered ("report 2.pdf"): nothing is written over. 100 files, 200 MB in all.
- `openFile(file)` → `Promise<void>`: opens a document or a picture (PDF, images, text, CSV, JSON, Office files) in the computer's app for it. Any other kind (a program, a script, HTML, an archive, no extension) rejects with "Renshi opens only documents and pictures from an app. Save it to open it.": show that, and offer Save.
- An item that is a file: `file` on the item (above).
- `currentProject`: the path of the project the app is being built in (its preview); `undefined` once installed.
- `api` is not available: use the helpers above.

## Skills the app brings
A skill is a method the agents follow: `skills/set-up/SKILL.md`, with text files beside it (`skills/set-up/practices.md`) that it tells them to read. Once the app is installed every chat has it, as `<app>:set-up` (`testing:set-up` for an installation named Testing); while you build, this session's chats have it after `check_app`.

```md
---
name: set-up
description: Sets up end-to-end tests in a project (config, sign-in, first test). Use when the user asks to add or set up tests.
---

Read practices.md next to this file first. Then…
```

- `name` is the folder's: lowercase letters, digits and hyphens; Renshi adds the app's. `description`: what it does and when to use it, the agent decides from it alone (1,024 characters at most).
- Text files only, 256 KB each; no links to other files of the computer. `check_app` says what is wrong, and Install waits until it is right.
- Name a tool of the app's connector by its server: `{{mcp.default}}` is the name the agents know it by in this installation. Never a key: `{{LINEAR_API_KEY}}` is filled in requests only.
- Give a button of a page to a skill with `composeSkill`.

## The app's own data
Each installation has its own SQLite database, kept by Renshi: what the app knows that the service does not hold (the project picked for a ticket, a triage note, a checklist, its settings), keyed by the item's key and joined with the fetched items when rendering. The preview has its own; the first installation made from the artifact starts with a copy of it.
Never copy what you fetch into it: the service's data is loaded live with `useQuery` every time. The only exceptions: a history the service does not keep (a daily count for a trend chart), or a cache for an API too slow to call on each load. What defines the page goes in the path, not here.
- `useStored(name, initial)` → `[value, setValue, loaded]`: like `useState`, saved in the database (table `vqa_kv`, the value as JSON). The simplest way to keep a map such as `{ [ticketKey]: projectPath }`, folded groups, or the `/settings` form. `loaded` is false until the saved value was read.
- **Tables**: anything with several fields, or that links things together (the sessions working on a ticket, notes with their history). Declare them in `schema.ts` with Drizzle, query them in `server.ts`, read them with `useData`.
- `useData(load, deps?)` → `{ data, error, loading, reload }`: `useQuery` for the app's own data; `load` runs again whenever the database changes, from any of the app's pages. It only reads.

```ts
// schema.ts (imports drizzle-orm and its sqlite-core only)
import { integer, sqliteTable, text } from 'drizzle-orm/sqlite-core'
export const notes = sqliteTable('notes', {
  id: integer('id').primaryKey(),
  issueId: text('issue_id').notNull(),
  body: text('body').notNull(),
  at: integer('at', { mode: 'timestamp_ms' }).notNull()
})
```

```ts
// server.ts
import { sqlite } from '@renshi/server'
import { desc } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/node-sqlite'
import { notes } from './schema'

const db = drizzle({ client: sqlite })
export const allNotes = () => db.select().from(notes).orderBy(desc(notes.at))
export const addNote = (issueId: string, body: string) => db.insert(notes).values({ issueId, body, at: new Date() })
```

```tsx
const notes = useData<Note[]>(() => server.allNotes())
<Button onClick={() => server.addNote(issue.id, text)}>Add</Button>
```

**Migrations are Renshi's job.** After changing `schema.ts`, call `check_app`: it writes the migration into `drizzle/`, tries it on a copy of the data of every installation, and runs it on the preview. Once the user clicks Update app, each installation runs it before it opens, with a backup. So:
- Never create or change tables with SQL (`db.exec`, `app_sql`), never run Drizzle Kit.
- When `check_app` asks whether something was renamed, answer with its `renamed` parameter; a wrong answer loses the user's data.
- A new required column needs a `default`, or existing rows make the migration fail.
- A migration that ran on someone's data never changes again: change `schema.ts` for a new one. One that still fails can be corrected (data to move or clean goes in its `migration.sql`, statements separated by `--> statement-breakpoint`).
- An older app that made its tables with SQL: declare them as they are, then make its first migration `CREATE TABLE IF NOT EXISTS`.

Simple SQL from a page is there too: `db.query(sql, params?)` → rows, `db.run(sql, params?)` → `{ changes, lastInsertRowid }`, `useSql(sql, params?, deps?)` → like `useData`. `params`: an array for `?`, an object for `:name`.

## server.ts: code that runs in Renshi (Node)
For what a page cannot do: a team database (Postgres, MySQL), files on the computer, a command line, a Node-only npm package. Put a `server.ts` at the top of the app's folder; its exported functions run in a Node process of its own, and a page calls them as `await server.name(...args)` (arguments and result cross as JSON). Its packages come from the same `package.json`. It is rebuilt with the app; a change shows at the next check.

```ts
// server.ts
import { db, fetch, projects } from '@renshi/server'
import { execFileSync } from 'node:child_process'

export async function branches(projectPath: string) {
  return execFileSync('git', ['branch', '--format=%(refname:short)'], { cwd: projectPath, encoding: 'utf8' }).split('\n').filter(Boolean)
}
```

```tsx
// list.tsx
import { server, useQuery } from '@renshi/app'
const { data } = useQuery(() => server.branches(project), [project])
```

`@renshi/server` gives:
- `db`: the same database as the pages', synchronous here (`db.query(sql, params)` returns the rows).
- `fetch(url, init)`: like the pages', with the installation's `{{NAME}}` keys.
- `sqlite`: its connection, for Drizzle.
- `setting(id, project?)`: a setting of the manifest's list (above).
- `projects()`: the user's projects; `sessions()`: Renshi's sessions (`{ id, title, project }`, and `folder`, where it works, for an app with `"session": true`).
- `notifications`: what the app reports to the user ("Background checks and notifications", below).
- `dir`: the app's folder; `dataDir`: a folder for files the installation keeps.
- `mailConnection({ protocol: 'imap' | 'smtp', server, user, password })` (SDK 1.4): a mailbox's connection, already encrypted and signed in by Renshi, so the password never reaches the app. Write keys as `{{NAME}}` (`server: '{{IMAP_SERVER}}'`, `password: '{{MAIL_PASSWORD}}'`); the secret's `hosts` name the servers it may go to, `"imaps://{{IMAP_SERVER}}"` and `"smtps://{{SMTP_SERVER}}"` (a plain key holding `host` or `host:port`). It resolves to a stream that starts with `* PREAUTH …` / `220 …`, whose `user` is who it signed in as (the mailbox's address, for a From; absent when `user` held a secret) and `server` the server reached, as people write it (`imap.example.com`, its port when not the usual one: for a settings page that shows where the mailbox is): give it to ImapFlow as `transport: { connect: (_o, done) => { mailConnection(…).then((s) => done(null, s), done) } }` (or open it first and return it), and to Nodemailer as `getSocket: (_o, cb) => mailConnection(…).then((connection) => cb(null, { connection, secured: true }), cb)`. `imapflow`, `nodemailer` and `postal-mime` are Renshi's own: list them in `dependencies`, nothing is installed. A failure's `code`: `MAIL_PASSWORD` (`message`: "‹server› refused the sign-in: ‹its words›"), `MAIL_SERVER`, `MAIL_UNREACHABLE` (SDK 1.7: no such server, the network down, the connection refused or cut, closed before the greeting, no answer in time; these connection failures reported `MAIL_SERVER` before 1.7, so treat both as offline), `MAIL_CERTIFICATE`, `MAIL_REFUSED`, `MAIL_NO_KEY`. Only this computer may answer unencrypted (a local bridge).
- `mailServers(address)` (SDK 1.4): the servers of an email address, `{ provider?, imap?, smtp?, source }` (`'provider'`, `'dns'`, `'guess'` or `'none'`; Microsoft is named with no servers: its mailboxes need its own sign-in).
Everything else is Node: `node:fs`, `node:child_process`, any package. While you build the app, its server.ts keeps to its own folder, its packages and `dataDir`: running a command, reading or writing files elsewhere, native code, a local socket, a service on this computer or its network (`localhost`, `192.168.…`, by `fetch` too) and its packages' install scripts first need the user's yes. `check_app` asks the user once when the app tries one of them or its code names a command, native code or workers (until then the call fails with `ERR_ACCESS_DENIED`) and says what was answered; an app that only uses `fetch`, `db` and `notifications` never asks. Installed, it keeps what the user answered: allowed, all of Node; otherwise its own folders, as while you build it. Keep calls short and `await` the I/O: a call that runs past a minute is stopped.

### Sessions on an item
Renshi starts sessions on the app's items from places the app does not see (a notification, a drag onto a chat). `server.ts` may export `onSession(item, session)`: Renshi calls it when a session is started on one of the app's items, and when a message carrying one is sent. `item` is the item as the app made it (`id`, `key`, `kind`…), `session` is `{ id, title, project }`. Save the link there and nowhere else; the same pair may come twice.

```ts
// server.ts (issueSessions: a table of schema.ts with the pair as its primary key)
export const onSession = async (item, session) => {
  if (item.kind !== 'Issue') return
  await db.insert(issueSessions).values({ issueId: item.id, sessionId: session.id }).onConflictDoNothing()
}
```

The pages read the links with `useData` and their titles and status live with `useSessions()`. When nothing needs saving, `useLinkedSessions()` is enough.

### The session a call comes from (SDK 1.5)
With `session: true` in the manifest, each exported function gets one more argument after its own: `{ session, caller, signal }`. `caller` is `{ kind: 'page' }` or `{ kind: 'agent', chat }`; `signal` fires when the page closes, the agent's turn stops, or the call runs over its time. `session` is the session whose tab called (undefined from the sidebar): its `id`, `title`, `project`, `branch`, `environments`, and
- `folder`: its folder (a worktree, or the project's own); `filesDir`: the app's own folder in the session's files, deleted with it, readable by its agents, shown by `fileUrl`. Write results there; keep paths relative to it.
- `run({ command, args, env, environment, cwd, log, key, title })` → `{ id, done, stop() }`: Renshi runs the program in the session's folder with the session's variables (or `environment`'s), its output into `log` (a file of `dataDir` or `filesDir`). Never `node:child_process`: this one is stopped with the session, asks the user when an agent's call runs code after it changed files, and keeps the variables out of the app. A second job of the same `key` in the session is refused. `done` gives `{ code, stopped?, error? }`. `title` is what the user's card says ("Run 3 tests").
- `variables(environment?)` → `{ name, set }[]`: the names a command gets, never a value. `mark()` → a mark of the folder now; `changedSince(mark)` → the files changed since, with their lines.
- While a job runs, the pages' `useData` follow what server.ts saves. If the app's process ends, its jobs stop: export `onJobsLost(jobs)` (`{ id, session, key?, title? }[]`) to mark them stopped when it starts again; `onSessionDeleted(id)` to drop what it kept for a session.
While you build it, `run` and `variables` need the user's yes, which `check_app` asks once. An app that only runs its commands this way needs no `node:child_process` and keeps to its own folders.

### Tools for the agents (SDK 1.5)
An app gives the agents tools of its own with a module per server of `mcp` (`"tools": "mcp/tests.ts"`): each export made with `tool()` is a tool, named by its export (a-z, 0-9, `_`). It runs in the same Node process as `server.ts`, so both share their state; an app with only `mcp/` needs no `server.ts`.

```ts
// mcp/tests.ts
import { tool } from '@renshi/server'
import { z } from 'zod'

export const run_tests = tool({
  title: 'Run tests',
  description: 'Run the tests the user names, then wait for their results.', // the agent reads it to know when to call it
  input: z.object({ all: z.boolean().optional().describe('Every test') }),
  asks: 'command',
  async run({ all }, { session, caller, signal }) { /* … */ return batch },
  forAgent: (batch) => ({ text: summary(batch), images: [batch.picture], files: [{ path: batch.video }], open: { label: 'Show in Testing', path: `/batches/${batch.number}` } })
})
```

- Renshi checks the input against `input` (a `z.object`) before `run`; a call that does not fit fails with zod's words. Its second argument is the call's context, as above (`session` with `session: true`).
- `forAgent` is what the agent reads: `text`, and `images` (paths of the app's files). Without it the agent reads the result as JSON. `files` and `open` are for the person only: the chat's row shows the files (pictures and videos small) and a button opening `open.path` in the app beside the chat. Every path must be the app's own (`dataDir`, `filesDir`); another is left out.
- `asks`: `never` (a `readOnly: true` tool's default), `each` call (any other's), or `command` for a tool that runs the project's code with `session.run`: then the user is asked as for the agent's commands, once after it changed files. The user changes it per tool in the Tools tab. A page's call never asks.
- A page calls them as `await mcp.tests.run_tests({ all: true })` (`mcp` of `@renshi/app`; the result is `run`'s, not `forAgent`'s), with no time limit while it is open. Typed when the app says so once: `declare module '@renshi/app-sdk' { interface AppMcpServers { tests: typeof import('./mcp/tests') } }`.
- `check_app` builds them, says "Server tests: built, n tools" and what is wrong (an export not made with `tool()`, an input that is no object); this session's chats get them from the user's next message, to try what the user asked.

### Checking a key (optional)
`server.ts` may export `checkKey(name: string, value: string)`, returning `{ ok: false }` or `{ ok: true, account?: string, user?: string }`. Its `value` is the key's placeholder (`{{LINEAR_API_KEY}}`), never the secret: send it as is through `fetch` from `@renshi/server` (`Authorization: value`), which fills it toward the key's hosts. Renshi runs it when the user enters the key while you build the app, at install, when the user changes the key, and when Renshi starts.
- `ok: false`: "‹service› did not accept this key" in the install dialog, "‹service› no longer accepts this key" on the installation's page, with a dot on its Settings row.
- `account` / `user`: "Connected to ‹account› as ‹user›" (or "Connected to ‹account›", or "Connected as ‹user›"); `ok: true` with neither: "Connected".
- If it throws (offline), Renshi keeps the previous state.
- An app with several keys exports `checkKeys()` instead. It gets no values: it calls the service with placeholders, filled in with what the user entered, and returns the same. Renshi runs it once for all of them; a refusal shows under the secret one ("Jira did not accept this email and token."), or under the one it names: `{ ok: false, key: 'JIRA_SITE' }` says "No Jira at this site." under Site. `line` replaces Renshi's sentence: `{ ok: false, key: 'ODOO_SITE', line: 'This Odoo plan has no API.' }`. `away: true` (SDK 1.7) says the service could not be reached, not refused (a mail server's `MAIL_UNREACHABLE`): Renshi's own re-checks keep keys that worked, a dialog still refuses. Throwing when offline does the same everywhere.
- Without either, the installation's header shows no line about the key (Change key stays in its ⋯ menu).

```ts
// server.ts
import { fetch } from '@renshi/server'
export async function checkKey(name: string, value: string) {
  const res = await fetch('https://api.linear.app/graphql', { method: 'POST', headers: { Authorization: value, 'Content-Type': 'application/json' }, body: JSON.stringify({ query: '{ viewer { name organization { name } } }' }) })
  const json = await res.json().catch(() => null)
  if (!res.ok || !json?.data?.viewer) return { ok: false }
  return { ok: true, account: json.data.viewer.organization.name, user: json.data.viewer.name }
}
```
```ts
// server.ts of an app with several keys
export async function checkKeys() {
  const res = await fetch('{{JIRA_SITE}}/rest/api/3/myself', { headers: { Authorization: 'Basic {{basic:JIRA_EMAIL:JIRA_TOKEN}}' } })
  if (res.status === 401 || res.status === 403) return { ok: false }
  if (res.status === 404) return { ok: false, key: 'JIRA_SITE' }
  if (!res.ok) throw new Error(`Jira answered ${res.status}`)
  return { ok: true, user: (await res.json()).displayName }
}
```

### Shaping the key fields from the site (optional)
An app whose fields depend on the service at the typed address (its version, its databases) exports `describeKeys(values)` from `server.ts`. Until a `format: "site"` key holds an address, only the site keys show; then Renshi calls it (an app without site keys: once a plain value is typed, its `fetch` reaching nowhere), debounced, with the plain values typed so far (the site as its origin, `https://acme.odoo.com`). It gets no secret (a `{{SECRET}}` fails), its `fetch` reaches only that origin, and it runs on scratch data like a check. It returns `KeysDescription` (`@renshi/app-sdk`):
- `show`: the keys to show (absent = all); a key not shown is neither required nor saved, so hide only `optional` ones.
- `fill`: values for plain fields the user has not typed in (a database name); `choices`: a select when several.
- `hints`: a quiet word after a label (`{ ODOO_LOGIN: 'Odoo 18 and earlier' }`); `line`: one quiet line under the fields ("Odoo 19").
- `steps` (SDK 1.3): up to 6 numbered steps above the line, for a key the user must fetch from the service ("Press Get one", "Name it Renshi and press Create", "Paste it here").
- `problem: { key, line }`: said under that field ("No Odoo at this address."); Install stays off.
- `labels` (SDK 1.4): a field's label for this address (`{ MAIL_PASSWORD: 'App password' }`); `links`: its Get one button, https only (`{ MAIL_PASSWORD: { label: 'Get one', url: 'https://…' } }`).
- A hidden key that `fill` gives is saved too (SDK 1.4): a mail app hides its server fields and fills them from the address.
If it throws or takes over 15 s, every field shows as it is.

### Background checks and notifications
An app reports what happens in its service to Renshi's **Notifications** screen: a list on the left, the app's own page on the right. `server.ts` checks the service while no page of the app is open and hands Renshi the current list.

```ts
// server.ts
import { fetch, notifications } from '@renshi/server'

export const background = { every: '1m', run: check }

async function check() {
  const alerts = await sentry('/issues/?query=is:unresolved+assigned:me') // throws when the service does not answer
  notifications.sync(
    alerts.map((a) => ({
      id: a.id,
      kind: a.isRegression ? 'regression' : 'new',
      key: a.shortId,
      title: a.title,
      text: `New in ${a.release} · ${a.count} events`,
      page: `/issues/${a.shortId}`,
      url: a.permalink,
      item: issueItem(a),
      at: a.lastSeen,
      read: a.hasSeen
    }))
  )
}

export const notificationKinds = {
  regression: { label: 'Regressions', icon: 'rotate-ccw' },
  new: { label: 'New errors', icon: 'bug', banner: false, sound: false }
}
export const notificationQuick = ['start-session']

export const onNotification = {
  read: (n, read) => sentry(`/issues/${n.id}/`, { hasSeen: read }),
  delete: (n) => sentry(`/issues/${n.id}/`, { status: 'ignored' })
}

export const notificationActions = [
  { id: 'resolve', label: 'Resolve', icon: 'check', key: 'R', run: (n) => sentry(`/issues/${n.id}/`, { status: 'resolved' }), then: 'gone' }
]
```

- `background`: `every` is `'1m'` (the fastest), `'5m'`, `'1h'`. Renshi runs it for each installation, at launch then at that pace, slower while it fails; a check is stopped after 30 seconds. Let errors throw: a check that swallows one and syncs an empty list removes everything. Mind the service's rate limits.
- `notifications.sync(list)`: the **current list**, read ones included, not only what is new. Renshi compares: a new `id` or a later `at` on an unread one is news, a changed `read` follows, one that is missing is gone. `notifications.send(one)`: a single one, for something with no list to read it from again.
- A notification:
  - `id` (required): the same for later news about the same thing (the issue's id, not the event's): one row per thing, the latest shown.
  - `kind`: one of `notificationKinds`. `title` (required): what it is about. `key`: its short id, shown before the title. `text`: what happened and who did it, in one line of words ("Maya Okafor mentioned you: can you check…"), never a type name, markdown or an id.
  - `page`: the app's page shown on the right, opened at its path alone; point at the exact thing (`/issues/ENG-12?comment=…`, outlined and scrolled to). Without one, Renshi shows a plain page with `url`, its page on the service's site.
  - `item`: what Start session and Attach to chat hand over (an item, as in "Sessions and chats"). Leave it out when there is nothing to work on.
  - `at`: when it happened (a date, ISO string or milliseconds; now without). `read`. `data`: anything the handlers need back, as JSON.
- `notificationKinds`: by id, `{ label, icon, list?, banner?, sound?, quick? }`. `icon`: a lucide name (`'at-sign'`). Nothing makes a noise until the user turns on banners or sounds for the app; `banner: false, sound: false` keeps a kind quiet even then, `list: false` keeps it out of the list. Few kinds (2 to 5), in the user's words.
- `notificationQuick`: the icons in the bar above an open notification, two at most: `'start-session'`, `'attach-to-chat'` or an action's id. A kind's `quick` replaces it (`quick: []` = none).
- `onNotification`: what Mark as read / unread and Delete do in the service. Leave one out when the service has no such thing: Renshi then remembers it itself. **Throw when the service refuses** (an error in a 200 answer too): Renshi puts the row back and tells the user.
- `notificationActions`: the app's own entries in the menu. `key`: a single letter, not U, J or K (Renshi's). `options: [{ id, label }]`: a submenu, the choice is `run`'s second argument. `kinds`: only for these. `then: 'gone'`: the row leaves the list.
- These handlers get the notification as it was sent (`id`, `kind`, `data`…).
- Code `server.ts` shares with the pages (`issueItem`) goes in a file that imports neither `@renshi/app` nor the pages' packages.

While you build, `check_app` runs the check once and says what it would list or why it fails. Nothing reaches the Notifications screen before the user installs the app.
