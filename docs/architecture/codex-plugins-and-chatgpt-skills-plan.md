# Codex plugins and ChatGPT skills

Linear DUC-1626. A ChatGPT Business user installed a workspace plugin (SoWhatSsistant: three skills) and has more
skills in ChatGPT. In Renshi the Codex agent had the plugin's three skills but not the six `odoo-*` skills its
instructions name, the "/" menu showed none of them, and there was no way to call the plugin from the message box as
ChatGPT's "@" does.

Four cases, all covered:

| Case | Does the agent get it today? | What the user sees today | Change |
|---|---|---|---|
| A plugin's skills (local or installed from ChatGPT) | Yes, `codex exec` loads them | Missing from "/" when the plugin came from ChatGPT | 1 |
| Calling a plugin | Works when the message carries its tag | No way to add the tag | 2 |
| The account's ChatGPT skills (ChatGPT → Skills) | No: Codex reads them only in a cloud thread | Nothing | 3 |
| Skills on the computer (`~/.codex/skills`, `~/.agents/skills`, a project's `.agents/skills`) | Yes | Yes, in "/" | 4 (kept, tested) |

## What was checked (Codex 0.180, 2026-12-28)

- `codex exec` in an empty folder lists the skills of every installed plugin, remote ones included
  (`notion:*`, `pages:*`, `sites:*`).
- `codex app-server` `plugin/installed` lists them with `installed`, `enabled`, `localVersion`, `source` (`local`
  with a path, or `remote`) and `interface` (display name, short description, `composerIcon`, `logo`, `logoUrl`).
  Remote plugins are not in `config.toml`; their files are in `$CODEX_HOME/plugins/cache/<marketplace>/<name>/<localVersion>/`.
  `skills/list` on a fresh app-server leaves the remote plugins' skills out: do not use it for this.
- A message holding `[@notion](plugin://notion@openai-curated-remote)` makes `codex exec` add "Capabilities from the
  `Notion` plugin:" to the turn (Codex's own instructions: "A user can also tag a plugin using
  `[@plugin-name](plugin://{{plugin_id}})`").
- ChatGPT skills are "cloud skills": the binary says "cloud skill reads require a cloud context" and "Remove the Cloud
  skill or send this prompt in Cloud". No local Codex (Renshi, the terminal, the desktop app) loads them.
- They can be read with the Codex sign-in, as Codex does: `GET https://chatgpt.com/backend-api/hazelnuts?scope=installed&include_plugin_skills=false&include_permissions=true`
  (headers `Authorization: Bearer <tokens.access_token>`, `ChatGPT-Account-Id: <tokens.account_id>`) gives
  `hazelnuts[]` with `id`, `name`, `description`, `enabled`, `latest_version_no`, `check_sum_hash`, `files`
  (path → `{start, length}`) and `permissions`; `POST /backend-api/hazelnuts/<id>/files/download` with `{"path": "SKILL.md"}`
  returns that file's bytes. ChatGPT's own skills have ids starting `system_`. A private API: see Risks.
- A project's `.agents/skills` is loaded in a folder Codex does not trust, uncommitted files too.

## 1. Plugins' skills in "/"

- `codexPlugins` (`src/main/chats/commands.ts`) stops reading `config.toml`: Codex's own list comes from
  `plugin/installed` on a short `codex app-server` (as the workspaces read, `codex-workspaces/app-server.ts`), with the
  chat's env and `CODEX_HOME`. Only `installed && enabled`, never `OPENAI_BROWSER_PLUGINS`. A plugin's skills: its
  `source.path` + `skills/` (local), else the cache folder of its `localVersion`.
- One list per `CODEX_HOME`, kept 60 s and read again on a Codex workspace switch (`connectionFingerprint`). An older
  Codex, a failed or slow read (5 s): the `config.toml` scan of today.
- A plugin skill's row shows the plugin's icon (`composerIcon`, else `logo`; a remote `logoUrl` is not fetched) and
  its display name. Called `$<plugin>:<skill>` (check that `codex exec` takes it, as it takes `$skill`).

## 2. Calling a plugin from the message box

- Codex chats only (an agent set `PLUGIN_MENTIONS` in `features/agents/shared/agents.ts`, never `provider === 'codex'`).
- The "@" menu gets a group **Plugins** from the same list as 1: icon, display name, short description.
- A pick puts a pill in the message (kind `plugin-ref`, one-message like `file-ref`; `@/attachables` answers the
  composer's and transcript's questions). The sent bubble shows the pill. Built: like every attachment, the words say
  "[Attachment n: <name>]" and the tag `[@<display name>](plugin://<name>@<marketplace>)` is in its section at the end;
  checked with `codex exec` 0.180: Codex adds the plugin's capabilities from there too.
- The chat switched to another agent before sending: the pill stays and goes as its display name (the other agents
  have no plugin mention), with a line under the box: "Plugins are for Codex: Claude Code gets the name only". Built:
  its section tells that agent it does not have the plugin and should do the work with its own tools.
- Where the group sits, what a bare "@" shows and the pill's look: the design (below).

## 3. The account's ChatGPT skills

- A new source in Renshi's skill library beside the user's, the built-in and the apps' ones: **ChatGPT**, read with
  the Codex sign-in (kind `cli`, signed in with ChatGPT; none for an API key or a provider), in the Codex workspace
  picked (`account_id`). A new module `features/skills/main/chatgpt.ts` behind a host (the token, fetch, the cache
  folder), tested on fixtures.
- Each skill not `system_*` and `enabled`: its files downloaded into Renshi's data folder
  (`chatgpt-skills/<account id hash>/<skill id>/<version>/`), read again only when `latest_version_no` or
  `check_sum_hash` changed. Files keep their paths under the skill's folder; none outside it, none over 5 MB.
- Given to every chat with a profile, every agent, like the apps' skills (`SkillSettings.chatgptSkills`), written into
  the `renshi` plugin under their **own name** (`odoo-guidelines`), so another skill or plugin naming them finds them.
  Order: the user's, the built-in, ChatGPT's, the apps'; a user's skill of the same name replaces it.
- Ids `chatgpt:<skill id>`: the off switch (`disabledSkills`) holds through a rename. Settings → Skills: a source
  filter "ChatGPT", a skill's page read-only with "Duplicate to customize" (as a built-in's).
