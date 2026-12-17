# Tests

The project's Playwright suite, run from Renshi, before the Testing app took it over (below). `detectTests` lists the
`playwright.config.*` files of a folder (six folders down, level by level, `MAX_FOLDERS` read at most; big non-source
folders and Python virtual environments skipped). `SessionMeta.tests` is the session's own (`Session.seedTests` before
a new one's first message; `Session.syncTests` the first time one is shown or sent to in a launch, at a turn's end,
when the branch checked out moves): a worktree's branch may have one the project folder lacks. `Project.tests` is the
project folder's (added, 2 s after launch).

The `detect` call looks for both (`SessionManager.detectTests`). While these tabs stand in for the Testing app, a
session whose folder has one gets two workspace tabs, Test Cases and Test Results (tab id `batches`). Glossary: a **test batch** (`TestBatch`) is the unit of execution, a **run**
(`TestRun`) is one case's verdict in it, with a `TestRunResult` per Playwright project.

## How

- Tests are never parsed by us: `playwright test --list --reporter=json` (JSON
  to a temp file, never stdout; `CI=1`) gives the `TestCatalog`, one `TestCase` per `test()` with projects collapsed
  and a stable id (sha256 of file + describe/title path, never the line).
- Running = `BatchProcess`: one `playwright test` in the session's folder with the session's variables,
  `--reporter=list,<renshi-reporter.cjs>` (our CommonJS reporter, written to `userData/playwright`, appends NDJSON events
  to `$RENSHI_TEST_EVENTS`; main polls the file), `--output=<batch dir>/output`, `--trace=retain-on-failure`.
- A selection runs as anchored `^<abs file>$:<line>` filters; results of unselected tests sharing a line are dropped.

## Seams

- `shared/`: the types, `isTestBatch` / `isTestCaseSelection`, the kinds, and the IPC contract `testsContract`
  (`window.api.tests`, in `CONTRACTS`, all `invoke`): `detect(projectPath)`, `list(sessionId, refresh?)`,
  `run(sessionId, caseIds)` (all when empty), `stop`, `log(sessionId, batchId)` (the last 512 KB),
  `openTrace` / `reveal(sessionId, batchId, file)` (`file` relative to the batch folder), `attach(chatId, caseIds,
  batchId?)`. No event: batches reach the renderer in the session's `artifacts` event (at most every 300 ms while one
  runs).
- `main/SessionTests`: one per `Session` (`session.tests`), a session slice. The session provides `TestsHost`:
  `attachables` (the ledger seen through `test-batch` and `test-cases`, with `folder` for a new batch or selection), `cwd`, `config` (`pickConfig` of the session's
  configs and the settings choice), `environment` (its name, shown on the batch),
  `reporterDir` and `runner`. Its constructor marks batches still running at quit
  stopped ("The app quit while this batch was running.", unfinished runs did-not-run); its `deleted` hook stops a
  running batch that is deleted, `dispose` the running one. One batch at a time; one listing at a time, kept per config.
- `main/playwright.ts`: `nodePlaywright(session.jobs)` runs Playwright (list, start, show-trace) as the session's jobs
  (`src/main/jobs/CLAUDE.md`: variables, process group, stop, the end of the session), all `'allowed'`: the tools ask
  first. A `webServer` Playwright put in its own group survives only a runner that ignored SIGINT for 5 s, unverified on
  Linux. The trace viewer is `detached`. The batch reads the events file from where it left off, `log` only its tail.
- `BatchProcess` (`batch.ts`) and the slice take a `PlaywrightRunner`, so the tests run against a fake process writing
  reporter events. `pnpm check:playwright` runs the real one (`main/testing/check-playwright.ts`, `scripts/CLAUDE.md`): run it
  after changing how batches run.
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

## Since Testing

Testing (`vqa/testing`, preinstalled) has the tests (plan `docs/architecture/app-powers-plan.md`, step 10). This
feature stands in for it, until step 11 removes it, only where Testing is installed, in the session's project and
cannot start (`testingDown`, `src/features/apps/shared/testing.ts`, reached from here through core's `src/renderer/src/lib/testing-app.ts`: its `tests` server's last listing failed): the two tabs (with
an Alert saying why), the `qa` test tools (mcp.ts) and "# Automated tests" (briefing.ts) come back there, and Testing's
server leaves those chats (`chatConnectors`); `appsNow` restarts an open chat when that changes. Never both, nothing
where Testing is not installed.
- The config is Testing's setting `config` per project (`testingConfig`); `ProjectSettings.testConfig` was its starting
  value (`startingSettings`), kept `internal`, its row and `set_test_config` gone.
- Old batches stay this feature's, read-only: Testing reads them through `session.oldTestBatches` (`SessionTests.kept`;
  their folder is one of Testing's files, `appFileRoots`). A pill opens Testing's page, or its "not installed" tab
  (`openTakenOverPage`); while standing in, the old tab.

## Its Attachable kinds

`test-batch` (kept, never single-use; folder `test-batches`; its failed tests are its problems; the pill's thumbnail is
the first failure's screenshot; @ menu group "Tests") and `test-cases` (`TestCaseSelection` with `cases.json`, folder
`test-cases`: single-use and chat-bound, swept when taken off unsent). Entries `testBatchSharedKind` /
`testCasesSharedKind`, `testBatchKind` / `testCasesKind`, `testBatchRendererKind` / `testCasesRendererKind`, listed by
core's three kind registries.

## Still outside this folder

The tab ids, labels and default slots (shared/core/workspace-tabs.ts); `Project.tests` (shared/core/projects.ts),
`SessionMeta.tests` and `Session.syncTests` (main/sessions), `detectProjectTests` / `detectAllProjectTests`
(main/projects/projects.ts); Codex's shell environment policy (features/agents).
