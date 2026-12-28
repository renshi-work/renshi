# Skills

Renshi's skill library: skills the user writes (Settings → Skills), the built-in ones, the ChatGPT account's and those the
apps bring, given to every chat with a profile as the agent's own skills, with per-project values for their `{{placeholders}}`.

## Behaviour

- A skill: `Settings.skills` (`AppSkill`: name, description, body, `projects` (empty = all), `parameters`). `{{param}}`
  placeholders are filled per project from `ProjectSettings.skillValues[skillId]`, else the parameter's default, else
  kept and flagged in the SKILL.md ("Not set for this project: …"). Dotted names (`{{env.X}}`) are not parameters.
- Built-in skills: `BUILTIN_SKILLS` (`shared/builtin-skills.ts`): `draft-test-cases`, `set-up-project` (the
  onboarding's setup session runs it), `write-skill`, `create-routine` (its tools are features/routines') and
  `build-app`. Never stored: `allSkills` / `projectSkills(settings, project)` add them. Settings → Skills shows a
  read-only skill with "Duplicate to customize", which takes the files along.
- A built-in body must not contain a literal double-brace name: it would become a parameter (a test checks). Its
  `files` go out as they are, so build-app's references write the app SDK's `{{KEY}}` placeholders literally.
- `build-app`: `shared/build-app/` (SKILL.md + `references/`, `?raw` imports) through `AppSkill.files`, plus
  `.agents/skills/shadcn/rules` as `references/shadcn/rules/` (`import.meta.glob`).
- Its references: `ux.md` what a page does, `design.md` how it looks, `layouts.md` and `page-*.md` where to start,
  `review.md` how to check. Renshi's screens follow them through `.agents/skills/renshi-ui`: change a rule there, once.
  Try the templates again (`check_app`) when you change them (`docs/architecture/app-ui-skills-plan.md`).
- Any skill can be switched off (`Settings.disabledSkills`, ids). "No profile" gets none of them.
- Order: the user's, the built-in, ChatGPT's, the apps'. Two with one folder: the first keeps it, the other is left
  out (`skillClashReason`). Built-in, ChatGPT's and apps' are read-only (`isReadOnlySkill`): a user's skill of the
  same name replaces one.

## The skills an app brings

- `skills/<name>/SKILL.md` and text files beside it in the app's folder, read as text at each use, nothing of the app running
  (`src/features/apps/main/skills.ts`: the checks, whose skills a session gets). Callers hand them over as
  `SkillSettings.appSkills` (main: core's `sessionSkills(sessionId)`; window: `useSkillSettings`).
- Name: the installation's short name (`installationSlug`), a colon, the skill's: `testing:set-up`. Its folder has a
  hyphen (`skillFolder`); so has the file's `name` for `PLAIN_SKILL_NAMES` (DeepSeek), which read `plain/skills`,
  `plainSkillNames` turning the colon of a call. Claude Code, Codex and Copilot take the colon (`pnpm check:agents`).
- Of two apps wanting one folder the first there keeps it (`AppInstallation.skillsSince`); Install refuses such a name.
- Ids `app:<installation id>:<skill>` (`appSkillId`), so a rename keeps the off switch. `{{mcp.<server>}}` becomes the
  installation's server name (`withServerNames`, `src/shared/core/app-server-name.ts`), in a user's copy too.
- An app being built gives its skills to its own session's chats only (their own plugin folder).

## The account's ChatGPT skills

- ChatGPT → Skills, read with Codex's own ChatGPT sign-in (kind `cli`, auth.json `tokens`, the Codex workspace's
  `account_id`) through ChatGPT's private `hazelnuts` API, all of it in `main/chatgpt.ts`. Enabled ones only, never
  `system_*`. Else (API key, provider, none) the status is `signed-out` and no chat gets them.
- Each copy: `chatgpt-skills/<account hash>/<skill id>/<version>/` in Renshi's data folder + `skills.json`; read again
  when `latest_version_no` or `check_sum_hash` changed. Paths that leave the folder or clash by case, files over 5 MB (20 MB
  a skill), non-UTF-8 files are left out. SKILL.md's front matter names it (else `skillSlug`): its own name, id `chatgptSkillId`.
