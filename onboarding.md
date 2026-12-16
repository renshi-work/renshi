# Onboarding and project setup

Status: implemented (2026-11-20).

## Goal

A user who has just installed Renshi, or who adds a project later, gets to a working first session
without reading docs or digging through Settings. The app checks the computer; the agent sets the
project up in a chat, writing the settings itself (after approval) and sending the user to the
exact field for anything only they can type (secret values, tokens).

## Today (as-is)

- `SetupChecksDialog` ("Finish setting up Renshi"): an undismissable dialog over the home screen while
  git or a connected agent is missing. Copy-the-command rows, "Open settings" drops the user into
  the full Settings screen. Rechecks on focus and on return from Settings.
- Install button for an agent only on macOS (Settings → Agents); sign-in opens Terminal.
- `gh` is never mentioned until something fails (clone, PR bar, GitHub tracker).
- Adding a project opens the New session dialog. Nothing asks for the environment URL, variables,
  setup script, tracker.
- The `set-up-repository` skill gives a text checklist ("go to Project settings → Environments…");
  the agent cannot write settings or link to them. Links in answers always open in the embedded
  browser.
- Codex installs with `npm install -g`; Node is never checked.

## Flows

### A. First launch

Shown when there is no project yet and onboarding was never finished (`Settings.onboarded`).
Users who already have a project never see it. Full window, no sidebar.

0. **Your name** (first screen, 2026-11-24): the agent (the mark as its avatar) introduces itself and asks "What should
   I call you?"; the answer goes in a chat-style field with a send button and becomes `Settings.userName` (the agent's
   briefing, and the user's name in Sentry and PostHog next to a random install id). A quiet line at the
   bottom says what the build sends ("Renshi sends crash reports and usage data to the Renshi team. Privacy policy"; none when
   the build sends nothing), the link opening the privacy policy. Installs onboarded before this get the step alone at their next launch. Editable in
   Settings → General.
1. **Your computer** (after the name the agent says "Nice to meet you, ‹name›. First, let's check your computer has
   what I need to work." above the checklist; reached any other way: the mark, "Welcome to Renshi"). One row each:
   - **Git** (required): status; Install (runs the OS command in a terminal, every OS) or the
     command to copy; path override link to Settings → Git when an override points nowhere.
   - **Agent** (required, at least one of Claude Code / Codex / Copilot / DeepSeek): per agent, Not installed → Install;
     Installed, not connected → Sign in (terminal) as the row's only button, with a quiet "or use
     an API key" link under it that opens the key field in place (the same form as Settings → Agents; only for agents
     with an API-key connection: not Copilot or DeepSeek); Connected → account shown. Codex, Copilot and DeepSeek: when
     Node/npm is missing the row says so and links to the Node installer. DeepSeek: its Sign in opens DeepSeek's own
     interface in the browser (`dsh web`; the account under Settings → Account, or a key under Settings → Models), and
     a Node.js it does not run on reads "Needs Node.js 24.22.3 or a later 24, or 26.13.1 or newer" with Get Node.js.
     Any agent too old for Renshi reads "Version 2.1.311 is installed. Renshi needs 2.1.326 or newer." with Update.
   - **GitHub CLI** (optional, labelled so): for cloning your repositories and pull requests.
     Install / Sign in (`gh auth login` in a terminal). No Skip: Continue never waits for it.
   - Once one agent is connected, the other agent's Install / Sign in become quiet links, so it
     does not read as a to-do.
   - Rechecks when the window regains focus, plus "Check again". Continue is enabled once the
     required rows pass. When everything already passes the screen still shows (all green) with
     Continue.
   - No usage-data question for now (stays a Settings → General toggle).
2. **Add your project**: Open folder… / Clone from GitHub… (existing `CloneRepoDialog`).
3. **Confirm**: "Set up ‹project› with the agent". Model picker (loadout default). Start setup /
   Skip. Skip lands on the home screen ("Start testing"). Kept on first launch too: Start setup is
   when the agent starts spending tokens. Warns when the picked model is not available on the
   agent's connection (e.g. an API key whose plan lacks the default model).
4. **Setup session**: a normal session named "Set up ‹project›", in the default environment,
   whose first message runs the `set-up-project` skill. It stays in the sidebar and can go on
   into testing.

`SetupChecksDialog` stays for later problems (agent signed out, git override removed), restyled to
reuse the "Your computer" rows.

