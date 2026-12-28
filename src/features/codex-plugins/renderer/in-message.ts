import { isPluginRef } from '../shared'

/** The ids of the plugins whose pills the message holds (`attached`: its Attachments), for the "@" menu's ticks. */
export const pluginsInMessage = (attached: readonly { kind: string }[]): Set<string> => new Set(attached.filter(isPluginRef).map((a) => a.plugin.id))

/** The id of the pill the message holds for that plugin, if any: picking the plugin again adds no second one. */
export const pluginPillIn = (attached: readonly { kind: string }[], pluginId: string): string | undefined =>
  attached.filter(isPluginRef).find((a) => a.plugin.id === pluginId)?.id