- Its text is literal: no parameters (`skillParameters`, `renderSkill`); a user's copy has them.
- Read: at launch once Codex is ready (`onCodexSignIn`), on another account or workspace, on `refresh()`, and from
  `list()` or a chat starting (`freshenChatgptSkills`) on a copy over 10 minutes old, without waiting. One at a time. A
  failure or an unknown shape is `failed` and keeps the copy. A 401: one refresh a read by Codex
  (`refreshCodexSignIn`), each call waits for it, one retry. Until Codex's status is known: the last account's copy
  (`last-account`). Never logged or sent: names, ids, contents, tokens; telemetry `chatgpt_skills_read` (counts).
- Seams: `createChatgptSkills(host)`, its `chatgptSkillsHandlers`; core's `sessionSkills` gives `chatgptSkills`. A user's copy drops the mark (`saveSkill`); `deleteSkill` refuses their ids.

## How each agent gets them

- The project's switched-on skills go into the Claude plugin `renshi` of the folder (`skills/<name>/SKILL.md` with the
  values filled, its files beside it, `.claude-plugin/plugin.json`) in Renshi's data folder (core's `skillsPluginDir`),
  outside every folder an agent or a browser tool writes.
- Claude loads it via `plugins` (`/renshi:<name>`) and `additionalDirectories` (references read unasked); Copilot via
  `skills.directories` (`/<name>`); DeepSeek via `customSkillDirs`; Codex's briefing lists them with their SKILL.md
  paths (`$<name>`, "Project skills"). `skillInvocation` (features/agents) gives each syntax.
- Core's `listCommands` (`main/chats/commands.ts`) adds them to the composer's "/" menu, an app's with its logo.

## The agent's tools

On the `settings` server: `list_skills`, `read_skill` (body with placeholders unfilled), `create_skill`, `edit_skill`
(targeted `edits` or a body; on a read-only skill it saves the user's copy under the same name, which replaces it),
`set_skill_enabled`, `set_skill_values` (this project). No delete. The `skillFields` schema is keyed by `AppSkill`
fields: a new field fails the build until the agent can set it.

## Seams

- `shared/`: the types, `SkillSettings` (the part of Settings the skills read, `appSkills`, `chatgptSkills`),
  `SkillAction` (the `skill.save|delete|enable|values` members of core's `SettingsAction`), the helpers (`skills.ts`),
  `BUILTIN_SKILLS` and `chatgptSkillsContract`. Screens send the actions with `applySettings` (core `settings.apply`).
- `main/settings.ts`: the actions' rules (a deleted skill's values and "off" mark go too), run by `applySettingsAction`.
- `main/tools.ts`: `registerSkillTools(server, host)` and `SKILL_TOOLS`, which core's `access.ts` spreads into
  `SETTINGS_TOOLS` in place. `SkillToolsHost`: `project`, `settings()`, `write(change)` = core's `settingsWriter`.
- `main/plugin.ts`: `skillsPlugin(settings, project)` = the plugin's files, written by core's `context.ts` when they
  changed. `main/briefing.ts`: `contextSkills` (the Context tab's and the briefing's list) and `skillsBriefing` (Codex's).
- `renderer/`: Settings → Skills (one list, `skill-list.ts`: search, source and on / off filters; a skill is a page,
  `SkillScreen`, the apps' Skills tabs' too; an explicit Save), `ProjectSkills` (the project page's values, rendered by
  core `ProjectSettingsPage`, search row `project-skills`), and the "Draft test cases" helpers.
- `renderer/`, ChatGPT: the store `chatgpt-skills.ts` (in `useSkillSettings`), its tag and filter, and
  `ChatgptSkillsLine` beside the filters (`chatgpt-line.ts`: each state's words; search row `chatgpt-skills`).
- Tests (Node): placeholders, order, override, switch-off, `skillInvocation`, actions, plugin, briefing, tools, ChatGPT
  reads on fixtures.

## Still outside this folder

`listCommands` (`src/main/chats/commands.ts`), the "Renshi's settings" briefing section, the briefing's skills facts (a
skill added, changed or removed, told with the next message: `src/main/sessions/briefing-changes.ts`),
`skillTelemetry` (`src/shared/telemetry.ts`, `skill_used`), the Context tab (core `ContextPanel`), and the onboarding's
setup session calling `set-up-project` (features/onboarding).
