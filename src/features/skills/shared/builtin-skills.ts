import type { AppSkill } from './types'
import BUILD_APP from './build-app/SKILL.md?raw'
import BUILD_APP_API from './build-app/references/api.md?raw'
import BUILD_APP_COMPONENTS from './build-app/references/components.md?raw'
import BUILD_APP_DESIGN from './build-app/references/design.md?raw'
import BUILD_APP_LAYOUTS from './build-app/references/layouts.md?raw'
import BUILD_APP_DASHBOARD from './build-app/references/page-dashboard.md?raw'
import BUILD_APP_FORM from './build-app/references/page-form.md?raw'
import BUILD_APP_READER from './build-app/references/page-reader.md?raw'
import BUILD_APP_REVIEW from './build-app/references/review.md?raw'
import BUILD_APP_UX from './build-app/references/ux.md?raw'
import SHADCN_LICENSE from '../../../../.agents/skills/shadcn/LICENSE?raw'

/**
 * The rules of the shadcn/ui skill this repository uses (`.agents/skills/shadcn/rules`), shipped inside build-app as
 * `references/shadcn/rules/` so the agent building an app has shadcn's own. Not its SKILL.md nor the rest, which are about
 * its CLI and registries: an app has every component already.
 */
const SHADCN_RULES = import.meta.glob<string>('../../../../.agents/skills/shadcn/rules/*.md', { query: '?raw', import: 'default', eager: true })
const SHADCN_REFERENCES = {
  ...Object.fromEntries(Object.entries(SHADCN_RULES).map(([path, text]) => [`references/shadcn/${path.replace(/^.*\/skills\/shadcn\//, '')}`, text])),
  // shadcn's MIT license goes with its text wherever the skill is written out.
  'references/shadcn/LICENSE': SHADCN_LICENSE
}

const DRAFT_TEST_CASES = `Draft manual test cases as a markdown artifact the user reviews, edits and comments on in the app.

## Before writing
1. Read what the user attached or pointed at: tickets, acceptance criteria, designs, earlier comments.
2. Look at the feature in the browser and, when it helps, in the source, so every case uses real routes, labels and test data.
3. If the scope is unclear (which platforms, which roles, how deep), ask one short question before drafting.

## The document
Write ONE markdown file, \`<feature>-test-cases.md\` (lowercase, hyphens), in your artifacts folder (named under "Artifacts you write" in your instructions), then call \`set_artifact_title\` on the "qa" server with a short title such as "Checkout test cases".

Follow this template: one section per case, so the user can review and comment on each, and test management tools can import them:

\`\`\`markdown
# Checkout — test cases

> Scope: guest checkout on web. Source: PROJ-142.

## TC-001 Guest can pay with a valid card

**Priority:** High · **Tags:** checkout, payment, smoke

Happy path: a guest with one item completes payment and lands on the confirmation page.

**Preconditions**
- Cart holds one in-stock item
- No account is signed in

**Steps**
- **Given** the guest is on \`/checkout\` with a filled shipping address
- **When** they enter card 4242 4242 4242 4242 and press Pay now
- **Then** the confirmation page shows an order number
- **And** a confirmation email is queued for the entered address
\`\`\`

Rules:
- One case per behaviour. Cover the happy path, validation and error paths, permissions and edge cases (empty, long, special characters, double submit, back/reload), not only the ticket's example.
- Headings are \`## TC-<nnn> <title>\`, numbered from 001 in this document. Keep ids stable when you revise: never renumber, give new cases the next free number, and mark dropped ones \`(removed)\` in the title instead of deleting them.
- The title states the expected behaviour, not the action ("Declined card shows a recoverable error").
- Metadata line: \`**Priority:** High | Medium | Low · **Tags:** <feature>, <area>, …\`; add \`smoke\` or \`regression\` when it applies.
- Steps are a list of Given / When / Then / And / But lines with concrete data (values, labels, URLs), one action or check per line.
- Preconditions say who is signed in: the project's browser identity for that role ("Signed in as Admin", as list_browsers names it) or "No account is signed in".
- Leave out what you do not know rather than inventing it; list open questions in a final \`## Open questions\` section.

## After writing
Stop and tell the user the document is ready for review in the Artifacts tab, with a one-line summary (number of cases, what is not covered). Do not write automated tests or run the cases unless asked.

When the user's comments arrive, edit the same file (re-read it first: the user may have edited it), then answer each comment with \`reply_to_comment\` (what you changed, or a question); the user resolves them.`

