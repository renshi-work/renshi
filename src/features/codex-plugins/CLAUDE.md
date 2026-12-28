# Codex plugins

The plugins the user switched on in Codex (local ones and those installed from ChatGPT), in Renshi's message box:
their skills in the "/" menu, and a tag from the "@" menu that makes Codex use one for a message. Plan and checks:
`docs/architecture/codex-plugins-and-chatgpt-skills-plan.md`.

## Codex's list

- `main/list.ts`: `installedCodexPlugins(env)` asks `plugin/installed` of a short `codex app-server` with the chat's env
  (`CODEX_HOME`, PATH: `openChatCodexAppServer` of the agents feature), in no project. One list per `CODEX_HOME`,
  kept 60 s (`LIST_TTL_MS`) and read again when `connectionFingerprint('codex')` changes (a Codex workspace switch).
- Starting Codex and its answer get 5 s (`LIST_TIMEOUT_MS`). An older Codex (method not found), a failure, a timeout
  or an answer of another shape: `unreadable`, never Codex's words. Before `configureCodexPlugins` (the composition
  root, `src/main/index.ts`) every list is unreadable: tests of other modules never start Codex.
- `main/installed.ts`: `parseInstalled` keeps the `installed && enabled` ones, never `OPENAI_BROWSER_PLUGINS` (off in
  Renshi's processes), nor a name or marketplace that would break the tag. Id `<name>@<marketplace>`, display name and
  short description from `interface`.
- Files: a local plugin's `source.path`, a remote one's `$CODEX_HOME/plugins/cache/<marketplace>/<name>/<localVersion>`;
  its skills in `skills/` there.
- Icon (`withIcons`): `interface.composerIcon`, else `logo`, else, for a remote plugin (Codex gives only `logoUrl`,
  never fetched), the `composerIcon` / `logo` its cached `.codex-plugin/plugin.json` names inside the package. A data
  URL of a picture up to 256 KB (`ICON_MAX_BYTES`); none past that.

## The "/" menu

`src/main/chats/commands.ts` (`codexPlugins`) scans each listed plugin's `skills/` with `scanSkills`, rows named
`<plugin>:<skill>` as Codex names them (`$notion:notion-setup` loads that skill: checked on Codex 0.180) with
`app: { name, icon }` (the plugin's display name and icon, as an app's skill). Unreadable: the `config.toml` scan of
before (`configPlugins`, which misses the plugins from ChatGPT), names prefixed the same way.

## The "@" tag

- `codexPluginsContract` (`main/handlers.ts`): `list(chatId)` gives Codex's list (without folders) to a chat whose
  agent is in `PLUGIN_MENTIONS` (`src/features/agents/shared/agents.ts`), `ready` with none to another. `attach(chatId,
  pluginId)` adds a `plugin-ref` (`main/refs.ts`, `Session.pluginRefs`) to the chat's next message, ref.json in its
  folder; the one already attached for that plugin when there is one. A plugin not in the list is refused.
- `main/kind.ts`: its section carries `[@<name>](plugin://<id>)` for Codex (`PromptContext.provider`), which reads the
  tag anywhere in the message and adds "Capabilities from the … plugin" to the turn (checked on Codex 0.180 inside the
  section); another agent gets the name alone. The name is one line with no `[`, `]` or `\` (`tagText`).
- Single-use, like a file ref (`shared/kind.ts`). The renderer's side (the "@" group, the pill): `renderer/`.

## Seams

Main takes the agents feature's `OPENAI_BROWSER_PLUGINS` and `PLUGIN_MENTIONS` (their indexes), core's
`src/main/attachables/kind.ts`, and Codex through `CodexPluginsHost` (the composition root passes
`openChatCodexAppServer` and `connectionFingerprint`). Tests (`main/*.test.ts`) give a fake app-server: none starts
Codex or reads the network.
