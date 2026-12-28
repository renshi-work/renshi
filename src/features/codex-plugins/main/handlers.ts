import type { Handlers } from '../../../shared/ipc-contract'
import type { ProviderId } from '../../../shared/core/agents'
import type { ChatId } from '../../../shared/core/ids'
import { PLUGIN_MENTIONS } from '../../agents/shared'
import type { CodexPluginList, CodexPluginsCalls } from '../shared'
import { installedCodexPlugins, type InstalledPlugins } from './list'
import type { SessionPluginRefs } from './refs'

/** What the IPC handlers need from the app. */
export interface CodexPluginsHandlersDeps {
  /** An open chat's agent and env, as its turns run (throws when the chat is closed or gone). */
  chat(chatId: ChatId): { provider: ProviderId; env: Record<string, string> }
  /** The plugin refs of the session the chat is in. */
  refs(chatId: ChatId): SessionPluginRefs
  /** Codex's list for an env (tests give a fake). */
  installed?(env: Record<string, string>): Promise<InstalledPlugins>
}

/** Main's side of `window.api.codexPlugins`. */
export function codexPluginsHandlers(deps: CodexPluginsHandlersDeps): Handlers<CodexPluginsCalls> {
  const installed = deps.installed ?? installedCodexPlugins
  const list = async (chatId: ChatId): Promise<CodexPluginList> => {
    const { provider, env } = deps.chat(chatId)
    if (!PLUGIN_MENTIONS.has(provider)) return { status: 'ready', plugins: [] }
    const found = await installed(env)
    return found.status === 'ready' ? { status: 'ready', plugins: found.plugins.map((p) => p.plugin) } : found
  }
  return {
    list,
    async attach(chatId, pluginId) {
      const listed = await list(chatId)
      const plugin = listed.status === 'ready' ? listed.plugins.find((p) => p.id === pluginId) : undefined
      if (!plugin) throw new Error('Codex has no such plugin switched on.')
      return deps.refs(chatId).attach(chatId, plugin)
    }
  }
}