const SET_UP_PROJECT = `Set this project up so the user can test it in Renshi: on their computer, and in the app's settings, which you write yourself with the tools of the "settings" server. The user may not be a developer: plain words, one step at a time, explain each tool in a few words the first time ("Node.js, which runs JavaScript tools").

## Rules
The rules of your instructions' "Renshi's settings" section apply (one change per call, approved by the user; no secrets; links from the tools). In particular:
- You never see or set a variable's value. Declare the variable (name, a short description, secret or not) with \`declare_variable\`, then give its settings link as a markdown link, \`[API_KEY](renshi://settings/…)\`: the user enters the value there or from the link's chip in the chat, which shows the value's status.
- When values were entered, the user's next message starts with "Set since your last message: NAME, …" (names only). "done" is then enough: check and carry on.
- Ask when unsure rather than guessing: several environments? which branch? a local dev server or a deployed site? which test accounts?

## 1. Read what the project needs
Start with \`get_project_settings\` (what is already set). Then read, without changing anything (skip this when the folder is empty):
- README, CONTRIBUTING, docs/ and any "getting started" notes.
- Runtime and package manager: package.json (\`engines\`, \`packageManager\`, \`scripts\`), the lockfile, .nvmrc, .node-version, .tool-versions; other ecosystems if present (pyproject.toml, Gemfile, go.mod, docker-compose.yml…).
- Configuration: .env.example or similar (which variables the app and the tests need), playwright.config.*, the dev server command, seed or test-account scripts, deployed URLs (staging, preview) mentioned in the docs or CI files.
- What a fresh copy of the repository lacks: get_project_settings lists the git-ignored files of the main checkout (.env, .env.local, local config). Your own folder is such a fresh copy, so they are not in it.

## 2. Check this computer (repositories only)
Run version checks in the shell named under "This computer" in your instructions (\`node -v\`, \`pnpm -v\`…) and compare with what the project needs. Do not install system software yourself, and never run commands that need an administrator password: give the exact install command for this operating system; the user runs it (in the session's terminal or their own) and tells you. Browsers for Playwright are installed once per computer (\`npx playwright install\`): you may run it after asking once. Do not install the project's packages by hand: the setup script does it (step 3), unless \`run_setup_script\` says sessions work in the project folder itself (then install them after asking once).

## 3. Configure Renshi, one step at a time
1. **Environments** (\`set_environment\`): where the app under test runs, its URL, and for repositories the branch sessions start from. One per place the user tests (Local, Staging…); ask which one is the default.
2. **HTTP sign-in** (\`set_http_sign_in\`): only when the site shows the browser's own sign-in pop-up (Basic Auth). Credentials are variable names.
3. **Variables** (\`declare_variable\`): what the app, the setup script and the tests need, at the narrowest right scope: one environment, the whole project, or every project. Test accounts are variables too (e.g. \`TEST_USER_EMAIL\` not secret, \`TEST_USER_PASSWORD\` secret).
4. **Setup script** (\`set_setup_script\`, git repositories): every session works in a fresh copy of the repository (this one too): no installed packages, none of the git-ignored files. The script makes it ready, in this computer's shell (PowerShell on Windows). Work it out from what you read in step 1:
   - Install the packages with the lockfile's package manager, without changing the lockfile: \`pnpm install --frozen-lockfile\`, \`npm ci\`, \`yarn install --immutable\`, \`bun install --frozen-lockfile\`, \`pip install -r requirements.txt\`…
   - Copy the git-ignored files the app or the tests need from the main checkout, only when they exist: \`if [ -f "$RENSHI_ROOT_PATH/.env" ]; then cp "$RENSHI_ROOT_PATH/.env" .; fi\`. A value the user has to provide becomes a variable instead (\`declare_variable\`), never a line in the script.
   - Steps the app needs before it starts: code generation (\`prisma generate\`), building the repository's other packages, \`git submodule update --init\`.
   - Not in it: starting the dev server (that is the run command), migrations or seeds on a shared database (ask first), anything installed once per computer.
   - It runs at the start of every session: keep it fast, never waiting for input, and safe to run twice.
   Then run it with \`run_setup_script\`, which runs it in this session's folder exactly as a new session would. If it fails, fix it (\`set_setup_script\`) and run it again until it passes. When the project already has a script, run it first and only change it if it fails or misses something.
5. **Run command** (\`set_run_command\`): the command that starts the app locally, when they test a local server.
6. **Playwright config** (\`set_test_config\`): only when the project has several.
7. **App repository** (\`set_app_repository\`): when this project only holds tests and the app's code is elsewhere on the computer.
8. **Project instructions** (\`set_project_instructions\`): test accounts (by variable name), important flows, things to avoid. Keep what is already there.
9. **Browser identities** (\`set_browser_identity\`): one per role the testers sign in as (an admin, a customer…), from what you found: a name ("Admin") and what it is ("Ops admin with every permission"; the same text in every project that has it). An identity of that name already on this computer is reused. The user signs in once in a browser opened on it (the + of the workspace): say so, and give the link.
10. **Bookmarks** (\`set_bookmark\`): a few pages people of this project go to that the environments do not cover (the test mailbox, the admin back office, the sprint board, feature flags), each with a description saying what it is for. A bookmark belongs to the browser identity that opens that page (the admin back office to Admin), or to the Private browsers, and shows in every project: skip pages an identity already has. Propose them as one short list; add only the ones the user accepts.

## 4. Check it works
When values are in, check again: the environment's URL opens in the browser, the variables you declared are set (\`get_project_settings\`), and for repositories the setup script passed (\`run_setup_script\`), the dev server starts, and \`npx playwright test --list\` when there are tests.

## 5. Finish
A short summary: what is set, what is still missing (each with its link), and one line: ready, or the next step. Then offer a first task: explore the app, or draft test cases for a ticket.`

