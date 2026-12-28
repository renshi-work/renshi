# Codex plugins in the renderer

The composer's side of a Codex plugin called from the message box (plan: `docs/architecture/codex-plugins-and-chatgpt-skills-plan.md`, section 2).
Main lists the plugins and writes the tag; this side asks through `codexPluginsClient` only.

- Only for agents of `PLUGIN_MENTIONS` (`src/features/agents/shared/agents.ts`), never a `provider ===` test.
- `useCodexPlugins(chatId, provider, open)`: null for another agent (no group), else `loading` until main answers, then
  `ready` or `unreadable`. Read ahead, again at each "@" opening (main keeps its list 60 s) and when the agent changes;
  the last answer stays while a read runs.
- The "@" menu (`src/renderer/src/chat/composer/use-mentions.ts`, `mentionItems`): Plugins is the first group. A bare "@" lists every
  plugin, a query the 3 best by display name and name (`mentionRank`). A row: `PluginIcon`, display name, the short
  description as its fact. None: no group; loading, "Reading Codex’s plugins…", and "Codex’s plugins could not be read"
  are one muted line in it (`MentionMenu`'s `pluginsNote`), not pickable, and not under a folder's query.
- A pick: `attach(chatId, pluginId)` placed like a file's pick. The pill (`pluginRefRendererKind`): the plugin's icon,
  else a plug; its card `PluginRefDetails` ("Codex uses it for this message"; on another agent, the line under the box: `pluginCardLine`); a click does nothing (no tab shows a
  plugin); not in the paperclip, not a session item of "@". The sent bubble keeps the pill, with no ×.
- `pluginsElsewhereLine`: while the message holds a plugin pill and the chat is on another agent, `Chat` shows "Plugins are
  for Codex: Claude Code gets the name only" between the box and the place line.
- The "/" menu: a Codex plugin's skill (`source: 'plugin'` with `app`) shows the plugin's icon in front, as an app's skill
  does, and its name muted at the row's end (`SlashCommandMenu`).
