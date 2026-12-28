import { AGENT_NAMES, PLUGIN_MENTIONS } from '../../agents/shared'
import type { ProviderId } from '../../../shared/core/agents'
import { isPluginRef } from '../shared'

/**
 * The line under the message box while it holds a plugin's pill and the chat's agent cannot call plugins (the chat
 * switched away from Codex): that agent gets the plugin's name as words. Null otherwise.
 */
export function pluginsElsewhereLine(provider: ProviderId, inMessage: readonly { kind: string }[]): string | null {
  if (PLUGIN_MENTIONS[provider] || !inMessage.some(isPluginRef)) return null
  return elsewhere(provider)
}

const elsewhere = (provider: ProviderId) => `Plugins are for Codex: ${AGENT_NAMES[provider]} gets the name only`

/**
 * The last line of a plugin pill's card: that the chat's agent uses the plugin, or, on an agent that cannot (or a pill
 * outside a chat), what the line under the box says. `uses`: the line is about the plugin being used.
 */
export function pluginCardLine(provider: ProviderId | undefined): { text: string; uses: boolean } {
  if (provider && PLUGIN_MENTIONS[provider]) return { text: 'Codex uses it for this message', uses: true }
  return { text: provider ? elsewhere(provider) : 'Plugins are for Codex: another agent gets the name only', uses: false }
}