const WRITE_SKILL = `Write or improve a Renshi skill: instructions the agents of this app load when a situation calls for them. Skills live in Renshi (Settings → Skills), not in files: you save them with the "settings" server (\`create_skill\`, \`edit_skill\`), the user approves each save, and they reach every chat of the projects they apply to from its next message.

## 1. Understand what the skill is for
- "Turn this into a skill" usually means work done in this chat: take the steps from the conversation (pages, actions, checks, the corrections the user made) rather than asking for them again. A browser recording the user attached is a ready list of steps.
- Find out, from the conversation first, then with at most one or two short questions: what the skill makes the agent do, when it should be used (the user's words and situations), what the result looks like, and whether it is for this project or every project.
- Check what exists with \`list_skills\`. Improve an existing skill (\`read_skill\`, then \`edit_skill\`) rather than adding a near-duplicate. To change a built-in one, \`edit_skill\` it: your copy replaces it.

## 2. Write it
- **name**: lowercase words joined by hyphens, saying what it does: \`log-in-as-admin\`, \`smoke-test-checkout\`.
- **description**: the only thing an agent sees before deciding to load the skill, so all the "when to use it" goes here: what it does and the situations and phrases that should trigger it. Agents tend to use skills too rarely, so be a little insistent: "Use whenever the user asks to log in as an admin, test an admin-only page, or check permissions, even if they do not say admin."
- **instructions** (the body), in markdown:
  - Imperative steps in the order to do them, each with the concrete data the agent needs (routes, labels, field names, expected results).
  - Say why a step matters when it is not obvious: an agent that understands the reason handles the unexpected better than one given a bare MUST.
  - One short example when the output has a format (a report, a ticket, a table).
  - Short: the essentials in a screen or two. Leave out what any agent already knows.
- **Values that differ per project** (a URL path, a team name, an account's variable) become placeholders, a name between double curly braces, with a \`parameters\` entry (what to give, and a default if there is a sensible one); \`set_skill_values\` gives this project's values.
- **Credentials**: never in a skill. Refer to variables by name (\`TEST_ADMIN_PASSWORD\`); the agent types the name in browser fields and the value is filled in.
- **Scope**: this project unless the user says every project.

## 3. Save it
\`create_skill\` (or \`edit_skill\` with targeted \`edits\`, so the user approves only the changed passages). If the result says a placeholder has no value in this project, ask the user and call \`set_skill_values\`.

## 4. Try it
When the skill has steps that can be checked (a flow in the browser, a report to produce), offer to try it once on a real case in this session: it is loaded from the next message. Compare the result with what the user expected; if it went wrong or was not picked up, fix the instructions or sharpen the description with \`edit_skill\`, and try again. A skill about tone or writing style needs no trial: show the user one example instead.

## 5. Finish
One or two lines: the skill's name (with its link from the tool's result), when it will be used, and how to run it by hand (\`/renshi:<name>\` for Claude Code, \`$<name>\` for Codex, \`/<name>\` for Copilot and DeepSeek).`

