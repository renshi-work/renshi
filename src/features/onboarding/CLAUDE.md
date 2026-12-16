# Onboarding

The first launch, the startup checks and adding a project. Spec: `onboarding.md` (repository root).

## Behaviour

- Startup checks: the only two blocking requirements are that git runs (`locateTool('git')` + `git --version`) and that
  at least one agent is usable (same rule as the sidebar's "Connect Claude Code, Codex, Copilot or DeepSeek": `providerUsable`);
  they also report the optional GitHub CLI (`gh`: installed, signed-in login) and whether npm is on the PATH (Codex,
  Copilot and DeepSeek install with it). An `outdated` agent is not usable, but
  the startup dialog stays away for one (`gatePasses`): its chats and Settings → Agents say what to do.
- First launch (`Onboarding` screen, core `App`'s `Screen` kind `onboarding`, full window without sidebar): shown at
  boot when `Settings.onboarded` is unset and there is no project (with projects it is set silently). Steps: Your name
  → Your computer → Add your project → `SetUpProjectForm`.
- Your name: the agent asks "👋 Welcome! What's your name?" in a centred field styled like the chat composer (`UserNameForm` + `AgentGreeting`); it saves
  `Settings.userName`, used by the briefing's "The user" section and telemetry (Settings → General row `your-name`).
  Installs onboarded without a name get this step alone at launch (`{ step: 'name', only: true }`).
  At the bottom of this step only, `telemetryNotice(useTelemetryScope())`'s line and a "Privacy policy" link
  (`PRIVACY_POLICY_URL`); nothing when the build sends nothing.
- Your computer: the agent greets "Nice to meet you, ‹name›" above `ComputerChecks`: Git, Agent → Claude Code / Codex /
  Copilot / DeepSeek rows with Install / Sign in in a terminal and "or use an API key" (`AgentApiKeyField`, the Settings → Agents
  API-key connection, for agents that have one), the second agent's actions quiet once one is connected, Codex /
  Copilot / DeepSeek "Needs Node.js" link (an outdated agent: Update, or Get Node.js when its Node.js is too old),
  GitHub CLI Optional.
- Add your project: a folder or core `CloneRepoDialog`. Then `SetUpProjectForm` ("Set up ‹project›
  with the agent", model, Skip / Start setup). Start setup creates the session "Set up ‹project›" whose first message
  runs the `set-up-project` skill (`setupSessionRequest`); Skip (or dismissing the dialog) opens the new project's
  new session page (`SessionStarter.enterProject`; home when no agent is ready).
- Adding a project later (sidebar, palette, menu) opens `SetUpProjectDialog` (same form); while git or an agent is
  missing the onboarding's Your computer step comes first.
- The gate: `useSetupGate` and `SetupChecksDialog` ("Finish setting up Renshi", an undismissable `AlertDialog` with the
  failing `ComputerChecks` rows (`gate`) and Check again), mounted in `App` after the splash and never on the Settings
  or onboarding screen. It re-checks (fresh PATH) on each return from Settings and on window focus while it is up;
  menu commands other than Settings are ignored while it blocks. Settings → Git (core `GitSettings`) has a "Git" row
  (`git-executable`: status, install command, path override in `Settings.executables.git`) reading the same checks.

## Seams

- `shared/`: re-exports `SystemChecks` (git, agents, install commands, gh, node), a core type (`shared/core/system.ts`,
  so the core contract and the apps' façade need no feature for it). No contract of its own: the checks are the core
  system contract's `checks(refresh)` (`window.api.system.checks`), whose handler main's `index.ts` builds with
  `createSystemChecks(computerChecks(providerStatuses))`. Its usage events (`onboarding_step_completed`,
  `onboarding_setup_choice`, `setup_blocked`) stay `UiEvent`s in core `shared/core/telemetry`, sent with `trackUi`.
- `main/createSystemChecks(deps)`: the checks over `SystemChecksDeps` (PATH, git, its version, the agents' statuses,
  `findOnPath`, the gh login, install commands). Calls that arrive while a check runs share it (a refresh never joins a
  plain check); nothing is cached, so a changed `Settings.executables.git` is read by the next call.
  `main/computerChecks(agents)` is the real computer: core `main/platform` and `platform/git`, the agents' statuses
  passed in by main (`providerStatuses` of features/agents).
- `renderer/`: `Onboarding` (+ `OnboardingStep`), `SetupChecksDialog`, `SetUpProjectDialog`, the
  checks store (`useSystemChecks`, `refreshSystemChecks`: started at module load so the answer is in when the splash
  leaves; a call during a check runs once more after it), `useSetupGate`, `agentReady` / `setupComplete` / `gatePasses`
  (`checks.ts`). `project-setup.ts`: `setupSessionRequest`, `setupProfile` (the default profile, else QA, else the
  first one; never "No profile", which has neither the skills nor the settings tools), `projectLocation` (the
  project's folder, `~` for home).

## Rules the code keeps

- `CloneRepoDialog` is core (the sidebar's "Clone from GitHub" uses it too); the onboarding imports it.
- The setup session never runs with "No profile".
