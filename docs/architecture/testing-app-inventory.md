# Testing as an app: what exists and how it moves

State of the code at `846eb46`. It covers the built-in Playwright feature (`src/features/tests`, about 4,300 lines with
tests) and everything outside that knows about it. The framework plan is a separate document.

**How to read it.** Facts with a path were read in the code. Nothing was run: no test, build or app launch. Anything
deduced rather than read is marked *(inferred)*.

Short names used below:

- `T/` = `src/features/tests/`
- `A/` = `src/features/apps/`
- **Child** = the process that runs an app's `server.ts`
- **Frame** = the sandboxed page of an app

## 1. Every behaviour

### The framework capabilities the app needs

The tables refer to these by number.

| # | Capability | What apps have today | What is missing |
|---|---|---|---|
| C1 | Session context | `ServerSession` = id, title, project (`packages/app-sdk/src/types.ts:112`) | The session a call or page belongs to, its folder, files folder, environment, variables (secrets included), chat id |
| C2 | Jobs | Calls end at 60 s, `background.run` at 5 min, and the child stops after 5 min without a call (`A/main/server/process.ts:45-48`) | A job that outlives its call, keeps the child alive, reports progress, can be stopped, and is told before the child ends |
| C3 | Push to the page | A "database changed" event (`dataChanged`, `A/main/host.ts`) | Job progress, or a documented way to do it through the database |
| C4 | Agent tools | One vendor connector (a URL) per app. `server.ts` functions are not MCP tools | Tools defined by the app, with the chat, the abort signal and calls of up to 240 s |
| C5 | Approval | Access per connector tool | "This runs the project's code": the rule of `Chat.approveProjectCode` |
| C6 | Session files and media | The frame's CSP allows images from `data: blob: https:` and media from `data: blob:` (`A/main/frame-protocol.ts:57-58`) | Addresses for a session's files with Range support, limited to the app's own items |
| C7 | Rich items | `AppItemData` is text only: title, key, kind, text, url, path | Thumbnail, summary, problem count, live status, files, "used once" items, a prompt made by the app |
| C8 | Tabs | Views the user places, as `app:<view id>` | Default tabs, a condition ("only with a Playwright config"), opening one on a given item |
| C9 | Host actions | Open a link, drag out text, HTML, a link or an item | Open a file at a line in Files, show in the file manager, start a detached program |
| C10 | Processes | `child_process` gives the app the `system` tier: all of Node | The user's PATH, `.cmd` handling and process groups of `src/main/platform` |
| C11 | Project settings | An app's own data and keys | A setting per project, editable by the agent, with a row in Project settings |
| C12 | Briefing | A list of connectors and pages | A section written by the app, for this session only |
| C13 | Installed for everyone | Included apps are in the Marketplace, and the user installs them (`createInstallation`, `A/main/apps.ts:243`) | Installed at first launch and on update, with `system` allowed without a question |
| C14 | Interface kit | `@renshi/ui` | List and detail shell, lightbox, highlighted code, copy field, delete dialog |

### Finding and listing tests

| Behaviour | Where | Needs | Stays in core? |
|---|---|---|---|
| Find Playwright configs (6 extensions, depth 4, dependencies skipped) | `T/main/catalog.ts` `detectTests` | C1 (folder) | No |
| Detection at project add, 2 s after launch, and on demand; kept as `Project.tests` | `src/main/projects/projects.ts:11,47,51-69`, `src/main/index.ts:858`, `src/shared/core/projects.ts:17` | C8, C11; a "project added or opened" hook | Until the tabs no longer depend on it |
| Config used: the chosen one while it exists, else the shallowest | `pickConfig` in `T/main/catalog.ts`, called at `src/main/sessions/session.ts:265` | C11 | No |
| List cases with `playwright test --list`, 120 s limit | `T/main/playwright.ts:110` | C2 or a longer call (60 s today), C10 | No |
| One listing at a time, kept in memory per config, refresh on demand | `T/main/session-tests.ts:75-92` | None, but the cache goes with the child every 5 idle minutes | No |
| Case ids from file and title path, not from the line | `testCaseId` in `T/main/catalog.ts` | None. **The algorithm must not change**: history matches on it | No |
| Search by title path, file, tag | `findTestCases` in `T/main/catalog.ts` | None | No |

