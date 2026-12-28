import { AGENT_NAMES, PLUGIN_MENTIONS } from '../../agents/shared'
import type { ProviderId } from '../../../shared/core/agents'
import { isPluginRef } from '../shared'

/**
 * The line under the message box while it holds a plugin's pill and the chat's agent cannot call plugins (the chat
 * switched away from Codex): that agent gets the plugin's name as words. Null otherwise.
 */
export function pluginsElsewhereLine(provider: ProviderId, inMessage: readonly { kind: string }[]): string | null {
  if (PLUGIN_MENTIONS.has(provider) || !inMessage.some(isPluginRef)) return null
  return `Plugins are for Codex: ${AGENT_NAMES[provider]} gets the name only`
}