- Read: at launch once Codex is ready on its sign-in, when the account or workspace changed, when Settings → Skills
  opens on a list older than 10 minutes, on "Refresh", and when a chat starts on a list older than 10 minutes, without
  waiting: the chat starts with the copy on disk. A failure keeps the copy and shows when it was read last.
- An expired token: Codex refreshes it (a short app-server's account read); Renshi never writes `auth.json`.
- Never logged or sent: names, descriptions, file contents, ids. Telemetry: counts.

## 4. Skills on the computer

Nothing to change: Codex loads them and "/" lists them. A test runs `codexCommands` on a fake `CODEX_HOME`, home and
project with one skill in each root. Skills on another computer (where a plugin was written) are not reachable: the
Linear comment says to add them to the plugin or to ChatGPT.

## Design (Fable)

Canvas "Codex plugins and ChatGPT skills": https://claude.ai/artifact/GrpK1RK6uyLnLreBnsWtqJ (generator
`~/renshi/design-sources/codex-plugins/`). Its Decisions board, in short:
- "@": Plugins is the first group, Codex chats only. A bare "@" lists every plugin, then the session's newest as
  today; a query, 3 at most. A row: icon, display name, short description as its fact. No plugins: no group; loading
  and "Codex's plugins could not be read" are one muted line in the group.
- "/": a plugin skill's row has the plugin's icon and, at its end, the plugin's name. ChatGPT skills have no mark
  there. Codex unreadable: "/" says nothing (the fallback list), "@" says it.
- The pill is the attachment pill with the plugin's icon; its card adds "Codex uses it for this message".
- Settings → Skills: ChatGPT is a source tagged like an app (ChatGPT mark), filter order Yours, Built-in, ChatGPT,
  the apps. One status line right of search and filter: "ChatGPT skills read 4 minutes ago · Refresh", which also says
  reading, failed with the last copy kept ("Try again"), not signed in ("Open Agents"), no skills. A skill's page is a
  built-in's. Nothing new in Settings → Agents.

What it draws, every state side by side, the existing flows only:
- "/" menu in a Codex chat: plugin skills with their plugin's icon, beside the user's and Renshi's.
- "@" menu: Plugins group, a bare "@", a query, no plugins, the list loading, Codex unreadable.
- The plugin pill in the box, the sent bubble, the line when the chat runs on another agent.
- Settings → Skills: the ChatGPT source (filter, rows, a skill's read-only page), reading, read, a failure with the
  last copy, Codex not signed in with ChatGPT, no ChatGPT skills.

## Build

After the design is agreed, in parallel on branches of `feature/codex-plugins-chatgpt-skills`:
- **plugins-main**: the plugin list (app-server read, cache, fallback), `codexPlugins`, tests.
- **chatgpt-skills-main**: `chatgpt.ts`, the cache, `SkillSettings`, the plugin writer, briefing, ids, tests.
- **composer**: the Plugins group, the `plugin-ref` kind, sending, the bubble (after plugins-main's contract).
- **skills-settings**: the ChatGPT source in Settings → Skills (after chatgpt-skills-main's types).
Then `pnpm check`, `pnpm build`, `pnpm try` through "/" and "@" on the fake agents, one real `codex exec` with a
plugin tag and a ChatGPT skill, and the CLAUDE.md files updated.

## Built beyond the plan

- A remote plugin's icon is read from the package Codex cached (`.codex-plugin/plugin.json`, inside the package only):
  Codex gives remote plugins a URL alone, never fetched.
- The `config.toml` fallback names skills `<plugin>:<skill>` as Codex does and leaves out the browser plugins.
- A ChatGPT skill's text is literal: `{{…}}` in it is not a Renshi parameter. Files that are not UTF-8 text (pictures,
  PDFs) are left out of the copy.
- The last account's copy is loaded at launch, so a chat started before Codex's first status look has the skills.

## Risks

- `hazelnuts` is ChatGPT's private API: it can change without notice. Everything about it sits in `chatgpt.ts`; a
  shape it does not know gives "ChatGPT's skills could not be read" and the last copy, nothing else breaks.
- A ChatGPT skill may count on ChatGPT's cloud tools; on the computer it runs with the agent's own.
