import { PlugIcon } from 'lucide-react'
import type { PluginRef } from '../shared'
import type { RendererKind } from '@/attachables/kind'
import { PluginIcon } from './PluginIcon'
import { PluginRefDetails } from './PluginRefDetails'

/**
 * A Codex plugin tagged in one message, as the renderer shows it: a pill with the plugin's icon and its card. It has no
 * tab to be shown in, so a click on it does nothing (its card says it all); the "@" menu lists the plugins themselves
 * (`useCodexPlugins`), not their refs, and the paperclip never offers one.
 */
export const pluginRefRendererKind: RendererKind<PluginRef> = {
  label: 'Plugin',
  icon: PlugIcon,
  tabLabel: () => 'Chat',
  summary: (a) => a.plugin.description ?? a.plugin.displayName,
  // Only where a stray reveal lands: `open` keeps the click.
  reveal: () => ({ tab: 'files' }),
  open: () => () => {},
  pill: {
    Icon: function PluginRefIcon({ attachable, className }) {
      return <PluginIcon plugin={attachable.plugin} className={className} />
    },
    Details: PluginRefDetails
  }
}
