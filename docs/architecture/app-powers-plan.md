# Apps that bring tools, skills and tabs: the testing app

Status: agreed, being built. The screens are on a canvas. A choice made here and not yet seen by the product owner is marked
**(proposed)**.

The Playwright feature (`src/features/tests`) becomes an app, **Testing**, shipped with Renshi and already installed. An
app cannot do that today, so the framework gets five new powers, open to every app. What the feature does today, and
what must not be lost: `testing-app-inventory.md`.

## Decisions

Agreed with the product owner:

1. Testing is an app, already installed for a new user. After an update it is installed only for someone who used or configured
   testing before ("Already installed"). Playwright only in its first version.
2. Every app may use the new powers. The warning at install is separate work; the manifest already says what an app
   uses, so that work has something to read.
3. The manifest has one entry for MCP, `mcp`, holding **several servers, each under its own name**. A server is an
   existing one (a remote address, or a local npm package) or one written in the app's own code.
4. A tool is written once: the app's pages and the agent call the same function.
5. Nothing runs by itself: "Set up tests" puts a skill in the message box, the user sends it.

6. Testing is **one view**, in which the user switches between test cases and test results. No sidebar view: it belongs to a
   project's sessions. It is in every project, a Git repository or not: in an empty folder, set-up starts the repository.
7. Where an app shows is **its views**: the app says which places it allows, the Install dialog places the first view.
8. An app's skills are named after the installation (`testing:set-up`) and have their own tab on its page, not at install.
   Built-in and app skills are read-only pages with Duplicate to customize.
9. An app's settings are simple fields it declares and Renshi draws, behind a gear and on its page (Settings of an app).
10. `draft-test-cases` stays a built-in skill of Renshi: it writes manual test cases.
11. Set-up follows Playwright's best practices, page objects first ("What set-up writes").

12. Testing relies on the environment's variables only. The address of the site is one of them, under whatever name the project uses, so
    Testing neither knows it nor shows it ("Environments and variables").
13. A second skill, `testing:write-tests`, for every later test ("What set-up writes").
14. Commands an app runs for a session are started by Renshi, not by the app (Session, below).
15. No WebMCP: see "Why not WebMCP".

## 1. Several MCP servers

```json
"renshi": {
  "name": "Release desk",
  "mcp": {
    "releases": { "tools": "mcp/releases.ts", "about": "Plan and publish this project's releases." },
    "testrail": { "url": "https://example.testrail.io/mcp", "headers": { "Authorization": "Bearer {{TESTRAIL_KEY}}" } },
    "browser":  { "package": "@playwright/mcp", "args": ["--headless"] }
  }
}
```

| Kind | Named by | Runs |
|---|---|---|
| Own | `tools`: a module of the app | in the app's server process |
| Remote | `url`, `headers` | at the vendor, as today's connector |
| Local package | `package` (one of the app's `dependencies`, so its version is the app's), `bin`, `args`, `env` | a child process of Renshi, over stdio |

Exactly one of `tools`, `url`, `package` per entry; anything else is a manifest problem, as for any field.

**Names.** The key is the server's name: `[a-z][a-z0-9_]*`, at most 20 characters.
- The agent knows a server as `<installation>_<name>`: `release_desk_testrail`.
- `default` is the one that takes the installation's name alone. Today's form, `"mcp": { "url": … }`, is read as
  `{ "default": { "url": … } }`, so Linear stays `linear`, with the choices the user made for its tools.
- Claude Code drops a tool whose full name is over 128 characters; Codex cuts it and adds a hash; Copilot cuts
  `server-tool` at 64. Codex turns `-` into `_`. So Renshi keeps server + tool within 55 characters, of `a-z0-9_`: the
  installation's part is shortened (40 today) and a tool name that does not fit is a problem `check_app` reports.

**What changes in the code.**

| Today | Becomes |
|---|---|
| `AppManifest.mcp?: AppConnectorDef` | `Record<string, AppServerDef>`, a union of the three kinds |
| `AppInstallation.connector` (one `AppConnectorState`) | `connectors`, by server name. `connector` is read once as `default`, and still written for it, so an older Renshi keeps working |
| `app.connector.access` / `.agent` / `.seen` | the same actions with a `server` |
| `live`, `connecting` maps by holder | by holder and server |
| Route `/app/<installation>/<name>` | `/app/<installation>/<server>/<name>` |
| `chatConnectors` skips an installation with no keys | it skips one whose **needed** keys are missing: an app without keys has servers too |
| `connectorServer` proxies an MCP `Client` | it proxies a `ToolSource` (`list()`, `call(name, args, context)`), one per kind |

