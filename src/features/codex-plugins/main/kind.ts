import type { MainKind } from '../../../main/attachables/kind'
import type { PluginRef } from '../shared'

/** A Codex plugin tagged in one message, as main sees it: its section carries the tag Codex reads (`plugin://<id>`). */
export const pluginRefKind: MainKind<PluginRef> = {
  folder: 'plugin-refs',
  prompt: (a) => `# Plugin ${a.plugin.displayName}\n\nThe user tagged the Codex plugin [@${a.plugin.displayName}](plugin://${a.plugin.id}): prefer its skills and apps for this message.`,
  mainFile: (a) => a.dir
}