### Running

| Behaviour | Where | Needs | Stays in core? |
|---|---|---|---|
| Run some cases or the whole suite in the session's folder | `T/main/session-tests.ts:94`, `T/main/batch.ts:85-87` | C1, C2, C10 | No |
| One run at a time per session, with a clear refusal | `T/main/session-tests.ts:95` | A lock per session, not per app | No |
| Runs numbered 1, 2, 3… in the session | `T/main/session-tests.ts` `run` | C1. Must continue after the old runs | No |
| The session's variables, then `CI=1`, no colours, no HTML report | `T/main/playwright.ts:70-72`, `src/main/sessions/session.ts:262-270` | C1 with secret values | Core builds the variables |
| Renshi's reporter: a CommonJS file in `userData/playwright` | `T/main/reporter.ts` | A folder Playwright can load from (the app's data folder works) | No |
| Live results: events file read every 400 ms, shown every 300 ms | `T/main/batch.ts:129`, `T/main/session-tests.ts:36,123` | C3 | No |
| Verdict: any failure fails the run; flaky, skipped and "did not run" kept apart | `T/main/batch.ts` | None | No |
| Stop: SIGINT to the group, SIGKILL after 5 s; on Windows the tree ends at once | `T/main/playwright.ts:141-147` | C2, C10 | No |
| Deleting a running batch, deleting the session or quitting stops the run | `T/main/session-tests.ts:252-257`, `src/main/sessions/session.ts:888,897`, `src/main/sessions/manager.ts:493,602` | C2; "item deleted", "session deleted" and "quitting" hooks | Core sends the hooks |
| A run cut by a quit is marked stopped at the next load | `T/main/session-tests.ts:53-60` | C2 | Core, for old runs |
| Output log, last 512 KB, cut at a line | `T/main/session-tests.ts:39,174` | C6 or a server call | No |
| Open a trace: `playwright show-trace`, detached | `T/main/playwright.ts:153-162` | C9, C10 | No |
| User runs counted as `tests_run`; the agent's are not | `T/main/handlers.ts:28` | A telemetry event an app may send, counts only | Core decides |

### The agent

| Behaviour | Where | Needs | Stays in core? |
|---|---|---|---|
| `list_test_cases`, `run_tests`, `wait_for_test_batch` on the `qa` server | `T/main/tools.ts:34,54,76`, registered at `src/main/tools/mcp.ts:14,82-87` | C1, C4 | The server, no; the gating table, yes |
| Waits of at most 240 s, since HTTP clients give up at 300 s | `T/main/tools.ts:31` | C4: over the 60 s call limit | The limit is core's |
| Asks before running code the agent changed, in Ask first and Auto-accept edits; the user's own runs never ask | `src/main/chats/chat.ts:461-480`, `T/main/tools.ts:44,65` | C5 | Yes, the rule is core's |
| The approval card knows these tools by full name | `src/renderer/src/chat/composer/permissions.ts:37` (`mcp__qa__run_tests`, `mcp__qa__list_test_cases`) | C5, with the tool marked rather than named | Yes, old names kept |
| "# Automated tests" in the briefing | `T/main/agent-text.ts`, `src/main/sessions/briefing.ts:22,245-246` | C12 | No |
| Catalogue as Markdown (300 lines at most), result text, prompts | `T/main/agent-text.ts` | C4, C7 | No |
| Tool rows in the transcript | Generic: `toolLabel`, `toolSummary`. No test-specific row | C4: a readable name | Yes |
| Tool telemetry calls `qa` "app" and other servers "other_mcp" | `src/shared/telemetry.ts` | C4 | Yes |

### Attaching to a chat

