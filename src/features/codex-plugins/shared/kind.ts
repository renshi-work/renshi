import type { SharedKind } from '../../../shared/attachables/kind'
import type { PluginRef } from './types'

export const isPluginRef = (a: { kind: string }): a is PluginRef => a.kind === 'plugin-ref'

/** A Codex plugin tagged in one message, as every process sees it: single-use, and a plugin is a plugin in any chat. */
export const pluginRefSharedKind: SharedKind<PluginRef> = {
  title: (a) => a.plugin.displayName,
  singleUse: true,
  chatBound: false,
  recordsChat: true,
  movesWithSession: false
}
