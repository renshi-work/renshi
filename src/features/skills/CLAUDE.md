# Skills

Renshi's skill library: skills the user writes (Settings → Skills), the built-in ones and those the apps bring, given to
every chat with a profile as the agent's own skills, with per-project values for their `{{placeholders}}`.

## Behaviour

- A skill: `Settings.skills` (`AppSkill`: name, description, body, `parameters`). `{{param}}`
  placeholders are filled per project from `ProjectSettings.skillValues[skillId]`, else the parameter's default, else
  kept and flagged in the SKILL.md ("Not set for this project: …"). Dotted names (`{{env.X}}`) are not parameters.
- Built-in skills: `BUILTIN_SKILLS` (`shared/builtin-skills.ts`, each with the description that says what it does):
  `draft-test-cases`, `set-up-project` (the onboarding's setup session runs it), `write-skill`, `create-routine` (+ on
  the Routines screen writes it in New session's box; its tools are features/routines') and `build-app`. Never
  stored in settings: `allSkills` / `projectSkills(settings, project)` add them unless a user skill has the same name
  (it replaces the built-in). Settings → Skills shows them read-only with "Duplicate to customize", which takes the files
  along.
- A built-in body must not contain a literal double-brace name: it would become a parameter (a test checks). Its
  `files` go out as they are, so build-app's references write the app SDK's `{{KEY}}` placeholders literally.
- `build-app` is Markdown in `shared/build-app/` (SKILL.md + `references/`), imported `?raw`
  (`src/shared/raw-imports.d.ts`) and written next to SKILL.md through `AppSkill.files` (built-in skills only), plus the
  rules of the repository's shadcn skill (`.agents/skills/shadcn/rules`) as `references/shadcn/rules/` through
  `import.meta.glob`. It belongs with the apps and may move there with them.
- Its references each answer one question: `ux.md` what a page does, `design.md` how it looks, `layouts.md` and the
  `page-*.md` templates where to start, `review.md` how to check. Renshi's screens follow them through the `renshi-ui`
  skill (`.agents/skills/renshi-ui`). Try the templates again (`check_app`) when you change them
  (`docs/architecture/app-ui-skills-plan.md`).
- Any skill can be switched off (`Settings.disabledSkills`, ids). "No profile" gets none of them.
- Every skill's projects: `Settings.skillProjects[id]` (`ProjectScope`, `src/shared/core/project-scope.ts`), none =
  All; `skillAppliesTo` reads it (No project only under All). Off wins; an app's skill also needs its app there.
  `skill.scope` / `skill.project` (live under All: the others stay); `skill.save`'s `projects` for a new skill or the
  agent's "this" / "all". `load.ts` moves older `AppSkill.projects` there.

## The skills an app brings

- `skills/<name>/SKILL.md` and text files beside it in the app's folder, read as text at each use, nothing of the app running
  (`src/features/apps/main/skills.ts`: the checks, whose skills a session gets). This feature never reads the apps: callers
  hand them over as `SkillSettings.appSkills` (main: core's `sessionSkills(sessionId)`; window: `useSkillSettings`).
- Name: the installation's short name (`installationSlug`), a colon, the skill's: `testing:set-up`. People always see the
  colon. Its folder has a hyphen (`skillFolder`); so has the file's `name` for the agents of `PLAIN_SKILL_NAMES` (DeepSeek:
  not tried), which read the copy in `plain/skills`, and `plainSkillNames` turns the colon of a call in the message sent to them.
  Claude Code, Codex and Copilot take the colon (`pnpm check:agents`).
- Order: the user's, the built-in, the apps'. A user's skill with the full name replaces an app's. Two whose folders are
  the same (`linear-globex` + `triage`, `linear` + `globex-triage`): the first there keeps it (`AppInstallation.skillsSince`), the
  other is left out, its app's Skills tab saying why (`skillClashReason`). The Install dialog refuses such a name.
- Ids `app:<installation id>:<skill>` (`appSkillId`), so a rename keeps the off switch. `{{mcp.<server>}}` becomes the
  installation's server name (`withServerNames`, `src/shared/core/app-server-name.ts`), in a user's copy too.
