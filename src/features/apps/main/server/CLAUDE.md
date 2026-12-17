# An app's server.ts and the sessions it works in

How server.ts runs at all (tiers, the child, its guards): `../CLAUDE.md`, "Running an app". This is what an app with
`"session": true` gets on top (plan: `docs/architecture/app-powers-plan.md`, section 3).

## A call's context

- `callAppServer(source, name, args, from)`: `from` (`AppCall`) says who calls and from which session. A page's
  (`callFromPage`, `page-calls.ts`) is known by an id the window gives its frame, never the page's word; its calls'
  `signal` fires when the frame goes (`pageClosed`, every one at a reload). An agent's call of the app's own tool (`ownSource`)
  passes `agentCall(chat, toolName, signal)`: its commands are asked as `Chat.approveJob` asks, within `TOOL_TIMEOUT` (900 s).
- The function gets a `ToolContext` last, after the arguments it names that the caller left out. Only an app with
  `"session": true` gets `session` (`wantsSession`, kept with its loaded code); a page's call of any other app brings its
  arguments alone, as before. A draft (no message sent yet: its place may change, it has no files folder) gives none:
  the call comes as from the sidebar, and the page's `useSession()` is undefined there too.
- The child never names a session: it gets a `grant` per call (one shared by a session's page calls), and each method of
  its `session` object asks main with it (`SessionLink.ask`, `app-jobs.ts`). Main parses what comes (`SESSION_ASK`): a
  command's shape, `log` inside the data folder's `files` or `filesDir` wherever links lead, `key` made per installation, and runs
  it through `SessionJobs` as the grant's caller. Variables give names only. `oldTestBatches` gives Testing alone the
  batches Renshi's built-in tests kept (`tookOverTests`), any other app none. A preview the user did not allow runs
  nothing and reads no name (`allowed()`; check_app asks, `needs.ts`' `session` line).

## The app's own tools

- An app's `mcp.<name>.tools` modules are bundled with server.ts into one program (`serverProgram`, `../build/CLAUDE.md`), so a
  tool and server.ts share their state. `tools-entry.ts`, in the child: the exports made with `tool()` of `@renshi/server`
  (marked), listed with their `input`'s JSON Schema (zod, given by Renshi like Drizzle) and what is wrong in the module
  (`problems`, check_app's lines). The listing comes with `loaded`; `appToolListing` keeps it with the build (a throwaway
  child once, `.tools.json` in the data), so a chat that starts starts nothing.
- A call goes by path `[TOOL_CALL, server, name]` (`callTool`): its input checked against `input` before `run`, for a page
  (`mcp` of `@renshi/app`, `toolFromPage`, no time limit while the page is open) as for an agent (`callAppTool`). A page gets
  `run`'s data, an agent `forAgent`'s answer, else the data as JSON.

## Writing in a session's files

`filesDir` is the app's own folder in the session's files (`appSessionFilesDir`, `../files/CLAUDE.md`). Node takes the
folders a child may write in at its start, so a child below `system` may write in one folder of links beside its data,
`<app-data>/.sessions/<holder>/` (`session-links.ts`, `hostFlags`' `sessions`), where main keeps a link (a junction on
Windows) per session to that folder: server.ts gets the link. It is made again at each call, refused when the folder
leads out of the session's files. A link put inside it by what runs in the session is followed: accepted, as for
`fileUrl`. The child cannot make links itself. A session's links go with it, a holder's with its uninstall.

## The process' life

- `AppJobs` (one per holder, kept across its processes) and a `SessionLink` per process. While one of its jobs runs (a
  `detached` one aside) the child is not stopped for idleness; a call over its time fails alone (its `signal` fires), and
  the child is killed only when it no longer answers a ping and no job runs.
- When the child goes, its jobs stop. The jobs whose end it never heard are kept in `jobs.json` of its data (never
  copied from a preview) and given to `onJobsLost(jobs)` at its next start, before any call.
- While a job runs, and 30 s after, main looks at the app's database every 300 ms (`noteData`): pages follow what it saves.
- An update waits for its installations' jobs (`appJobsEnded`); an uninstall stops them (`forgetJobs`). A deleted session
  has stopped its jobs; then each installed app with `session` hears `onSessionDeleted(id)`.
- Tests: `app-jobs.test.ts` runs a small app in real children (Node 24+, see `../CLAUDE.md`).