**On screen**: the app's tab "Connector" is called "Tools". One card per server, under its name and where it
runs; an app with one server shows the card alone. The chat's list has one row per server, with the app's name in grey.
With several servers, a switch turns one off for the agents: `off` in its state, beside the choices made per tool, which
it keeps. A server that is off is not given to the agent and not listed.

`connectorServer` keeps the rest for all three: Allow / Ask / Off, the card, "Allow for this chat", the notice when a
server is down, `noteCall`. Finding the agent's own server to the same service (`ownServer`) is for remote ones only.

**Local packages.** Renshi runs the package's `bin` with its own Node (no `npx`, no download at start), in the
installation's files folder (the packages' one is shared by apps), one process per session that uses it. The MCP SDK gives such a process only a few variables (`PATH`,
`HOME`…), plus the entry's `env`. A secret key in that `env` leaves main, which today's rule forbids ("Keys never leave
main"). Proposed: refused unless the key says `"local": true`, and its field then says the key is given to a program on
this computer.

## 2. Tools written in the app

```ts
// mcp/tests.ts
import { tool } from '@renshi/server'
import { z } from 'zod'

export const run_tests = tool({
  description: 'Run test cases as a test batch…',
  input: z.object({ caseIds: z.array(z.string()).optional(), all: z.boolean().optional() }),
  asks: 'command',
  run: async ({ caseIds, all }, { session, caller, signal }) => { … return batch },
  forAgent: (batch) => ({ text: batchResult(batch), images: failures(batch) })
})
```

```tsx
// a page
import { mcp } from '@renshi/app'
await mcp.tests.run_tests({ all: true })   // the batch itself, typed from the module
```

- The module's named exports are the server's tools. They are bundled **with** `server.ts` into one program, so both
  share their state: a run started by the agent is the one the page shows. An app with only `mcp/…` needs no `server.ts`.
- `run` gives data. The page gets it as it is. The agent gets `forAgent`'s text and images, else the data as JSON text.
  Renshi never sends `structuredContent`: Claude Code then shows it instead of the text, and Codex drops text and images.
- Renshi checks the arguments against `input` before `run`, for the page too. `zod` is given by Renshi, as Drizzle is.
- `asks`: `'never'`, `'each'`, or `'command'` (it changes nothing itself: Renshi asks when it runs a command, section 3).
  Without it: `'never'` for a tool with `readOnly: true`, `'each'` for any other. It sets the access a tool starts with; the
  user's Allow / Ask / Off always wins. A call from the page never asks: the user pressed it.
- In the Tools tab, `'command'` tools form a third group, "Run the project's code", beside "Read-only" and "Write and
  delete". There, Ask means once after an agent changed files; the other two groups keep their meaning.
- `forAgent` may also return `files` and `open` (a view and its path). They are for the person only: the opened row of the
  chat shows the files (Testing: the first failure's picture, video and trace) and a button that opens the view.
- As for a vendor's `readOnlyHint`, an app can lie about `asks`. Same accepted risk: the user installed it.
- The list of tools is kept with the build, so a chat that starts does not start the app's process: the first call does.
- `about` (300 characters) goes in the briefing, after the line each connector has today. It is static: a briefing that
  changes restarts the agent.
- Agents do not all load a server's tools at once: Claude Code and Codex look them up when needed. `"always": true` keeps
  an own server's tools loaded (`alwaysLoad` in Claude Code, `deferTools: "never"` in Copilot). Testing needs it, or
  `run_tests` is found less often than today's. To measure with `pnpm check:agents`.

## 3. The session

Asked for with `"session": true` in the manifest; without it an app gets what it gets today (id, title, project).

| For | Gets |
|---|---|
| A page in a session's tab | `useSession()`: id, title, project, environment's name, git branch. Undefined in the sidebar |
| A tool or a `server.ts` function | `session`: the same, and `folder` (its worktree), `filesDir`, `run` |

Renshi says which session a call comes from: the frame's tab, or the agent's chat. A page never names one, as it never
names whose keys it uses.

**`session.run`**: Renshi starts the command, in the session's folder, with the session's variables.

```ts
const job = session.run({ command: 'npx', args: ['playwright', 'test', …], env: { RENSHI_TEST_EVENTS: file }, log })
job.done; job.stop()
```

Why Renshi and not the app's own `child_process`:
- **Approval**: during an agent's call, `session.run` goes through today's rule first (`Chat.approveProjectCode`: once after
  an agent changed files, in Ask first and Auto-accept edits). The app cannot forget it. Denied: `run` throws, the tool says so.
- **One copy of the hard parts**: the user's `PATH`, Windows' `.cmd` files, process groups.
- **Secrets**: the variables go to the command, not to the app's code or its page. This stops an app from holding or logging
  them by accident, not a hostile one: a command it runs can print them. The install warning must say that an app with
  `session` can read the session's variables.
- **Stopping**: `groupSpawn` already stops a whole process group, Windows included, at Stop, session deletion and quit. An
  app's process ends by `SIGKILL`, which would leave Playwright and its web server running.
- **Other runs**: one app process serves every session. Today a call over 60 s kills it, and every other session's run with it.

So the app's process is not stopped for idleness while one of its jobs runs; a call over its time fails alone and the
process is killed only when no job runs and it no longer answers. If the process dies anyway, Renshi stops its jobs
and tells the app at its next start (`onJobsLost`), which marks them stopped. Tools get the 900 s the agents already
wait for connectors; a page's call to a tool has no limit while the page is open.

A job may have a `key`: a second one with the same key in the same session is refused while the first runs. It is the "one
run at a time" of today, kept by Renshi, so it holds when the app's process restarts. `detached: true` is for a program
that outlives the job (the trace viewer). An update of the app waits for its jobs.

With this, Testing needs no `child_process`: it runs in the `files` tier (it reads, and writes only its own data), where the
inventory assumed `system`. Playwright itself writes the results, in the session's files folder. To prove in step 4.

`session.run` counts as running commands: an app being built needs the user's one Allow first, as with `child_process`.
Its preview gets no session variables before that.

**Live pages.** `useData` / `useSql` read again when the app's database changes, but today Renshi looks only after a call
(`noteData`). While a job runs it looks every 300 ms, today's pace for test results. No new API.

**One tab, several sessions.** A view keeps its place and Back / Forward by view id (`viewHistory`), shared by every
session. For a view in sessions the slot becomes the view and the session: else the test opened in one session
shows in the next.

`onSessionDeleted(id)` of `server.ts`: the app drops what it kept for it.

**What changed.** The view says "Passed at 11:50. 3 files changed since", and turns older green checks grey.
- `session.mark()` gives a mark of the folder as it is now, uncommitted files included; `session.changedSince(mark)` the files that
  differ from it, with lines added and removed. Testing takes one when a run starts. Both are Renshi's: the app runs no git.
- `useSession().changed` moves on when a file of the folder changes, so the page asks again. Ignored files do not count, else a run
  would make its own results old.
- It tells what came after, never what caused the failure. Which tests a file touches is unknown, so any change counts for all.

## 4. Projects, views and skills

**Views.** Where an app shows is its views, nothing else: an installation has no project list of its own.
- `"views": [{ "name": "Testing", "path": "/", "icon": "flask-conical" }]`: the first view, made by the install. The Install dialog
  asks where with Add view's own control. Then it is the user's: moved, renamed or removed as any view.
- `"places": ["sessions"]` says where views may be placed; without it, both, as today. Add view then offers no sidebar, and main
  refuses `app.view.save` for another place.
- `"repository": true`: only sessions in a Git repository (`Project.git`). Others are greyed in the list with the reason, and "All
  projects" leaves them out.
- A sessions view can name several projects: `AppView.projects`, the saved `project` read as a list of one; unset = all.
- The tools and skills of an app that only allows sessions are there where it has a view; removing it stops its jobs there, and
  a call from a chat started before is refused with that reason. Other apps' tools stay in every chat, as today.
- Where Testing is already installed, its view is in all projects. Testing does not ask for `repository` (DUC-1620: hidden
  in a project made from an empty folder, its set-up, which starts the repository, could not be reached).

With this, no app decides when its tab shows, so the earlier idea of `viewsFor(session)` is dropped.

**Settings of an app.** The manifest may declare simple fields (a choice, a switch, a text), each for the
whole app or per project; Renshi draws them, finds them in Settings' search, and the agent can change them. A gear in the view's bar
opens them over the view for the project on screen; the app's page shows them for every project. An app's own `/settings` page
stays possible (Linear) and opens from the same gear: `"settings": true` is that page, a list is the fields. The choices of a field can come
from `server.ts` (`"choices": "server"`, its `settingChoices(id, project)`; Testing: the configs found). Testing's config is
chosen there only, not in the bar as well. Without a choice it is the one nearest the project's root (`pickConfig`), as today.

**Skills**: `skills/<name>/SKILL.md` in the app's folder, with text files beside it.
- The name is the installation's, a colon, then the skill's: `testing:set-up`, so `/renshi:testing:set-up` in Claude Code,
  `$testing:set-up` in Codex, `/testing:set-up` in Copilot and DeepSeek. The first part is the one the servers have
  (`connectorServerName`), with `-` for `_`. Both parts fit in 64 characters, checked by `check_app`.
- On disk the folder is `testing-set-up`, since a colon is not valid in a Windows folder name, and `SKILL.md` says
  `name: testing:set-up`. Tried on Claude Code 2.1.346: `/renshi:testing:set-up` loads it, and the model is told
  `renshi:testing-set-up (renshi:testing:set-up)`. Codex 0.175 passes the name on as written and reads the files our briefing
  lists. Copilot takes the colon too (the runtime of its SDK 2.0.1). DeepSeek is not tried: the Agent Skills rules allow only
  letters, digits and hyphens, so it gets `testing-set-up` in the file, and Renshi turns the colon into a hyphen when the message
  is sent. The chat and the "/" menu show the colon for all. `pnpm check:agents` checks it for each.
- `SKILL_NAME` allows no colon today: the check and the editor accept one app's short name before it, else "Duplicate to
  customize" could not save `testing:set-up`.
- The first part is fixed at install (`AppInstallation.slug`; those of today get theirs at the next launch) and no longer follows
  a rename, for servers too: calls are written in messages and other skills. The Install dialog refuses a name whose short
  form is taken. An agent's own server of that name still moves ours to `linear_2`, the skill's name then stays `linear`.
- The hyphen form can clash: `globex-triage` of "Linear" and `triage` of "Linear Globex" (both `linear-globex-triage`), or a
  built-in skill's name. The Install dialog refuses that as well; when an update of an app brings the clash, the skill that was
  there first keeps the name, and the other is left out with the reason in its app's Skills tab.
- The installation and not the app, because two installations have different keys and tools. In the text, `{{mcp.<server>}}`
  becomes that installation's server name, so a skill can name its tools. Dotted names are not parameters today.
- Saved choices (`disabledSkills`) use `app:<installation id>:<skill>`, so renaming the installation keeps them. A user's skill
  with the full name replaces it, as for a built-in one.
- `allSkills` gets the installed apps' after the user's and the built-in ones. The plugin, Codex's list, the "/" menu, the off
  switch and "Duplicate to customize" work as they are. An app being built gives its own only to its session's chats.
- `composeSkill('set-up', { text })` of `@renshi/app` writes the skill's call in the message box of the chat on screen, before
  what is typed. It needs the user's press and never sends. When the skill is turned off it writes nothing and says so
  (`'off'`), and the page offers Settings → Skills instead.
- A "Skills" tab, beside "Tools", on the app's page and in the preview: each skill's full name, when it is used, its switch. A
  click opens it as a full page to read, with "Duplicate to customize" (not in the preview); Back returns to the list.
- Settings → Skills is one list of all skills, with search and filters (source, on or off). A tag names the app, or "Built-in";
  the user's own have none. The "/" menu shows the app's logo.

## 5. Files and pictures

- `fileUrl(path)`: an address an `<img>` or `<video>` of the page can use (`renshi-app://<holder>/files/…`, so the page's
  CSP adds only `'self'`), with ranges, for video. Served: the app's data folder, and `filesDir` of the session of the tab.
- `AppItemData` gets `files` (copied next to `item.json`, named to the agent) and `image` (the pill's thumbnail).
- `showInFiles(path, { line })` (not `openFile`: SDK 1.4 gave that name to opening a file the page hands over): the Files tab. `showInFolder(path)`. Both only inside the session's folder or files.

## What an app declares

`renshi.mcp` (servers), `renshi.session`, `renshi.repository`, `renshi.views`, `renshi.places`, and `skills/` are all readable without running anything. The
install warning can be built from them, and from `appUses`.

The SDK goes to 1.5: names are added, none changes. An app that uses them says `"sdk": "^1.5"`, and an older Renshi then
says it needs an update.

## Already installed

On the first launch of a new user Renshi installs the included apps marked `"preinstalled": true` (only an included one may say
it), once: their ids are kept in settings, so an uninstalled Testing does not come back; the Marketplace brings it back.

After the update that brings Testing, an existing user gets it in all projects, or not at all. It is installed on one of these
proofs, looked for once at the first launch:
- a test batch in any session, started by the user or by an agent;
- test cases attached to a message;
- a Playwright config chosen in Project settings (`ProjectSettings.testConfig`).

Not a proof: a Playwright config merely found in a project. So someone whose project has one, but who never used the two tabs,
no longer sees them; Testing is in the Marketplace. Sessions that were deleted took their batches with them and cannot count.
 A preinstalled app has no key to ask for. Its process starts at the first use, not at launch.

Testing's page has no "Open" (its tabs live in sessions) and no "Add another" (two copies would give two Testing tabs).
The manifest says so with `"single": true`, for any app. Uninstalling stops its jobs first, each kept as stopped, and
leaves its database and files: a pill of an old run then opens "Testing is not installed", with Install. "Make my own copy"
stays, and makes a second pair of tabs until Testing is uninstalled.

## What a failed test can show

Checked by running Playwright 1.66 on a failing test.

| Data | From | Today |
|---|---|---|
| Steps in order, with duration, line, and the one that failed | the reporter (`TestResult.steps`) | thrown away |
| Every retry, with its error and files | the reporter | only the last is kept |
| Code around the failing line; what the test printed; start time | the reporter (`snippet`, `stdout`, `stderr`) | the code excerpt is in the message only |
| Expected, received, locator, timeout | the error's text; may be missing | shown as raw text |
| The page as a text outline | the `error-context` attachment | kept, not shown |
| Browser console errors, failed requests, a picture per step | `playwright trace … --json` on `trace.zip` | only "Open trace" |

`playwright trace` exists from 1.59 (1.58 does not have it); before that the view goes without. `trace open` writes a
`.playwright-cli` folder where it runs, so it runs in the app's data folder, never in the session's. It is run once per failure,
when the result is opened. Testing runs with `--trace=on`, so a passing test has its trace too and shows the page at each step
(decided after the build: a passed result showed only its step names). Not available: coverage, which test covers which file, results of other sessions or of CI.

The headline ("The order total is €50.00, expected €45.00") is made by rule from the message: one rule per matcher, the element named by
its label, role or test id. A message no rule knows shows its first line. Tests with the same matcher, element, expected and
received form one block. Each rule is tested on messages of several Playwright versions, since the text is not a contract.

**Steps and video are one viewer.** A step's start minus the test's start, minus the time the page was opened, is its place in the video:
measured on 1.66, right within half a second, and it needs no trace. A test with several pages has several videos: the one of the
page the step acted on, else the first. Without a video: the trace's picture per step; else the failure's screenshot.

## Environments and variables

An **environment** is a name and the values that go with it. It is defined once, in the project's settings, as today. Testing has no list
of environments and no variables of its own: a batch runs against one environment and gets that one's variables. The address of the site is one of
them. Its name is the project's choice (`BASE_URL`, `APP_HOST`…), so Testing does not know it: no screen shows an address, nothing is added
under a name we guess, nothing is compared. The environment's URL in the settings stays what it is today, the session browser's; Testing does not use it.

**Which one**
- A project with several environments has a picker beside Run: their names, the session's marked "This session". It starts on the session's.
  Changing it changes the next batches started in Testing for this session; the agent and the browser stay on the session's. The choice is
  kept with the session. With one environment there is no picker, and no name on the batches.
- A batch keeps its environment (`environment`: id and name). "Run again" uses it. "It passed at 11:50" looks at
  earlier batches of the same one, and the marks in Test cases are the latest results on the one picked. When the environment was
  deleted since, "Run again" uses the one picked beside Run, and the old batches keep its name.
- "3 files changed since" is not said when the tests opened a site on another computer: what a session changes does not reach it. Testing reads that
  from what Playwright reports (the `use.baseURL` it resolved), never from a variable. There it is said only when the test files themselves
  changed.
- "Ask the agent to fix" on a batch of another environment sends its name along. The agent reproduces on the session's own, and says when
  a fix must be deployed before the batch can pass.
- The agent's `run_tests` runs on the session's environment; it may name another when the user asks. That always goes through a card
  that names it ("Run 3 tests on Production"), whatever an agent changed: the tests get values this session does not
  have, and act on another site. "Allow for this chat" then holds for that environment only.
- Two batches on two environments may run together, by the `webServer` rule below: a config may have one for Local and none for Staging,
  so in practice only batches on Local take turns.

**What a batch gets**: exactly what a test run gets today for its environment: Renshi's own, global < project < environment. These are set
before Playwright starts, and `dotenv` and `node --env-file` keep a value that is already set (tried), so Renshi's win over the project's
`.env`. A variable declared without a value is passed empty, as today: else `.env` would fill it with another environment's
value without a word.

**The one notice.** A variable the test files read (`process.env.NAME`) that is declared in Renshi and has no value for this environment: "BASE_URL
has no value for Staging", above the Run bar, with "Add value" (today's dialog). It covers the address like any other, and never stops a run.

**Not in the first version**: a project with one config file, or one Playwright project, per environment. The setting holds one config for
the project; the agent can fold them into one.

**For the framework.** `session.environments`: id, name, and which is the session's. `session.variables(environment)`: names, whether
each has a value, never the value. `session.run({ environment })` starts the command with that one's variables, behind the card above. `openVariables(names,
environment)` opens the dialog. Values never reach an app's code or page.

## What set-up writes

`testing:set-up` reads the project first. Where it already has tests, their way of doing wins: nothing is moved or rewritten
unasked. In a project without tests it writes:

```
playwright.config.ts        one config; the address from a variable, with no fallback; webServer only for a local address
.env.example                the names the tests read, without values
tests/
  fixtures.ts               gives the tests their page objects
  auth.setup.ts             signs in once, for every test that needs it
  pages/basket.page.ts      one page object per page or part of one
  checkout/discount.spec.ts tests by feature, then by file
```

- **Page objects** hold the locators and the actions, never the checks of a test. Tests get them from fixtures, not with `new`.
- **An action is a step with a plain name**: `test.step('Apply the code SPRING10', …)`. These are the chapters of the video and the steps
  a person reads in Testing, so this practice is what makes our own screen readable.
- Locators a person would use: role, label, text; a test id when there is none. No CSS path, no XPath.
- Checks that wait (`await expect(locator).toBeVisible()`), never a fixed pause.
- Each test stands alone: its own data, any order, in parallel. Sites of others are mocked.
- Accounts and passwords are variables (`TEST_USER_EMAIL`), declared in Renshi for each environment; never in the code.
- The signed-in state is git-ignored, one file per environment (its name is in `RENSHI_ENVIRONMENT`), so two batches on two environments do not mix.
- Trace, video and screenshot are kept on failure. Retries only in CI. `@smoke` on the few tests that matter most.
- The address is a variable like the others: the name the project already reads, else `BASE_URL`. Without a value the config stops with a message
  that names it; a fallback to `localhost` would test the wrong site in silence.
- It finds the project's environments (docs, CI files, `.env.example`), proposes the ones missing with `set_environment`, declares the
  variables, the address among them, and asks for the values with their links, as `set-up-project` does. Then three tests of one important flow, run and passing.

From Playwright's own pages on best practices, page object models, authentication and web server.

**The second skill, `testing:write-tests`**, is for every later "add a test for…". Both skills read the same `practices.md` beside them;
without it, only the first tests would follow these rules. A skill's page lists such files under its text, each opening to read; a copy made with
"Duplicate to customize" takes them along.

## Batches at the same time

Today one batch runs at a time per session (`SessionTests.running`). Tried on 1.66 with two processes and separate `--output`:
- no `webServer` in the config: both pass;
- `webServer` with `reuseExistingServer: !CI` (the usual line; Renshi sets `CI=1`): the second stops at once, "is already used";
- `webServer` with `reuseExistingServer: true`: the second uses the first's server and fails when the first ends and takes it down.

So batches run together, except with a `webServer`, where they take turns: the next waits, shown as such, and starts by itself.
`playwright test --list --reporter=json` gives `config.webServer`, so we know before running. Sessions have their own folder but share
the computer's ports: two sessions of one project can still clash, as today, and the batch then says so.

## What the agents can do and read

The same as the person, through Testing's own server. Today: `list_test_cases`, `run_tests`, `wait_for_test_batch` (failures in full, with
the paths of pictures, videos, traces and the output). Added: `list_test_batches`, `stop_test_batch`, `read_test_batch`, and
`read_test_result` for any test of any batch: steps, tries, error, code, browser console, failed requests, what the test printed,
the server's output, files changed since it passed, paths of the picture, video and trace. Reading runs nothing, so it never asks.

## What was saved before

From the inventory, whose recommendation this plan takes:
- Old runs and selections keep their kinds (`test-batch`, `test-cases`) in core, small and read-only. Nothing is converted.
- The app lists them with its own through a read call, and numbers new runs after them.
- New runs attached to a message are `app-item`s. A new kind name would break an older Renshi, which has no fallback for
  one; step 0 adds that fallback.
- After going back to an older Renshi, old runs are there and new ones are not. Said in the release notes.
- The config a user chose (`ProjectSettings.testConfig`) is the app's starting value, then kept by the app, per project. It
  is changed behind the gear and on the app's page; its row leaves Project settings. The agent gets a tool for it in the app; `set_test_config` goes at the switch-over.
- The approval card and old transcripts keep reading `mcp__qa__run_tests` and `mcp__qa__list_test_cases`.

## Why not WebMCP

WebMCP lets a page declare tools a browser's agent calls. Tried on Electron 45.3.3 (Chromium 156):

| Page | Result |
|---|---|
| `https://` in a sandboxed frame, `enableBlinkFeatures: 'WebMCP'` | Tools register; Renshi can list and call them through the DevTools protocol |
| `renshi-app://`, same flag | Refused: "document.modelContext cannot be used when document.domain is enabled" |
| `renshi-app://` with `Origin-Agent-Cluster: ?1`, which lifts that | Electron stops (SIGTRAP), with or without the flag |

Even where it works, a tool lives as long as its page: the agent could not run tests with the tab closed. The draft is
also still being renamed. It may suit tools that act on what the user sees (filter, select); the frame's port could
carry those without Chromium's API.

## Steps

Each ships alone; today's tabs stay until the last.

| # | Step | Needs |
|---|---|---|
| 0 | Safety net: a fallback for an unknown kind; tests for `src/features/tests/renderer/lib.ts`; one real Playwright run in a check (a failure, a picture, a video). The wrong count of a stopped batch is fixed (pull request 84) | |
| 1 | Several servers: manifest, state and its migration, route, names, the app's page and the chat's list of servers | the design |
| 2 | Own tools: bundling, `tool()`, `mcp` in pages, `ToolSource` | 1 |
| 3 | Local packages | 1 |
| 4 | Jobs: `session.run` and its approval. **The tabs of today use them first** | 0 |
| 5 | Session context, environments and the names of variables, `mark` and `changedSince`, the app process's new life cycle, a slot per session, live pages | 4 |
| 6 | Skills, `composeSkill` | the design |
| 7 | Projects of an installation, views an app brings and where, preinstalled apps | the design |
| 8 | Files: `fileUrl`, `showInFiles`, richer items | 0 |
| 9 | Testing with its new view, beside the tabs of today, behind a development switch | 2, 5 to 8 |
| 10 | The switch-over: tabs, tools and briefing together, for new and old sessions | 9 |
| 11 | One release later: the old runner and panels go | 10 |

1, 4, 6, 7 and 8 can go at the same time; 2 and 3 after 1. The `build-app` skill learns each power in the step that
brings it. Never both sets of test tools in one chat. If the app fails to start, the old tabs are the fallback until 11.

Before 10, a decision on measures rather than on paper: does the agent find the tools as often, does a suite of 1,000 cases
stay smooth, and does every row of the inventory hold? If not, the framework stays useful and the old tabs stay.

## Risks

- **Tools found less often** once they are no longer on Renshi's own server (2). Measured before step 10.
- **One process for all sessions**: a crash ends every run of the app. Today a crash of that kind would end Renshi.
- **A public API shaped by one app**: the SDK's names are frozen once shipped. A small sample app with three servers, unlike
  Testing, is built in steps 1 to 8 to try them; names stay marked as experimental until 10.
- **Old kinds stay in core** for good: the price of not converting.
- **More in an agent's context**: each server costs tools and a briefing line. `Off` removes a tool; an app with many
  servers can have some turned off.

## Open

0. The choices marked (proposed).
1. Secrets in a local package's `env` (1): the `"local": true` rule above, or never?
2. May a page call the tools of a remote server (`mcp.testrail.…`) with the user's key? Proposed: not yet; `fetch` does it.
