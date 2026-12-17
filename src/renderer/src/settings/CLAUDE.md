# Settings screen

A full-window screen. `SettingsSidebar` replaces `AppSidebar` while it is open; pages live in
`settings/` (one per page, built from `SettingsPage` + `SettingRow`). Page ids and links are in
`settings/page-ids.ts`; the pages (`SettingsPageEntry`) and the search index (`SETTING_ROWS`, `projectSettingRows`)
are the registry in `settings/` (`pages.ts` composes it, core entries in `core-pages.ts`): a new setting needs a
`SettingRow id` and a matching row there.

Every setting is editable by the agent, or explicitly not (root `CLAUDE.md`). Where the pages' rules live: the write
path `src/main/settings/CLAUDE.md`; projects, environments, variables and HTTP sign-in (`ProjectSettingsPage`,
`ProjectEnvironments`, `VariablesGrid`…) `src/main/projects/CLAUDE.md`; profiles (`ProfilesSettings`)
`src/main/chats/CLAUDE.md`; skills `src/features/skills/CLAUDE.md`.

## Settings links in the chat

- Settings links `renshi://settings/…` (`vqa://settings/…` saved before the rename read the same; `src/shared/core/settings-links.ts`: variable, environment, project row, app
  page/row, skill) render in answers as `SettingsLinkChip`s. `MarkdownContent` keeps its `components` stable
  and lets the scheme through `urlTransform`; `SettingsLinkContext` from `App` gives the project, the apps' skills and
  `showSettings(page, target, fromSession)`, so Settings' back button reads "Back to session".
- A skill link opens the skill (target `skill:<id>`), a profile's its editor (`profile:<id>`); an agents page link opens the agent's tab on Settings → Agents at
  Authentication (target `agent:<provider>`), where the user views and changes its API keys. `get_settings` gives
  these links for every agent: the agent never sees a key, it sends the user to the screen.
- A variable chip reads its status live and opens `VariablesDialog` in its pane (`PaneContext`), with every variable its
  answer links to (`asked-variables.ts`); from a subagent's report, an artifact, an app or the Context tab, its own alone. Name, field, then
  description; a secret is masked (Show / Hide) and a saved one never loaded, only replaced. Values go straight to
  settings, one `variable.set` each; a failure stays on its field, with what was typed. Scope and secrecy: Project settings.
- `ChatView` holds the dialog of every chip in the chat (`AskVariablesContext`): it closes when another chat is shown. "Save and continue" shows when the answer is the
  chat's latest, the agent is idle and the last missing value comes in: the agent carries on by itself
  (`chats.continueWithVariables`: names and scopes of what was entered since it asked, never a value). Otherwise "Save".