### B. Adding a project later

Sidebar "Add project", palette, File menu: step 2 → 3 → 4. If git or an agent is missing at that
point, the "Your computer" step comes first. Replaces today's "add project → New session dialog".

### C. Changing the setup later

No dedicated entry point ("Set up with the agent" was dropped). The user asks in any session
("set up the staging environment", "add the API key variable"): the `set-up-project` skill
triggers from its description and the `settings` tools are available in every chat with a profile (not "No profile").

## The setup session

### Skill: `set-up-project`

Replaces `set-up-repository` (one skill, not two). Only its description is in every chat's
context; the body loads when used. Covers:

1. Read what the project needs (as today; skipped when the folder is empty).
2. Check this computer (as today: version checks, the user installs system software, never sudo).
3. Configure Renshi through the `settings` tools, one step at a time, asking when unsure (several
   environments? which branch? local server or deployed?): environments (name, URL, branch,
   default), HTTP sign-in, variables (names + descriptions, never values), setup script, run
   command, Playwright config, app repository, project instructions (test accounts by variable name).
4. For each value only the user can enter: a link to that field.
5. Verify (as today) and finish with a summary of what is set and what is missing, then offer a
   first task (explore the app, draft test cases for a ticket).

Run in a chat without approval rights it still works: the links are plain markdown.

### Agent tools (MCP server `settings`, every chat with a profile)

Available in every chat with a profile (a user may ask any chat to change a setting; "No profile" runs the CLI without them). All act on the session's
project; none returns a secret value.

| Tool | Does |
| --- | --- |
| `get_project_settings` | Environments (id, name, URL, branch, default), variables per scope (name, description, secret, value set/missing; non-secret values), HTTP sign-ins, setup script, run command, test config, app repository, project instructions. Each item with its settings link. |
| `set_environment` | Create or update one: name, URL, branch, make default. No delete. |
| `declare_variable` | Name, description, secret (a new name is; left out, a saved one keeps its own; never made visible once it has a value), scope global / project / environment. **No value.** Existing value kept. |
| `set_http_sign_in` | Address + username/password **variable names** for an environment. |
| `set_setup_script`, `set_run_command`, `set_project_instructions`, `set_app_repository`, `set_test_config` | One field each. |
| `run_setup_script` | Runs the saved setup script in the session's worktree exactly as a new session does (same shell, variables, `$RENSHI_ROOT_PATH`); returns exit status and output. The setup session's own worktree is fresh, so the agent writes the script, runs it, and fixes it until it passes. |

Every write asks the user through the normal permission flow (`PermissionPrompt` /
`PermissionBar`, Allow / Allow for this chat / Deny), with a plain summary of the change: "Set
Staging's URL to https://staging.acme.com", "Add secret variable API_KEY to Staging". Bypass
chats skip the prompt.

### Links to settings

- Scheme `renshi://settings/<page>?row=<row id>&env=<environment id>&var=<NAME>` (internal, not an OS
  protocol). The tools return the exact links; the skill tells the agent to use them, never to
  build paths itself.
- In answers they render as a chip (settings icon + label), not a page link. Clicking opens the
  Settings screen on that row, highlighted; `var=` focuses the variable's value field. Back returns
  to the session.
- A missing value renders as "API_KEY · value missing · Enter value"; the chip reads the setting
  live and turns to "API_KEY · set" once filled.
- Chips resolve their label live from the target's id (an environment renamed after the message
  shows its new name).
- The agent is told: the user's next message carries a line "Set since your last message:
  API_KEY" (names only, never values), so "done" is enough.
- Finer targets needed: one environment card, one variable row, one HTTP sign-in.
- The Settings back button reads "Back to session" when Settings was opened from a chip, plain
  "Back" otherwise.

### Settings changed mid-session

- The agents of that project's open chats are told what changed with the user's next message; the
  briefing they started with is never rewritten (`docs/adr/0010-agents-are-told-what-changed.md`).
  New variable values reach the agent's env and Playwright secrets through a new process, which
  resumes the conversation.
- An environment URL set while the setup chat's browser is blank navigates it there.
- A changed branch does not move existing worktrees; new sessions use it.
- The session header shows the environment's current name (read from project settings by id);
  the name snapshot in `SessionMeta.environment` is only the fallback for a deleted environment.