| Behaviour | Where | Needs | Stays in core? |
|---|---|---|---|
| A batch is an Attachable: pill, title, summary, failure count, live state | `T/shared/kind.ts`, `T/main/kind.ts`, `T/renderer/kind.tsx` | C7 | A read-only kind for old runs (section 2) |
| Thumbnail: first failure's screenshot | `T/renderer/kind.tsx` | C6, C7 | Same |
| Attach cases: used once, tied to the chat, writes `cases.json` | `T/main/session-tests.ts:215` | C7 | Same |
| Hover card, paperclip group "Captures", `@` group "Tests" | `T/renderer/kind.tsx`, `src/renderer/src/chat/composer/use-mentions.ts:6` | C7 | Yes, generic |
| Click on a pill: opens the batch or case in its tab | `T/renderer/kind.tsx` | C8 | Routing is core's |
| Drag a batch row onto the chat | `T/renderer/TestBatchesPanel.tsx:132` (`ARTIFACT_DRAG_TYPE`) | C7 (an app's drag can carry an item today) | Drop side, yes |
| "Attached" and "sent" marks on rows | `T/renderer/TestBatchesPanel.tsx` | C7: the app must learn the item's state | State is core's |
| Delete with confirmation; the folder goes too | `T/renderer/TestBatchesPanel.tsx`, `src/main/sessions/attachables.ts` | C7, C14 | Ledger is core's |

### The two tabs

| Behaviour | Where | Needs | Stays in core? |
|---|---|---|---|
| Test Cases and Test Results, shown with a config or any past batch | `T/renderer/tab.tsx`, `src/shared/core/workspace-tabs.ts:4,11-12`, `src/renderer/src/workspace/tabs.ts:28-29,44-45` | C8 | No |
| Reachable from the launcher, + and the palette. No keyboard shortcut | Same; `src/shared/core/shortcuts.ts` has none | C8 | No |
| Cases: tree, search, filters, ticks, counts, Run all, Run N, Stop n/m, Attach | `T/renderer/TestCasesPanel.tsx`, `TestCaseList.tsx`, `TestCaseFilters.tsx` | C3, C14 | No |
| Case page: facts, history of 5 then all, code, Show in Files | `T/renderer/TestCaseDetail.tsx` | C1 (read project files), C9, C14 | No |
| Results: list, headline, re-run, re-run failed, failures first | `T/renderer/TestBatchesPanel.tsx`, `TestBatchView.tsx` | C3, C14 | No |
| Screenshots in a lightbox, video player | `T/renderer/TestResultDetails.tsx:73,79` | C6, C14 | No |
| Other files and the batch shown in the file manager; error opens the file at its line | `T/renderer/TestResultDetails.tsx`, `T/main/handlers.ts` | C9 | Path check is core's |
| Live log while open, read every 1.5 s | `T/renderer/TestBatchOutput.tsx` | C3 or calls | No |
| Copy command, technical details | `T/renderer/TestBatchTechnicalDetails.tsx` | C14 | No |
| Ticks and filters are lost when the tab unmounts | Component state in `TestCasesPanel.tsx` | None. A kept frame would behave better | No |

### Settings, skills, docs and scripts

| Behaviour | Where | Needs | Stays in core? |
|---|---|---|---|
| "Playwright tests" row: choose a config, Detect again | `src/renderer/src/settings/ProjectSettingsPage.tsx:262-298`, `settings/core-pages.ts:93` | C11 | Until C11. Its text still says "Batches" for Test Results |
| `set_test_config`, and the config in `get_project_settings` | `src/main/tools/settings-server/project.ts:232-239,432`, `access.ts:131` | C11 | Same |
| The setup skill sets the config | `src/features/skills/shared/builtin-skills.ts:86,104` | C11: name the new tool | Skill, yes |
| `draft-test-cases` and the `draftsTestCases` profile field | `builtin-skills.ts`, `src/shared/profiles.ts:192` | Nothing: manual cases in Markdown, unrelated to Playwright runs | Yes. Could move to the app later |
| Smoke test opens both tabs on a project with a config, never a real run | `scripts/smoke.cjs:14,51,63-68,199` | Update at the swap | Yes |
| Old test calls named in the frame's frozen legacy list | `A/frame/runtime/legacy-api.ts:43-44` | None | Yes, frozen |
| Docs | Root `CLAUDE.md`, `README.md`, `GLOSSARY.md:124-133`, `T/CLAUDE.md`, the workspace's `CLAUDE.md` | Update at the swap | Yes |

Not related, despite the word: the Playwright MCP server of `src/features/browsers`, its output folder, and the findings
report. No notification or sound exists for the end of a run.

## 2. Saved data

### What is on disk

| Data | Where | Note |
|---|---|---|
| Batches and case selections | `artifacts` of `userData/sessions/<id>.json` | The whole object: runs, results, absolute `dir`, `capturedIn` or `startedBy` |
| Copies of sent items | `items[].artifacts` in each chat's file | A batch attached and sent is saved twice |
| Attached ids and queued messages | The session's chats | Refer to items by id |
| A batch's files | `<files folder>/test-batches/<time>-<id>/`: `events.ndjson`, `output.log`, `batch.json`, `output/` | `batch.json` is written only at a normal end (`T/main/batch.ts:253`) |
| A selection's files | `<files folder>/test-cases/…/cases.json` | Same layout |
| Detected configs, chosen config | `Project.tests`, `ProjectSettings.testConfig` | |
| Catalogue, ticks, open tabs | Nowhere | In memory only |

### Rules that limit the choice

- The session format is 2. New fields are optional and the version stays 2 (`src/main/sessions/CLAUDE.md`, the store).
- A file with another version is **skipped**: "newer than this app" (`src/main/sessions/store.ts:192-193`). Raising the
  version would hide sessions from anyone who goes back a version.
- The kind registries have no fallback (`src/shared/attachables/index.ts:41`, `src/main/attachables/index.ts:35`,
  `src/renderer/src/attachables/index.ts:38-44`). An item of an unknown kind makes the caller throw *(inferred from the
  code)*. So old kinds cannot be dropped, and a new kind name breaks older versions.
- Two load-time steps know batches: the format 1 migration (`store.ts:142,144`) and the rename of the files folder,
  which also fixes paths nested in selections (`src/main/sessions/legacy-files-folder.ts`).

### Options

| | (a) Core keeps a small read-only kind | (b) The app reads the old folders | (c) Convert at load |
|---|---|---|---|
| Idea | `test-batch` and `test-cases` stay in the three registries, without run, stop or tools | The app scans `test-batches/` | Old items become app items in the session and chat files |
| Old messages still show | Yes | No: pills still need a kind | Yes, if chat files are converted too |
| Runs cut by a quit | Yes | Lost or partial: no `batch.json` | Yes |
| Data rewritten | None | None | Session and chat files, one way |
| After a downgrade | Old runs intact | Old runs intact | Old runs shown as app items, with less detail |
| Cost | About 3 kind entries and one read-only view stay in core | A reader, plus (a) anyway | A migration, nested paths, partial failures |

### Recommendation: (a), with the app listing old runs through core

1. Keep both kinds in core, read-only: title, prompt, summary, thumbnail, delete, show in the file manager. Keep the
   "cut by a quit" repair.
2. Give the app a read call for a session's old runs. It shows them in its list with its own, so history and
   "last result" stay whole. The app never writes them.
3. New runs get numbers after the highest old one.
4. Never convert. A click on an old pill opens the run in the app, or a plain core view if the app was removed.

**Risks**

| Risk | Answer |
|---|---|
| After a downgrade, new runs are not in the old tabs | Accept and say so in the release notes. Their files stay on disk |
| A new kind name in session files breaks older versions | Save new runs as `app-item`, which versions with apps know. Otherwise ship a fallback for unknown kinds at least one release before |
| A downgraded Renshi has an installation of an app it does not include | Not checked. Test it before the pre-install step |
| Two shapes of run in the app | One adapter in the app, tested on real old files |
| Old kinds stay in core for good | The real price of (a). Small, and frozen |

## 3. Behaviours at risk

| Behaviour | Today | Risk as an app | What parity needs |
|---|---|---|---|
| **Run longer than a call** | The main process owns it | The child is killed 60 s into a call, 5 min into background work, or after 5 idle minutes | C2. A running job counts as activity |
| **Child killed or restarted** (update, code change, a call that times out) | Does not exist | The child ends by SIGKILL (`A/main/server/process.ts:191,455`), without warning. Playwright runs in its own group, so it goes on with nobody reading it *(inferred)* | Warn, wait, then end. Core records job groups and ends them itself. Updates wait for the run |
| **One call stops every session's runs** | Each session has its own object in main | One child serves all sessions. A listing that times out in one session kills the runs of the others *(inferred)* | Jobs outside the child, or a timeout that fails the call and spares the child |
| **Quitting during a run** | Main sends SIGINT. The run is marked stopped at the next load | The child may die before it can pass SIGINT on | "Quitting" hook, then core ends the group |
| | Main's 5 s SIGKILL timer may die with the app, so a stuck browser may already survive today *(inferred)* | Same | Worth fixing in either design |
| **SIGINT to the group** | `groupSpawn`, `killGroup` in `src/main/platform` | Not offered to apps. `child.kill()` reaches only the leader | C10, or core starts the process |
| **Windows `.cmd`** | Shim read, `node` found on PATH, else quoted for `cmd.exe` (`T/main/playwright.ts:57-64`) | Node refuses to start `.cmd` files directly. A copy in the app would drift. Never run on real Windows, per the root `CLAUDE.md` | C10 |
| **User's PATH** | `adoptUserPath()` awaited before each start | The child takes main's variables at its start, perhaps before the PATH is ready *(inferred)* | Wait for it before a `system` child starts |
| **One run per session** | A field of `SessionTests` | A lock in the child's memory is lost at a restart, while the old Playwright may still run | Lock kept with the job, by session |
| **Several sessions at once** | Independent | Same child, so CPU and crashes are shared | Job state keyed by session; test two at once |
| **Live updates every 300 ms** | The whole batch is sent each time | A page re-reading the database every 300 ms, for a large suite, may be slow *(inferred)* | Send changes only, per session. Measure with 1,000 cases |
| **Video and images** | `renshi-artifact://` with Range, 206 and 416 (`src/main/sessions/files.ts:86`) | Blocked by the frame's CSP. Blobs would load whole videos in memory | C6. The address must check the app and the session, as today's check on the window does not tell frames apart *(inferred)* |
| **Opening a trace** | Detached, outlives Renshi | The child can do it in `system`, but the viewer must not die with the job | C9 or a "detached" start |
| **Drag onto the chat** | The row carries an id | Works for text items, after a real press in the frame. A batch needs its files and picture | C7 |
| **Drag of files to other apps** | Not offered by the tests feature | No loss | None |
| **Keyboard focus** | Same document: Tab, arrows and shortcuts just work | Renshi grants focus only when nothing else holds it. Keys are relayed | Test: opening from a pill, search field, lightbox Escape, menu shortcuts |
| **Dialogs, menus and lightbox** | Cover the window | Must use the frame's lifted overlays | C14 |
| **Approval before running code** | Decided in main | If the app decides, the app can skip it. Its page could also start a run in the agent's name | C5 stays in core. Core marks who calls: agent or user |
| **Secrets in the environment** | Never leave main except to Playwright | The app's code receives them | Only for this app, or core starts the process and the app never sees them |
| **Tool names** | `mcp__qa__run_tests` | Saved transcripts and the approval list use it, and so may an agent's own "always allow" choices *(inferred)* | Keep the `qa` names, or keep aliases. A briefing change restarts agent processes |

**The choice that removes most of these risks:** core owns the process (start, group, variables, stop, log file) and the
app owns what it means (arguments, reporter, results, pages). Then a child restart loses no run, and the Windows, signal
and secret rows need no copy in the app.

## 4. Order of moves

Each step ships alone. The built-in feature works until step 7, so every earlier step can be undone by leaving it out.

| Step | What ships | User sees | Proof |
|---|---|---|---|
| 0. Safety net | Fallback for unknown kinds. Tests for `T/renderer/lib.ts` (none today). One real Playwright run in a check, with a failure, a picture and a video | Nothing | New tests; the three `kinds.test.ts` |
| 1. Session context and host actions (C1, C9) | Framework only | Nothing | `sdk.test.ts`, `surface.test.ts` (the SDK's surface is frozen: additions raise the minor) |
| 2. Jobs and processes (C2, C3, C10) | Core runs jobs. **The built-in feature uses them first** | Nothing | `session-tests.test.ts` unchanged; `process.test.ts` |
| 3. Media, rich items, kit (C6, C7, C14) | Framework only | Nothing | `frame-protocol` tests, `attachables.test.ts`, the three `kinds.test.ts` |
| 4. Tabs, settings, briefing, tools (C4, C5, C8, C11, C12) | Framework only, tried with a small sample app | Nothing | `mcp.test.ts`, `chat.test.ts:517`, `tabs.test.ts`, `briefing.test.ts` |
| 5. The app, read-only, hidden | Lists cases and old runs through core | Nothing, or a developer switch | Side-by-side check against the built-in tabs |
| 6. The app runs tests | Its pages and tools call the same jobs. Moved tests: catalogue, batch, agent text | Switch, for those who try it | `catalog.test.ts`, `tools.test.ts`, `session-tests.test.ts`, ported with the same cases |
| 7. Swap | Installed for everyone (C13). Built-in tabs, tools and briefing give way **together**, for new and old sessions | Same tabs, same names, same tools | Smoke test; a session file from before; a downgrade by hand |
| 8. Clean up, one release later | Delete the runner, contract and panels. Old kinds stay, read-only | Nothing | `legacy-files-folder.test.ts`, `outgoing.test.ts`, the three `kinds.test.ts` |

Rules for the swap:

- Never offer both sets of tools to one agent: two `run_tests` would also be two locks.
- The lock and the numbering are shared from step 2, so the built-in feature and the app cannot run at once.
- If the app fails to build or start, the built-in feature is the fallback until step 8.

### Which tests prove which behaviour

| Test file | Proves |
|---|---|
| `T/main/session-tests.test.ts` | Runs, filters, variables, split events, log tail, one at a time, stop, delete, quit, attach, files stay inside |
| `T/main/tools.test.ts` | The three tools, unknown ids, asking before running, refusals |
| `T/main/catalog.test.ts` | Listing, stable ids, tags, errors, search, detection, chosen config |
| `T/main/handlers.test.ts` | The calls from the page, telemetry count |
| `kinds.test.ts` in shared, main and renderer `attachables/` | Titles, prompts, summaries, thumbnails, groups, opening |
| `src/main/sessions/attachables.test.ts` | Attach, send, sweep, delete |
| `src/main/sessions/briefing.test.ts`, `src/main/chats/outgoing.test.ts` | What the agent reads |
| `src/renderer/src/workspace/` `tabs`, `pills` and `reveal` tests | When tabs show, what a click opens |
| `src/main/sessions/legacy-files-folder.test.ts` | Old paths in old batches |
| `A/main/server/process.test.ts` | Timeouts, idle stop, tiers |

**Not proved by any test today:** the real Playwright command line, the real reporter, SIGINT to a real group, Windows,
video in the page, opening a trace, and all the panels. The tests use a fake process.

## 5. Arguments against

- **No gain in safety.** Running Playwright needs the `system` tier: all of Node, without limits.
- **Core keeps a lot.** Old kinds, approval, variables, process control, tab routing and file serving all stay.
- **The framework must grow by 14 capabilities.** Several (rich items, session media, jobs) become a public API that is
  frozen once shipped, with one user to prove their shape.
- **More ways to fail.** A shared child, a build step and an update cycle for something that runs in main today.
- **Agent churn.** Any change in the briefing restarts agent processes, and new tool names no longer match old transcripts.

What speaks for it: the same capabilities let any app do this work, the feature can be updated or replaced on its own, and
projects without Playwright carry less. The case rests on other apps using C1 to C8. If Testing were the only user, moving
it would cost more than it returns.

A middle way: do steps 0 to 4, build one other app on them, then decide on step 5.

## 6. Not checked

- What a Renshi without the Testing app does with its saved installation.
- Whether a Playwright process really survives a killed child, or a quit, on each OS.
- How fast a frame is with 1,000 or more cases updating live.
- Anything on real Windows or Linux.