const CREATE_ROUTINE = `# Create a routine

A routine is a message Renshi sends by itself, once later or again and again, each time in a new session. You create it with \`create_routine\` on the "settings" server; the user approves it on a card that shows when it runs, its message and where, so do not ask "shall I create it?" first.

## Before
1. Take the time, the project and the task from what the user wrote. Never ask for what they already said. \`list_routines\` says what time it is here and whether there is already one to change instead.
2. Something missing? Ask for it in one go, two questions at most, with your question tool (AskUserQuestion, ask_user). Called with nothing after it: ask what it should do, and when. Leave the rest at its default and do not ask about it.
3. Write the message for an agent that has not read this chat: a run starts with nothing else. Put names, versions and links in it, and what to say at the end. "Since your last run" works: each run is told what the last one found.
4. Check that it can run alone: its connections, its sign-ins, its permissions. Say what would stop it. In a chat on Ask first, ask which permissions the routine should have, since nobody is there to answer: Auto (runs what is safe, blocks what is risky, only for this routine) or Ask first (each run stops at its first command until they answer).
5. "Keep an eye on", "tell me if": \`tell: "finds"\`, so a run with nothing to report stays quiet.

## After
Say when it runs first, give its link alone on its line, and offer to run it once now (\`run_routine\`: it runs in its own session, do not wait for it).

## Later
- Change one: \`read_routine\`, then \`change_routine\` with only what changes. The user sees before and after.
- Off for a while: \`pause_routine\`, with \`until\` when they said a date. "Pause everything" is the ones that repeat; ask about one that runs once.
- "Why did it fail?": \`read_routine\` gives each run with its error. Say what happened in a sentence, give its link, and offer what fixes it.
- \`delete_routine\` only when they say delete: past sessions stay.

Routines run on this computer while Renshi is open; one missed meanwhile runs once when it is back.`

/** Skills shipped with the app: read-only, switched off in Settings → Skills, replaced by a user skill of the same name. */
export const BUILTIN_SKILLS: AppSkill[] = [
  {
    id: 'builtin:draft-test-cases',
    name: 'draft-test-cases',
    description:
      'Use when the user asks to draft, write, design or list test cases (manual test cases, test scenarios, a test plan) for a feature, ticket or page. Produces a markdown artifact with one case per behaviour in Given/When/Then form.',
    body: DRAFT_TEST_CASES,
    builtin: true
  },
  {
    id: 'builtin:set-up-project',
    name: 'set-up-project',
    description:
      "Use when the user asks to set up, configure or change this project in Renshi (environments and their URLs, variables, test accounts, HTTP sign-in, setup script, run command, Playwright config, browser identities), or to get it running on their computer, or when tests or the dev server fail because a tool, package or variable is missing. Writes the app's settings with the settings tools (the user approves each change) and links the user to the fields only they can fill.",
    body: SET_UP_PROJECT,
    builtin: true
  },
  {
    id: 'builtin:write-skill',
    name: 'write-skill',
    description:
      'Use when the user asks to create, write, save, improve or fix a skill, to turn what was just done into a skill or reusable instructions, or says "remember how to do this" or "next time, do it like this". Writes a Renshi skill (saved with the settings tools, approved by the user) with a description that triggers at the right moment, then offers to try it.',
    body: WRITE_SKILL,
    builtin: true
  },
  {
    id: 'builtin:create-routine',
    name: 'create-routine',
    description:
      'Use when the user wants something done on its own later or again and again: “every morning”, “each Monday”, “tonight at 2”, “in two hours”, “keep an eye on”.',
    body: CREATE_ROUTINE,
    builtin: true
  },
  {
    id: 'builtin:build-app',
    name: 'build-app',
    description:
      "Use when the user asks for an app, a custom view, dashboard or board of their tickets, bugs, test runs or pull requests (Jira, Linear, GitHub, Xray, Zephyr Scale, Azure DevOps) or of any service with an API (mail, support, CRM), a screen of their own inside Renshi, or to change one. Writes a small React app with Renshi's own components and React Router routes that calls the services' APIs, checks it with check_app, and the user installs it and adds its pages as views.",
    body: BUILD_APP,
    files: {
      'references/api.md': BUILD_APP_API,
      'references/components.md': BUILD_APP_COMPONENTS,
      'references/layouts.md': BUILD_APP_LAYOUTS,
      'references/page-reader.md': BUILD_APP_READER,
      'references/page-form.md': BUILD_APP_FORM,
      'references/page-dashboard.md': BUILD_APP_DASHBOARD,
      'references/ux.md': BUILD_APP_UX,
      'references/design.md': BUILD_APP_DESIGN,
      'references/review.md': BUILD_APP_REVIEW,
      ...SHADCN_REFERENCES
    },
    builtin: true
  }
]

export const isBuiltinSkill = (id: string) => BUILTIN_SKILLS.some((s) => s.id === id)
