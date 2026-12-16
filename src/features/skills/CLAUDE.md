# Skills

Renshi's skill library: skills the user writes (Settings → Skills) and the built-in ones, given to every chat with a
profile as the agent's own skills, with per-project values for their `{{placeholders}}`.

## Behaviour

- A skill: `Settings.skills` (`AppSkill`: name, description, body, `projects` (empty = all), `parameters`). `{{param}}`
  placeholders are filled per project from `ProjectSettings.skillValues[skillId]`, else the parameter's default, else
  kept and flagged in the SKILL.md ("Not set for this project: …"). Dotted names (`{{env.X}}`) are not parameters.
- Built-in skills: `BUILTIN_SKILLS` (`shared/builtin-skills.ts`, each with the description that says what it does):
  `draft-test-cases`, `set-up-project` (the onboarding's setup session runs it), `write-skill`, `create-routine` (+ on
  the Routines screen writes it in New session's box; its tools are features/routines') and `build-app`. Never
  stored in settings: `allSkills` / `projectSkills(settings, project)` add them unless a user skill has the same name
  (it replaces the built-in). Settings → Skills shows them read-only with "Duplicate to customize".
- A built-in body must not contain a literal double-brace name: it would become a parameter (a test checks). Its
  `files` go out as they are, so build-app's references write the app SDK's `{{KEY}}` placeholders literally.
- `build-app` is Markdown in `shared/build-app/` (SKILL.md + `references/`), imported `?raw`
  (`src/shared/raw-imports.d.ts`) and written next to SKILL.md through `AppSkill.files` (built-in skills only), plus the
  rules of the repository's shadcn skill (`.agents/skills/shadcn/rules`) as `references/shadcn/rules/` through
  `import.meta.glob`. It belongs with the apps and may move there with them.
- Its references each answer one question: `ux.md` what a page does, `design.md` how it looks, `layouts.md` and the
  `page-*.md` templates where to start, `review.md` how to check. Renshi's own screens follow the same files through the
  `renshi-ui` skill (`.agents/skills/renshi-ui`): change a rule there, once. The templates' code ran in the built app; try
  them again (`check_app`) when you change them. How they were tested: `docs/architecture/app-ui-skills-plan.md`.
- Any skill can be switched off (`Settings.disabledSkills`, ids). "No profile" gets none of them.

## How each agent gets them

- The project's switched-on skills are written into the Claude plugin `renshi` of the folder (`skills/<name>/SKILL.md`
  with the values filled, a built-in's files beside it, and `.claude-plugin/plugin.json`), kept in Renshi's data folder
  (core's `skillsPluginDir`), outside every folder an agent or a browser tool writes, so nothing plants hooks there.
- Claude loads it via `plugins` (`/renshi:<name>`), also an `additionalDirectories` entry so references read unasked
  (writes there ask); Copilot via `skills.directories` (`/<name>`, reads there unasked); DeepSeek via
  `customSkillDirs`; Codex has no extra skill roots, so its briefing lists them with their SKILL.md paths (`$<name>`,
  the "Project skills" section).
  `skillInvocation` (features/agents) gives each syntax.
- Core's `listCommands` (`main/chats/commands.ts`) adds them to the composer's "/" menu.

## The agent's tools

On the `settings` server: `list_skills`, `read_skill` (body with placeholders unfilled), `create_skill`, `edit_skill`
(targeted `edits` or a body; on a built-in it saves the user's copy under the same name, which replaces it),
`set_skill_enabled`, `set_skill_values` (this project). No delete: the user deletes in Settings. The `skillFields`
schema is keyed by `AppSkill` fields, so a new field fails the build until the agent can set it.

## Seams

- `shared/`: the types, `SkillSettings` (the part of Settings the skills read: `skills`, `disabledSkills`, `projects`),
  `SkillAction` (the `skill.save|delete|enable|values` members of core's `SettingsAction`), the helpers (`skills.ts`)
  and `BUILTIN_SKILLS`. No contract: screens send the actions with `applySettings` (core `settings.apply`).
- `main/settings.ts`: the actions' rules (deleting a skill takes its project values and "off" mark with it),
  dispatched by core's `applySettingsAction` (`src/main/settings/actions.ts`).
- `main/tools.ts`: `registerSkillTools(server, host)` and `SKILL_TOOLS`, which core's `access.ts` spreads into
  `SETTINGS_TOOLS` in place, so the `settings` server's tool list keeps its order. `SkillToolsHost`: the session's
  `project`, `settings()`, `write(change)` = core's `settingsWriter` (checked, asked, applied).
- `main/plugin.ts`: `skillsPlugin(settings, project)` = the plugin's files; core's `context.ts` writes them into the
  plugin's folder when they changed (removing `skills/` first). `main/briefing.ts`: `contextSkills` (the Context
  tab's and the briefing's list) and `skillsBriefing` (the Codex-only section), placed by core's `sessions/briefing.ts`.
- `renderer/`: Settings → Skills (explicit Save, unlike other settings) through the settings registry, `ProjectSkills`
  (the project page's parameter values; core `ProjectSettingsPage` renders it, its search row `project-skills` is the
  project page's), and the "Draft test cases" helpers for the palette and the Artifacts tab.
- Tests (Node): placeholders and rendering, the override and switch-off rules, `skillInvocation` per agent, the
  actions' rules, the plugin's files and the briefing helpers.

## Still outside this folder

`listCommands` (`src/main/chats/commands.ts`: the agents' own commands and skills on disk; it adds these), the "Renshi's
settings" briefing section that names the skill tools, the briefing's skills facts (an agent is told of a skill added,
changed or removed with the next message, `src/main/sessions/briefing-changes.ts`), `skillTelemetry` (`src/shared/telemetry.ts`, `skill_used`), the workspace Context tab (core
`ContextPanel`), and the onboarding's setup session calling `set-up-project` (features/onboarding).
