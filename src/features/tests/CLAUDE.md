# Tests

The project's Playwright suite, run from Renshi. `detectTests` lists the `playwright.config.*` files of a folder (six
folders down, level by level, `MAX_FOLDERS` read at most; big non-source folders and Python virtual environments skipped). `SessionMeta.tests` is the session's own
(`Session.seedTests` before a new one's first message; `Session.syncTests` the first time one is shown or sent to in
a launch, at a turn's end, when the branch checked out moves): a worktree's branch may have one the project folder
lacks. `Project.tests` is the project folder's (added, 2 s after launch).

The config choice `ProjectSettings.testConfig` offers both (`projectConfigs`); "Detect again" in Project settings
looks for both (`SessionManager.detectTests`). A session whose folder has one gets two workspace tabs, Test Cases and
Test Results (tab id `batches`). Glossary: a **test batch** (`TestBatch`) is the unit of execution, a **run**
(`TestRun`) is one case's verdict in it, with a `TestRunResult` per Playwright project.

## How

- Tests are never parsed by us: `playwright test --list --reporter=json` (JSON
  to a temp file, never stdout; `CI=1`) gives the `TestCatalog`, one `TestCase` per `test()` with projects collapsed
  and a stable id (sha256 of file + describe/title path, never the line).
- Running = `BatchProcess`: one `playwright test` in the session's folder with the session's variables,
  `--reporter=list,<renshi-reporter.cjs>` (our CommonJS reporter, written to `userData/playwright`, appends NDJSON events
  to `$RENSHI_TEST_EVENTS`; main polls the file), `--output=<batch dir>/output`, `--trace=retain-on-failure`.
- A selection runs as anchored `^<abs file>$:<line>` filters; results of unselected tests sharing a line are dropped.
- On Windows the `.cmd` shim's script runs with node directly (no cmd.exe quoting, no line limit).

## Seams

- `shared/`: the types, `isTestBatch` / `isTestCaseSelection`, the kinds, and the IPC contract `testsContract`
  (`window.api.tests`, in `CONTRACTS`, all `invoke`): `detect(projectPath)`, `list(sessionId, refresh?)`,
  `run(sessionId, caseIds)` (all when empty), `stop`, `log(sessionId, batchId)` (the last 512 KB),
  `openTrace` / `reveal(sessionId, batchId, file)` (`file` relative to the batch folder), `attach(chatId, caseIds,
  batchId?)`. No event: batches reach the renderer in the session's `artifacts` event (at most every 300 ms while one
  runs).
- `main/SessionTests`: one per `Session` (`session.tests`), a session slice. The session provides `TestsHost`:
  `attachables` (the ledger seen through `test-batch` and `test-cases`, with `folder` for a new batch or selection), `cwd`, `config` (`pickConfig` of the session's
  configs and the settings choice), `env` (the session's variables), `environment` (its name, shown on the batch),
  `reporterDir` and `runner`. Its constructor marks batches still running at quit
  stopped ("The app quit while this batch was running.", unfinished runs did-not-run); its `deleted` hook stops a
  running batch that is deleted, `dispose` the running one. One batch at a time; one listing at a time, kept per config.
- `main/playwright.ts`: the only file starting processes (`nodePlaywright`: list, start, show-trace; each in its own process
  group, `groupSpawn`; `TestProcess.stop` sends SIGINT to the group, as Ctrl-C would, then SIGKILL after 5 s, or ends
  the process tree on Windows; a `webServer` Playwright put in its own group survives only a runner that ignored
  SIGINT for 5 s, unverified on Linux). The batch reads the events file from where it left off, `log` only its tail. `BatchProcess` (`batch.ts`) and the slice
  take a `PlaywrightRunner`, so the tests run against a fake process writing reporter events.
- `main/catalog.ts`: `detectTests` (app-wide: core's projects.ts calls it), `pickConfig`, `catalogOf` (a `--list`
  report to a catalog), `testCaseId`, `findTestCases`.
- `main/registerTestTools`: `list_test_cases` (query = words of the title path, file or @tags), `run_tests` (case ids
  or `all`; sets `startedBy` + `byAgent`, shown as "Agent" in Test Results) and `wait_for_test_batch`, on the `qa`
  server for every chat with a profile (`{ tests, chatId, signal, approveRun }` from the gating table in
  mcp.ts). Both waits last at most 240 s per call (HTTP clients drop a response after 300 s), then return the progress.
- Before Playwright loads the project's code (`run_tests`; `list_test_cases` unless `SessionTests.listed` answers it),
  `approveRun` goes through `Chat.approveProjectCode` (asks once after an agent changed files in the folder). Declined: the tool
  says so, `list_test_cases` answers from the last listing when there is one. Runs started in Test Results never ask.
- `main/testsHandlers`: main's side of the contract (`tests_run` tracked there); `detect` is core's
  `SessionManager.detectTests` (saves the projects list, then its sessions), `reveal` Electron's `showItemInFolder`.
- `main/` agent text: `testBatchPrompt` / `testCasesPrompt` (through the kinds), `testCatalogMarkdown`, `batchResult`,
  and `automatedTestsSection(config, cwd)`: the briefing's "# Automated tests", placed by `sessions/briefing.ts` for
  every chat with a profile (only with a config): run_tests whenever the user asks for a run, the shell
  (`npx playwright test`, the session's variables are in the agent's env) only for its own quick checks. Codex's
  `shell_environment_policy` (`codexConfig`, features/agents) lets `*KEY*`/`*TOKEN*` variables reach those commands;
  only Renshi's own model keys are left out.
- `renderer/`: `testCasesTab` / `testBatchesTab` (there with a Playwright config, or once a batch ran),
  `TestCasesPanel` (a `wide` list tab whose `renderList` is `TestCaseList`, a folder tree with checkboxes; the footer
  runs all, the ticked ones, attaches them, or stops a running batch; `TestCaseDetail` on the right),
  `TestBatchesPanel` → `TestBatchView` (runs, per-project results, screenshots and videos over `renshi-artifact://`,
  traces in `playwright show-trace`, the output), helpers in `lib.ts`.

## Its Attachable kinds

`test-batch` (kept, never single-use; folder `test-batches`; its failed tests are its problems; the pill's thumbnail is
the first failure's screenshot; @ menu group "Tests") and `test-cases` (`TestCaseSelection` with `cases.json`, folder
`test-cases`: single-use and chat-bound, swept when taken off unsent). Entries `testBatchSharedKind` /
`testCasesSharedKind`, `testBatchKind` / `testCasesKind`, `testBatchRendererKind` / `testCasesRendererKind`, listed by
core's three kind registries.

## Still outside this folder

The tab ids, labels and default slots (shared/core/workspace-tabs.ts); `Project.tests` (shared/core/projects.ts), `SessionMeta.tests` and
`Session.syncTests` (main/sessions), `detectProjectTests` / `detectAllProjectTests` (main/projects/projects.ts); `ProjectSettings.testConfig` and its Project settings
row; Codex's shell environment policy (features/agents).
