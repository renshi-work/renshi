# Settings (main)

One write path: settings change only through `applySettingsAction(action)` (`actions.ts`; `SettingsAction` in
`shared/app-settings.ts`), which validates, keeps related settings consistent, saves and notifies (`onSettingsChange`
→ the renderer's `settings` event, the Context tabs, keep-awake…). ESLint keeps the rest of main out of these files;
everything goes through `index.ts`.

- The rules live in `preferences.ts` (simple values the agent may change too), `general.ts` (the user's alone: name,
  onboarded, executables), `project.ts`, `variables.ts` (`variable.*`, shared/variables.ts's helpers run on main's
  copy), `profiles.ts` and the features' own actions (the agents', skills', browsers'…). Reads: `store.ts`
  (`getSettings`) and `session.ts` (`agentEnv`, `sessionVariables`…).
- Loading: `load.ts` `settingsFromFile` brings an older file to today's `Settings`. Its migrations run on every
  load, so each must leave a migrated file as it is: `load.test.ts` checks that on the `fixtures/` files. A one-time
  change keeps a marker in the file (`autoPermissionDefault`, `starterProfiles`) so a later choice of the user stays.
- Screens call `applySettings(action)` (`hooks/use-settings`), which rejects with the reason: the project,
  environment, sign-in, variable and path editors show it; the simple rows (switches, menus) call `saveSettings`,
  whose refusal is a toast. `useSettings()` only reads. There is no whole-settings write: `settings:apply` refuses
  any `type` without a handler, and the window cannot send `MAIN_ONLY_APP_ACTIONS` (an app's `keyValues`, `keyHosts`).
- The agent's tools apply the same actions (`src/main/tools/CLAUDE.md`).
- Rules that need the projects there are (a skill's or tracing's first "Selected projects") get them from
  `setProjectList`, given by `src/main/index.ts`: the project list reads the settings, so these files never import it.

Types in `shared/app-settings.ts` (`Settings`), defaults in `shared/settings.ts`; main applies them (agent env,
model/effort, executable overrides, project instructions in `sessions/briefing.ts`, notifications, sound, keep-awake,
`openAtLogin` and `keepRunning` in `src/main/shell/`).

Every setting is editable by the agent, or explicitly not: the rule is in the root `CLAUDE.md`, the table in
`src/main/tools/settings-server/access.ts`. Agent connections and the loadout: `src/features/agents/CLAUDE.md`.
Profiles (`profiles.ts`): `src/main/chats/CLAUDE.md`. Project settings (environments, variables, HTTP sign-in):
`src/main/projects/CLAUDE.md`.

Not done: settings.json is read once, at launch; edits made by hand while Renshi runs are lost at the next change (a file
that will not parse is kept aside as `settings.json.corrupt-<time>`, and the launch dialog names it).
