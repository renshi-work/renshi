---
name: write-tests
description: Use whenever the user asks to add, write, extend or fix a Playwright test (an end-to-end test, a test for a flow, page or bug) in a project whose tests are already set up, or to turn a scenario, a recording or a ticket into an automated test. Writes it the project's way and as practices.md says (page objects, named steps, user-facing locators, variables for addresses and accounts), then runs it until it passes.
---

Write or change this project's Playwright tests so that they read well in Renshi's Testing and pass on every environment.
`practices.md`, beside this file, says how they are written: read it first. The tools of the `{{mcp.tests}}` server list
and run the tests as the person sees them.

## 1. Read before writing

- `list_test_cases` with words of the feature: what is already tested, and where (folder, file, describe).
- Open the config, `tests/fixtures.ts` and the page objects of the pages involved. Reuse them; add an action or a locator
  to a page object rather than writing it in the test.
- The project's own way wins over `practices.md` where they differ: same folders, names, helpers and variables.
- Look at the page itself (the session's browser) for the names a person sees: roles, labels, button texts. Those are the
  locators and the words of the step names.

## 2. Write

- One behaviour per test, titled with what the user gets. Its data made by the test itself; sites of others mocked.
- Every action a step with a plain name (`test.step('…', …, { box: true })`), in the page object.
- Checks that wait (`await expect(…).toHaveText(…)`), never a pause.
- An address, an account or a password: a variable (`process.env.NAME`), declared in Renshi with `declare_variable` for
  each environment that needs it, the user filling in values from the link. Never a value in the code.
- Tag it `@smoke` only when it is among the few that matter most.

## 3. Run it until it passes

- `list_test_cases` with `refresh: true`, then `run_tests` with the new or changed tests. For your own quick tries while
  writing, `npx playwright test <file>:<line>` in the shell is fine; the run the user sees is `run_tests`.
- A failure: `read_test_result` (steps, error, code around the line, picture, the browser's console). Fix the test or the
  page object. A bug of the app is reported as one, with what the test saw: the test is not bent to pass.
- When you changed a page object other tests use, run those too.

## 4. Finish

One or two lines: the tests added or changed (file and title), how the last run went, and any variable still without a
value (with its link).
