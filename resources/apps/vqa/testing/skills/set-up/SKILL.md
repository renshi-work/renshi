---
name: set-up
description: Use when the user asks to set up automated tests, add Playwright to this project, or get its Playwright tests running in Renshi (Testing's "Set up tests"), even if they only say "tests" or "end-to-end". Reads the project first, respects tests it already has, works in an empty folder too (starts the Git repository and package.json), writes a config, page objects, fixtures and three tests of one important flow following practices.md, declares the address and accounts as variables of each environment, sets the setup script that makes every new session ready, and runs the tests until they pass.
---

Set up this project's Playwright tests so that they run in Renshi's Testing, on every environment of the project, in
every new session, and read well for the person who follows them there. Go through every step below to the end: a
missing piece (no Git repository, no package.json, no address yet) is a step to do or one short question to ask, never a
reason to stop. Say in a line what you are doing at each step. `practices.md`, beside this file, says how they are
written: read it first, whole. The tools of the `{{mcp.tests}}` server list and run the tests as the person sees them.

## 1. Read the project, change nothing yet

- `get_project_settings`: the environments, the variables declared (and whether each has a value), the setup script.
- The code: package.json (scripts, `@playwright/test`), the lockfile, README and docs, CI files, `.env.example`,
  `playwright.config.*`, existing test folders (`tests/`, `e2e/`, `*.spec.ts`), how the app starts (`dev`, `start`).
- **Tests already there**: their way wins. Keep their folders, names, helpers, config and the variable they read for the
  address. Add only what is missing (a page object, a step name, a fixture) and only where you write new tests; never move
  or rewrite a test unasked. If the config falls back to a fixed address, say so and propose the change: do not make it
  silently.
- Find where the app runs: this computer (the dev server and its port), and the deployed sites named in docs, CI files and
  `.env.example` (staging, preview, production). Ask the user to confirm the list in one short question.
- **An empty folder** (no code, no package.json): it will hold only the tests, of a site that runs elsewhere. Ask for that
  site's address in one question, then carry on: you create the repository and the package.json (steps 3 and 4).
- Whether the folder is a **Git repository** (`git rev-parse --show-toplevel`; get_project_settings says "(git
  repository)").

## 2. The environments and variables

An environment is a name and its values; Testing runs a batch on one, with its variables. The site's address is one of
those variables, so the tests never hard-code it.

- Propose the environments missing with `set_environment` (Local, Staging…), one call each, and wait for the user's answer.
- Declare the variables the tests read with `declare_variable`, on each environment that needs them: the address (the name
  the project already reads, else `BASE_URL`), the test accounts (`TEST_USER_EMAIL`; `TEST_USER_PASSWORD` secret). Never
  ask for a value in the chat and never write one in a file: give the user the link the tool returns, they fill it in.
- Write `.env.example` with the names, without values.

## 3. The Git repository

The tests are code to keep: they belong in a Git repository, and Renshi's new sessions work in a fresh copy of it.
- Not a repository yet: start one in the project folder (`git init -b main`), after saying so in one line.
- `.gitignore` (create it or add to it): `node_modules/`, `.env`, `playwright/.auth/`, `test-results/`,
  `playwright-report/`, `.context/`, `.renshi/`. Never commit a value: only `.env.example` has the names.

## 4. Install Playwright

- No package.json: write one (`"private": true`, scripts `"test": "playwright test"` and
  `"test:smoke": "playwright test --grep @smoke"`).
- Add `@playwright/test` with the project's package manager (`pnpm add -D @playwright/test`, `npm i -D …`; npm when there
  is no lockfile), after asking once. Then the browser: `npx playwright install chromium` (once per computer).
- **The setup script**: every new session works in a fresh copy of the repository, without `node_modules`, so Testing
  cannot run the tests there until the packages are installed. When `get_project_settings` shows no setup script, set one
  with `set_setup_script` that installs them with the lockfile, without changing it (`npm ci`, `pnpm install
  --frozen-lockfile`, `yarn install --immutable`), and copies `.env` from the main checkout when it exists
  (`if [ -f "$RENSHI_ROOT_PATH/.env" ]; then cp "$RENSHI_ROOT_PATH/.env" .; fi`). Run it with `run_setup_script` and fix
  it until it passes. A script already there: run it, and add the install only if it is missing.

## 5. Write the files

As `practices.md` shows: `playwright.config.ts`, `tests/fixtures.ts`, a page object per page the flow goes through,
`tests/auth.setup.ts` when the app has a sign-in.

- `video: 'on'` in the config's `use`, so every test is filmed and its result in Testing plays it step by step, passed or
  failed. A config already there with another `video` setting: propose the change in one line, and make it when the user
  agrees.
- `webServer` only for a local address, with the project's own command and the port of the address.
- Pick **one important flow** with the user (the one that loses money or users when it breaks: sign-up, checkout,
  search) and write **three tests** of it, each alone, each step named in the app's words.
- Tag the one that matters most `@smoke`.

## 6. Run them until they pass

- `list_test_cases` with `refresh: true`: the three tests are there, and nothing reports a file it cannot read.
- `run_tests` with their ids: it runs on the session's environment. Read each failure with `read_test_result` (its steps,
  error, code, picture) and fix the test or the page object, never by adding a pause or a fallback address. Run again.
- A failure that is a bug of the app, not of the test: say so, with what the test saw; do not change the test to pass.
- When the project has a deployed environment with values, offer one run there (`run_tests` with its `environment`); the
  user is asked before it runs.
- If the project has several Playwright configs, the user chooses Testing's with the gear of its view
  (`set_app_setting` changes it when they ask).

## 7. Commit

Once they pass, propose the first commit of the test files (or a commit of what you added, in a repository that had
commits) with a short message, and make it when the user says yes. A repository without a commit cannot give new
sessions their own copy: say so if they decline.

## 8. Finish

A short summary: the repository (started or already there, committed or not), the files written, the setup script, the
variables declared (and which still need a value, with their links), the three tests and how they went. Then one line on what comes next: "Ask me to add a test for any other flow"
(`{{mcp.tests}}` and `practices.md` keep them the same).
