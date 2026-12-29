Build an app: a React screen of pages, written by you, that shows the user's work exactly the way they asked ("my team's open bugs grouped by sprint with story points summed", "my tickets, each with the local project I work on it in", "Xray runs of this release as a grid"). It runs inside Renshi with Renshi's own components (every shadcn/ui component). It calls the services' real APIs (Jira REST, Linear GraphQL, GitHub REST…) with plain `fetch`: a key the user enters (Renshi asks for it during `check_app`, or at install) goes in by its name between double braces (written out in references/api.md, `keys`) and Renshi fills in the value, which neither you nor the app ever sees. It also reaches Renshi itself: the projects, the sessions, starting a session, the chats, its own SQLite database, npm packages, and code of its own that runs in the app's Node process (`server.ts`).

This skill comes with references next to this file. Read the ones you need before writing code:
- `references/api.md`: the manifest, routes and paths, `@renshi/app` (fetch, useQuery, sessions, chats, the database, server.ts, packages) and the imports that exist.
- `references/components.md`: every `@renshi/ui` component.
- `references/ux.md`: what makes a page work for the person using it. Read it before you design one.
- `references/design.md`: how an app must look to belong in Renshi.
- `references/layouts.md`: which page fits which job, and recipes (a list with filters, table, board, grouped list, a project per ticket, a chart, an item's page). Three have a file of their own, to read when you need one: `references/page-reader.md` (a list and the open item side by side, for what people read), `references/page-form.md` (creating, editing, replying), `references/page-dashboard.md` (numbers, a trend, what needs someone).
- `references/review.md`: how to check the result, before you hand it over.
- `references/shadcn/rules/*.md`: shadcn/ui's own rules (styling, forms, composition, icons, chat). They apply to every app. Every component is already in `@renshi/ui`: never add one or run shadcn's CLI. A component's full docs: `npx shadcn@latest docs <component>`.

## 1. Understand what they want
If the request is vague, ask one short question (which tracker, which items, how grouped). Otherwise go.

## 2. Look at the real data first
`call_app_api` (qa server) calls the service's API, so you learn the shape of the data before writing the code that reads it (examples in api.md). Ask for the fields you need only; responses are cut at 40,000 characters. Whose keys it uses:
- A new app: write `package.json` with its `keys` and a first `app.tsx` (a title is enough), run `check_app` (Renshi asks the user for the keys), then pass the folder as `path`. With no key to enter, call it at once.
- An installed app: `edit_app` (its name), then its folder as `path`: the preview runs with the installation's keys.

An installed app is changed only through `edit_app`: never copy its files into a new folder. When `check_app` and `edit_app` are not among your tools, write no app: tell the user Renshi's app tools are not available in this chat (it runs with "No profile") and stop.

A GET/HEAD or a GraphQL query to the app's own key hosts runs at once; anything else (a POST search, a mutation, another host) asks the user.

## 3. Design it
Before writing a page, decide what "Before any code" of `references/ux.md` asks: who uses it and for what, what they see first, the one main action, the template that fits, what can be there besides the good case. Say it to the user in three or four plain lines ("You open this to clear the morning's requests, so: unread first, the open one beside the list, Reply as the main button"), and go on building: it is not a question.

## 4. Write the app
`create_artifact` with type "folder" (name it after the app), then write in that folder:
- `package.json`: `{ "name": "sprint-bugs", "version": "1.0.0", "private": true, "description": "One line", "renshi": { "name": "Sprint bugs", "icon": "icon.svg", "keys": [{ "name": "LINEAR_API_KEY", "label": "Linear API key", "service": "Linear" }] } }`, plus `dependencies` for npm packages (registry versions only: `"^7.0.0"`, never git, a file or a URL). `keys` lists the secrets the app needs, and the site or email that go with them (each used by its name between double braces in a header or address): Renshi asks the user for them during `check_app`, never you; `settings` / `setup` / `icon` / `mcp` / `views` / `places` are optional, the icon is the app's logo and `mcp` the MCP servers of the services it uses, or tools of the app's own, for the agents (api.md). `pages` is not optional in an app that shows items (issues, work items, runs): see below.
- `app.tsx`: `export const routes: RouteObject[]` (React Router 7, from `react-router`). `/` is the home: redirect to the main page when it has one. Split into more files when it grows (`import { loadIssues } from './data'`).
- `README.md`: what the app does and for whom, in a few plain sentences or a short list, for people choosing whether to install it (no title, no technical words, nothing about its code). Renshi shows it on the app's page.
- `skills/<name>/SKILL.md` (optional): skills the app brings to the agents, when its work has a method worth writing down or the user asks for one: see api.md, "Skills the app brings".
- `schema.ts` (only when the app has tables of its own) and `server.ts` (their queries, and what a page cannot do): see api.md. A `server.ts` that runs commands, touches files outside its folders, loads native code or needs its packages' install scripts needs the user's yes: `check_app` asks once and tells you the answer.

Rules that are not optional:
- **A page is its path.** Everything that rebuilds the page (tab, filters, grouping, sort, the open item) lives in the path and its query (`useParams`, `useSearchParams`), readable, defaults left out. Renshi saves a view as a path and reopens it from the path alone, so a page opened straight at its path must work. Never `useViewState`.
- **Push or replace is yours to choose**: `navigate(to)` adds a Back step (opening an item); `navigate(to, { replace: true })` does not (a filter or tab of the same page, the previous / next item). Esc on a detail page goes back.
- **No back arrow, no refresh button**: Renshi's row above the app has Back, Forward and Reload. The app's own controls (tabs, search, filters, display options, previous / next, breadcrumb, actions) go in an `AppToolbar` at the top of the page, only when there is something to put there. Content goes in `ViewLayout` + `ViewLayoutContent` (layouts.md).
- **Only Renshi's components** for anything visible, from `@renshi/ui`, never hand-made with divs and classes, never an npm UI library. Follow the shadcn rules.
- **Every load goes through `useQuery`**, so Renshi's Reload reloads it. The app can be installed several times, each with its own keys, so never hard-code a site, team or organization.
- **What the user does is never lost and always answered**: an action shows at once, with Undo when it can be taken back and one question when it cannot; a refused one says why and puts things back; typed text survives a failed request and a Back (ux.md).
- **Every item can start a session** (`startSession`) and goes to a chat: `draggable(item)` on its row and page (spread whole; with drag handlers of your own, as a board's column moves, spread it first and put yours after), `AttachToChatMenuItem` in its ⋯ menu; its sub-objects (comments) too. An item carries its content as `text` (api.md), built from what the page loaded.
- **Declare the item pages** in the manifest's `pages` (api.md): each route that shows one item, and the item's address on the web. With it a link to the item in a chat opens in the app, and the agent can open the item when the user asks to see it; without it, links go to the browser. When you change an app that shows items and has no `pages`, add them.
- **An item that does not exist** (or that the user may not see): its page throws `new Response(null, { status: 404 })` while it renders, and Renshi says "This item can't be opened" with Try again. Only for that; any other error stays on the page, in an `Alert` (api.md).
- **`setTitle(...)` on every page**: it names the view the user adds, and the item's tab in a session ("ENG-12 Login fails"). **`setCount(n)`**: what waits for the user, shown on the view's logo in the sidebar.
- The database holds only what the service does not hold, never copies of fetched data: `useStored` for a setting, Drizzle tables for the rest. Renshi writes and runs their migrations (api.md).

### Notifications
When the service has things that happen to the user (a mention, an assignment, a failed deploy), or the user asks to be told about something, report them to Renshi's Notifications screen: `server.ts` exports `background` (a check Renshi runs while the app is installed, every minute at the fastest) and `notificationKinds`, and hands Renshi the current list with `notifications.sync([...])`. Renshi works out what is new and does the rest (count, banners, filters). Each notification names the app's page shown beside the list, so that page must work at its path alone. While you build, `check_app` runs the check once with the user's key and lists what it found; the user sees the same list, real and live, in the preview's Notifications tab (and what each kind does in its Alerts tab). Put the link `check_app` gives you in your answer so they can open it. Details: api.md, "Background checks and notifications".

## 5. Check it, every time
After writing or changing files, call `check_app` with the folder's path. It installs the packages, writes and tries the migration when `schema.ts` changed, has Renshi ask the user for any key the app has no value for yet (a card above the message box; wait for it, never ask in the chat), connects the servers of `mcp` if there are any, renders the app in the Artifacts tab and returns the keys' and servers' state, compile errors, runtime errors, each request (fetch, SQL, server calls) with its status, and a screenshot of the page on screen. Walk the routes: pass `page` (a path with its query, `/issues/ENG-12`, `/issues?tab=created`) to check each page you changed, a detail page opened straight at its path included. Fix until there are no errors and every request answers 200. `app_sql` runs SQL on the preview's database: look at what it saved, or seed rows to see how they show.

Clean is not finished. Then go through `references/review.md`: the pictures at the user's width, at 600 and at 1600 px (`width`) and in both themes (`theme`), the worst data the service can give, the states and the keyboard. Fix, check again, and stop when a pass finds nothing.

## 6. Hand it over
One or two lines: what the app shows, and that **Install** in the artifact's header installs it (a small dialog: its name, and any key not entered yet; one entered while building goes with it); it then opens full screen, and **Add as view** in Renshi's row puts the page on screen in the sidebar or the sessions. You never install it or add views. Later changes: edit the same folder, check it again, and the header reads **Update app**.

An app shared with other people is published instead: the header reads **Publish…**. Pass `whats_new` to your last `check_app` (what its users will notice, one plain sentence per line). To change an installed app from another session, `edit_app` opens it here. Never rename or delete a folder of `drizzle/` that was there when you started, nor touch its `snapshot.json`: people's data already went through it. When one fails on somebody's data, correct its `migration.sql` so that it ends in the same tables.
