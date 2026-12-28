import { PlugIcon } from 'lucide-react'
import type { PluginRef } from '../shared'
import type { RendererKind } from '@/attachables/kind'
import { CaptureAttachmentDetails } from '@/chat/composer/CaptureAttachmentDetails'

/** A Codex plugin tagged in one message, as the renderer shows it. */
export const pluginRefRendererKind: RendererKind<PluginRef> = {
  label: 'Plugin',
  icon: PlugIcon,
  tabLabel: () => 'Chat',
  summary: (a) => a.plugin.description ?? a.plugin.displayName,
  reveal: () => ({ tab: 'files' }),
  pill: {
    Icon: function PluginRefIcon({ className }) {
      return <PlugIcon className={className} />
    },
    Details: CaptureAttachmentDetails
  }
}
