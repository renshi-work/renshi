# Testing as an app: what held at the switch-over

Step 10 of `app-powers-plan.md` made Testing (`vqa/testing`) the place of the tests. This is every behaviour row of
`testing-app-inventory.md`, section 1, and its saved data (section 2), as it stands after it: **holds**, **differs**
(how), or **lost** (why). "Checked" says where: in the code (with its test), or in the built app (`pnpm try`, fake
agents, a throwaway data folder).

Where Testing is installed and cannot start, the built-in feature stands in, whole, as before (`src/features/tests/CLAUDE.md`,
"Since Testing"); the rows below are about Testing itself.

## Finding and listing tests

| Behaviour | Now | Checked |
|---|---|---|
| Find Playwright configs (6 extensions, depth 4) | Holds: Testing finds them itself (`playwright.ts`); `Project.tests` is still detected, for the stand-in | Code, `testing.test.ts` |
| Detection at project add, at launch, on demand | Differs: Testing looks each time it lists; "Detect again" left Project settings with the config row | Code |
| Config used: the chosen one, else the shallowest | Holds: the chosen one is Testing's setting `config` per project, started from `ProjectSettings.testConfig` | Code, `main/testing.test.ts` (`startingSettings`) |
| List with `playwright test --list` | Holds, as a session job without the 60 s call limit | Code, `testing.test.ts` |
| One listing at a time, kept per config | Holds, kept in Testing's database (survives the child) | Code, `testing.test.ts` |
| Case ids from file and title path | Holds: the same ids, so old runs and new name the same test | Code, `catalog.ts` |
| Search by title path, file, tag | Holds (`tree.ts`, and `list_test_cases`' query) | Code, `tree.test.ts` |

## Running

| Behaviour | Now | Checked |
|---|---|---|
| Run some or all in the session's folder | Holds | Code, `testing.test.ts` |
| One run at a time per session | Differs: a second batch waits its turn instead of being refused | Code, `testing.test.ts` |
| Runs numbered 1, 2, 3… after the old ones | Holds: numbered after the batches of before (`oldTestBatches`) | Code, `testing.test.ts` ("numbered after those of before") |
| The session's variables, `CI=1`, no HTML report | Holds; the values never reach Testing's code | Code, `app-jobs.test.ts` |
| Renshi's reporter | Holds: Testing's own `reporter.ts` | Code |
| Live results | Holds: read every 300 ms, pages follow the database | Code |
| Verdicts: flaky, skipped, did not run apart | Holds, with every try kept | Code, `testing.test.ts` |
| Stop: SIGINT to the group, then SIGKILL | Holds: `session.run`'s `stop()` | Code, `app-jobs.test.ts` |
| Deleting the session or quitting stops the run | Holds (session jobs); a running batch is not deleted from its page | Code |
| A run cut by a quit is marked stopped | Holds (`onJobsLost`) | Code, `testing.test.ts` |
| Output, the last part, cut at a line | Holds: the last 200 KB on the page; old batches the last 512 KB as before | Code, `old.test.ts`, `testing.test.ts` |
| Open a trace, detached | Holds | Code |
| Person's runs counted as `tests_run`, the agent's not | Holds: sent when a page calls `run` (`testsRunEvent`) | Code, `main/testing.ts` |

## The agent

| Behaviour | Now | Checked |
|---|---|---|
| `list_test_cases`, `run_tests`, `wait_for_test_batch` | Holds, on Testing's server, with `list_test_batches`, `read_test_batch`, `stop_test_batch`, `read_test_result`; never both sets in one chat | Code, `agent-connectors.test.ts`, `mcp.test.ts`; `pnpm check:agents` |
| Waits of at most 240 s | Holds | Code |
| Asks before running code the agent changed | Holds: `asks: 'command'` through `Chat.approveJob` | Code, `app-jobs.test.ts` |
| The approval card knows the old names | Holds: `mcp__qa__run_tests` / `mcp__qa__list_test_cases` stay in `permissions.ts` for old transcripts and the stand-in | Code |
| "# Automated tests" in the briefing | Differs: Testing's server is told under Other tools with its `about`, its tools loaded up front (`always`); the section returns only with the stand-in | Code, `briefing.test.ts` |
| Catalogue, result text, prompts | Holds: `agent-text.ts` | Code, `tools.test.ts` |
| Tool rows in the transcript | Holds (generic rows) | Code |
| Tool telemetry calls `qa` "app" | Differs: Testing's tools count as `other_mcp`, like any app's server; `tests_run` is kept | Code |

## Attaching to a chat

| Behaviour | Now | Checked |
|---|---|---|
| A batch as an item: pill, title, failures | Differs: new batches are `app-item`s (`ask.ts`); old ones keep their kind, read-only | Code, `pages.test.ts`; built app |
| Thumbnail: first failure's screenshot | Holds (`image` of the item) | Code, `pages.test.ts` |
| Attach cases, used once | Differs: tests go as an item, with Ask the agent; no `cases.json` | Code, `pages.test.ts` |
| Hover card, `@` group "Tests" | Differs: new batches show as Testing's items; old pills unchanged | Code |
| Click on a pill opens the batch | Holds: old pills open Testing's page (`/batches/<n>`, `/cases`), or its "not installed" tab, or the old tab while it stands in | Code, `kinds.test.ts`, `app-pages.test.ts`; built app |
| Drag a batch row onto the chat | Holds for new batches (`batchDrag`); old rows do not drag | Code |
| "Attached" and "sent" marks on rows | Lost: an app does not learn an item's state yet | — |
| Delete with confirmation | Holds for new batches; old ones are read-only in Testing | Code |

## The tabs

| Behaviour | Now | Checked |
|---|---|---|
| Test Cases and Test Results | Differs: one view, Testing, in sessions of Git projects and of those the user adds it to; the two tabs only stand in | Code, `tabs.test.ts`; built app |
| Launcher, + and palette | Holds, as an app view | Built app |
| Tree, search, filters, ticks, Run all, Run N, Stop | Holds | Code, `tree.test.ts` |
| Case page: facts, history, code, Show in Files | Holds for runs made in Testing; old runs are not in a test's history | Code |
| Results: list, re-run, re-run failed, failures first | Holds; an old batch has no Run again | Code |
| Screenshots enlarged, video player | Holds (`fileUrl`, old files too: `AppFileRoots.session.kept`) | Code, `app-files.test.ts` |
| Batch in the file manager, error opens the file at its line | Holds | Code |
| Live output while open | Holds | Code |
| Copy command, technical details | Holds | Code |
| Ticks and filters lost when the tab unmounts | Differs, better: kept by the page's view state | Code |

## Settings, skills, docs and scripts

| Behaviour | Now | Checked |
|---|---|---|
| "Playwright tests" row in Project settings | Differs: gone; Testing's gear (setting `config`) | Code, `pages.test.ts` |
| `set_test_config`, the config in `get_project_settings` | Differs: `set_app_setting`; `get_project_settings` lists the configs and points to it | Code, `mcp.test.ts` |
| The setup skill sets the config | Differs: through `set_app_setting` | Code |
| `draft-test-cases` | Holds, built-in; it points at Testing's skills and tools | Code |
| Smoke test opens both tabs | Differs: both absent (Testing has the tests) | Code |
| Legacy frame calls | Holds, frozen | Code |
| Docs | Updated (root, README, GLOSSARY, the features' CLAUDE.md) | `src/docs.test.ts` |

## Saved data

| Data | Now | Checked |
|---|---|---|
| Batches and selections in the session file | Holds: kinds kept, nothing converted | Code |
| Copies of sent items in chats | Holds | Code |
| A batch's files | Holds, read by Testing through Renshi (it cannot write there) | Code, `session-tests.test.ts` |
| `Project.tests`, `ProjectSettings.testConfig` | Holds, kept; `testConfig` is `internal` | Code |
| After going back to an older Renshi | Old runs are there, Testing's are not (their files stay) | Release notes |
| A non-Git project | Gained: Testing is not there by itself ("All projects" covers the Git ones), but the user can add it to such a project, where it works; only "files changed since" a run is missing | Code, `shared/places.test.ts` |

## Measured

- 1,000 tests (`testing.test.ts`, "holds 1,000 tests"; `RENSHI_MEASURE=1` prints the times), in ms on the Mac this was built on:
  the list's data 45, its tree 1, a search 1, a result filter 0, the marks 46, a batch opened 44, the batches 0, one
  result 2; a run of the 1,000 through the fake Playwright, to the end, 1,825 (read every 300 ms). Each read stays
  under 300 ms in the test. Not measured: drawing 1,000 rows in the frame.
- The agents (`pnpm check:agents`, mock model): Claude Code 2.1.346 lists Testing's tools, has them up front and its
  `run_tests` reaches Testing; Codex 0.175.0 lists them, deferred behind its tool search (Codex has one switch for every
  server, so `always` cannot reach it). Copilot and DeepSeek were not installed where this was run.
- With real models, on the person's own sign-in: `pnpm check:agents claude codex --real-model`. Not run here.

## Seen in the built app

`pnpm build`, then the built app on throwaway data folders with the fake agents (no message sent):
- A new user gets Testing, its view in sessions. An old user without a proof does not; Testing is in the Marketplace
  (included). An old user who chose a config gets it, the config as Testing's setting for that project.
- An old user's session holding a batch of before, sent in a message: at the next launch Testing comes (the batch is the
  proof); the pill "Test batch #1" opens Testing's `/batches/1` with that batch (1 of 2 failed, its failure in words).
- Testing uninstalled: the pill opens "Testing is not installed. Batch 1 is kept in this session. Install Testing to
  see it."; installed again, the pill opens the batch in Testing.
- Testing's program broken on purpose (a copy of the built app whose `resources` hold a Testing that throws): the pill
  opens the old Test Results tab, under "Testing could not start … It does not build: …".
