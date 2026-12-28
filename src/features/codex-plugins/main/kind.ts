import type { MainKind } from '../../../main/attachables/kind'
import { PLUGIN_MENTIONS } from '../../agents/shared'
import type { PluginRef } from '../shared'

/** The plugin's display name on one line, with nothing that ends the tag's text (`]`, `[`, `\`): its author wrote it. */
export function tagText(ref: PluginRef): string {
  const name = ref.plugin.displayName.replace(/[[\]\\\r\n\t]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80)
  return name || ref.plugin.name
}

/**
 * A Codex plugin tagged in one message, as main sees it. Codex reads the tag `[@<name>](plugin://<id>)` anywhere in
 * the message and adds the plugin's capabilities to the turn (checked on Codex 0.180, inside this section); another
 * agent gets the name alone. Unknown agent: the tag.
 */
export const pluginRefKind: MainKind<PluginRef> = {
  folder: 'plugin-refs',
  prompt: (a, { provider }) => {
    const name = tagText(a)
    if (!provider || PLUGIN_MENTIONS.has(provider)) {
      return `# Plugin ${name}\n\nThe user tagged the Codex plugin [@${name}](plugin://${a.plugin.id}): prefer its skills and apps for this message.`
    }
    return `# Plugin ${name}\n\nThe user named the Codex plugin ${name}, which you do not have: do what the message asks with your own tools.`
  },
  mainFile: (a) => a.dir
}
