/** The Codex plugins feature in main: what the rest of main may use (see ../CLAUDE.md). */
export { pluginRefKind } from './kind'
export { codexPluginsHandlers, type CodexPluginsHandlersDeps } from './handlers'
export { codexHomeOf, configureCodexPlugins, installedCodexPlugins, type CodexPluginsHost, type InstalledPlugins } from './list'
export type { InstalledPlugin } from './installed'
export { SessionPluginRefs, type PluginRefsHost, type PluginRefsLedger } from './refs'