- An app being built gives its skills to its own session's chats only, whose plugin folder is then their own.

## How each agent gets them

- The project's switched-on skills are written into the Claude plugin `renshi` of the folder (`skills/<name>/SKILL.md`
  with the values filled, a built-in's files beside it, and `.claude-plugin/plugin.json`), kept in Renshi's data folder
  (core's `skillsPluginDir`), outside every folder an agent or a browser tool writes, so nothing plants hooks there.
- Claude loads it via `plugins` (`/renshi:<name>`), also an `additionalDirectories` entry so references read unasked
  (writes there ask); Copilot via `skills.directories` (`/<name>`, reads there unasked); DeepSeek via
  `customSkillDirs`; Codex has no extra skill roots, so its briefing lists them with their SKILL.md paths (`$<name>`,
  the "Project skills" section).
  `skillInvocation` (features/agents) gives each syntax.
- Core's `listCommands` (`main/chats/commands.ts`) adds them to the composer's "/" menu, an app's with its logo.

## The agent's tools

On the `settings` server: `list_skills`, `read_skill` (body with placeholders unfilled), `create_skill`, `edit_skill`
(targeted `edits` or a body; on a built-in or an app's it saves the user's copy under the same name, which replaces it),
`set_skill_enabled` (`projects: "this"`: this project only, `skill.project`), `set_skill_values` (this project). No delete: the user deletes in Settings. The `skillFields`
schema is keyed by `AppSkill` fields, so a new field fails the build until the agent can set it.

## Seams

- `shared/`: the types, `SkillSettings` (the part of Settings the skills read, and `appSkills`),
  `SkillAction` (the `skill.save|delete|enable|scope|project|values` members of core's `SettingsAction`), the helpers (`skills.ts`)
  and `BUILTIN_SKILLS`. No contract: screens send the actions with `applySettings` (core `settings.apply`).
- `main/settings.ts`: the actions' rules (deleting a skill takes its project values, projects and "off" mark with it),
  dispatched by core's `applySettingsAction` (`src/main/settings/actions.ts`).
- `main/tools.ts`: `registerSkillTools(server, host)` and `SKILL_TOOLS`, which core's `access.ts` spreads into
  `SETTINGS_TOOLS` in place, so the `settings` server's tool list keeps its order. `SkillToolsHost`: the session's
  `project`, `settings()`, `write(change)` = core's `settingsWriter` (checked, asked, applied).
- `main/plugin.ts`: `skillsPlugin(settings, project)` = the plugin's files; core's `context.ts` writes them into the
  plugin's folder when they changed (removing `skills/` first). `main/briefing.ts`: `contextSkills` (the Context
  tab's and the briefing's list) and `skillsBriefing` (the Codex-only section), placed by core's `sessions/briefing.ts`.
- `renderer/`: Settings → Skills through the settings registry (one list, `skill-list.ts`: search, source and on / off filters;
  a skill is a page, `SkillScreen`, also in the apps' Skills tabs: tabs Skill (the editor has an explicit Save) and
  Projects (`SkillProjects`, applied at once; an app's skill only where its app is, `useAppProjects`)), `ProjectSkills`
  (the project page's parameter values; core `ProjectSettingsPage` renders it, its search row `project-skills` is the
  project page's), and the "Draft test cases" helpers for the palette and the Artifacts tab.
- Tests (Node): placeholders, the override, switch-off and project rules, `skillInvocation`, the actions, the plugin, the briefing.

## Still outside this folder

`listCommands` (`src/main/chats/commands.ts`: the agents' own commands and skills on disk; it adds these), the "Renshi's
settings" briefing section that names the skill tools, the briefing's skills facts (an agent is told of a skill added,
changed or removed with the next message, `src/main/sessions/briefing-changes.ts`), `skillTelemetry` (`src/shared/telemetry.ts`, `skill_used`), the workspace Context tab (core
`ContextPanel`), and the onboarding's setup session calling `set-up-project` (features/onboarding).