## Variables (in scope, PO 2026-11-20: "a proper screen, really important")

### Today

- Three scopes, edited in three places: global (Settings → Environment), project "Shared
  variables" (project page), and each environment's card (`EnvVarEditor` everywhere). A session
  gets environment > project > global, plus read-only app variables `RENSHI_ROOT_PATH`, `RENSHI_WORKSPACE_PATH`,
  `RENSHI_ENVIRONMENT` and `RENSHI_APP_URL` (`sessionVariableList` in `src/main/settings/session.ts`).
- `EnvVar`: key, value, description, secret (default true; secret values never reach the agent,
  Playwright fills them by name). HTTP sign-ins reference variables by name (`VariableSelect`).
- Nowhere shows what a given environment actually ends up with, which value is inherited or
  overridden, or what is missing.
- **Secret values are stored in plain text in `settings.json`**; only agent and app keys
  use the keychain (`secretStore`). Proposal: secret values move to the keychain (migrated on
  load), settings.json keeps key, description and secret flag.

### Model (decided 2026-11-20, `src/shared/variables.ts`)

1. **Missing** = the name is declared on the environment's chain (global, shared, the environment;
   by the agent or the user) or used by its HTTP sign-in, and no value reaches it. An empty value
   is a declaration: it never hides a wider value.
2. Description and secret flag belong to the name: editing them applies to every scope holding
   it; a name secret at any scope is secret everywhere.
3. Editing a cell shows the whole inherited chain (All projects → Shared → the environment).
4. The chat dialog's scopes are locked to where the agent declared the variable.
5. Copy follows reveal: Settings only, never in the chat.
6. Confirm step: Start setup stays enabled when the model is not available (warning only).
7. Secret values stay in settings.json for now (keychain move not started).

### 1. Enter a value from the chat

The "API_KEY · value missing" chip opens a dialog over the chat with every variable that answer links
to: name, field, description; secrets masked (Show / Hide), other values visible. Values are saved straight
to settings, never into the transcript or to the agent; the chips turn to "set". Once the last missing value of the
latest answer is in, "Save and continue" lets the agent carry on, told which names were entered and where; otherwise
"Save". A saved secret is never shown in the chat, only replaced.

### 2. The Variables screen

One place per project: a **Variables** page in project settings replacing "Shared variables" and
the per-environment variable lists.

- A grid: one row per variable, one column per scope: All projects (global) · Shared (project) ·
  each environment. A cell is a value set at that scope, inherited (shows from where), overriding
  another, missing (the variable is required there but has no value: warning), or empty.
- The environment columns read as "what a session in Staging gets".
- Row: name, description, secret toggle, and where it is used (HTTP sign-in, declared by the
  agent). Secrets masked, reveal on demand, copy.
- Add variable, edit a cell in place, remove an override (back to the inherited value), delete.
- Paste or import a `.env` file into a chosen scope, with a preview of what is added or changed.
- Filter "Missing only". App variables (`RENSHI_*`) shown read-only, in a "Set by Renshi" section.
- Links from the agent land on a row and column with the cell focused.
- Settings → Environment (global) either stays a one-column version of the same grid or points
  to it; the design decides.

## Edge cases

- Agent installed, not signed in; signed in with a plan that cannot run the default model.
- Install command fails or the terminal is closed: row stays red, "Check again".
- Windows / Linux: Install runs in PowerShell / the first terminal found; Linux git needs sudo:
  copy the command.
- Offline: clone and sign-in fail with the message.
- Clone in progress or failed → back to step 2.
- `set-up-project` switched off or replaced by a user skill of the same name (the user's wins).
- Several environments, or none with a URL: the agent asks.
- The user denies a write: the agent gives the link instead.
- User closes the app mid-onboarding: next launch resumes at the first unfinished step
  (no project → step 1; project but setup never started → home screen, no forcing).

## Design constraints

Keep it minimal (no helper paragraphs, fewest choices, no tooltips on top bars); reuse
`AgentAuthentication`, `CloneRepoDialog`, the New session dialog's shape for the confirm step,
`PermissionPrompt`/`PermissionBar`, `Item` rows, `Empty`. Platform-neutral copy (no "Mac",
"Finder", ⌘ in text). Dark by default, design tokens only.

## Not now

Usage-data consent in onboarding; installing tools inside the app (installs run in a terminal);
a settings side sheet over the session (links open the Settings screen).
