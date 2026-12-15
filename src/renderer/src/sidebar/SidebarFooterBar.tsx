import { MessageSquareIcon, SettingsIcon, ZapIcon } from 'lucide-react'
import { SHORTCUTS } from '../../../shared/core/shortcuts'
import type { ProviderStatus } from '../../../features/agents/shared'
import { agentList, outdatedTitle, providerUsable } from '../../../features/agents/shared'
import { UpdateButton } from '../../../features/updates/renderer'
import { StatusDot } from '@/components/StatusDot'
import { ToolbarButton } from '@/components/ToolbarButton'
import { ICON_BUTTON } from '@/sidebar/SidebarViewsRow'
import type { SettingsPageId } from '@/settings/page-ids'

/**
 * The sidebar's footer: while no agent can run, the "Connect …" notice (or "… needs an update" for one installed and too old), then under a hairline Settings as a gear, the
 * command palette as a bolt and Send feedback as a speech bubble (only in a build that can send it) on the left, and on
 * the right the update button once an update is ready. A button's key is in its tooltip, after the name. Nothing else lives down here: Notifications and the views are in `SidebarViewsRow`, at
 * the top.
 */
export function SidebarFooterBar({
  providers,
  onSettings,
  onPalette,
  onFeedback
}: {
  providers: ProviderStatus[]
  onSettings: (page?: SettingsPageId) => void
  onPalette: () => void
  onFeedback?: () => void
}) {
  const noAgent = providers.length > 0 && !providers.some((p) => providerUsable(providers, p.id))
  const outdated = providers.find((p) => p.outdated)
  return (
    <div className="flex flex-col gap-1.5">
      {noAgent && (
        <button
          type="button"
          title={outdated?.detail ?? `Sessions need ${agentList()} signed in, or an API key`}
          className="mx-2 flex items-start gap-2 rounded-lg bg-muted px-2.5 py-1.5 text-left text-xs text-foreground outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring"
          onClick={() => onSettings('agents')}
        >
          <StatusDot status={outdated ? 'warning' : 'error'} className="mt-1" />
          <span>{outdated?.outdated ? outdatedTitle(outdated.id, outdated.outdated) : `Connect ${agentList()}`}</span>
        </button>
      )}
      <div className="flex items-center gap-0.5 border-t border-sidebar-border px-2.5 py-1.5">
        <ToolbarButton variant="sidebar" tooltip="Settings" shortcut={SHORTCUTS.settings.keys} aria-label="Settings" className={ICON_BUTTON} onClick={() => onSettings()}>
          <SettingsIcon />
        </ToolbarButton>
        <ToolbarButton variant="sidebar" tooltip="Command palette" shortcut={SHORTCUTS.palette.keys} aria-label="Command palette" className={ICON_BUTTON} onClick={onPalette}>
          <ZapIcon />
        </ToolbarButton>
        {onFeedback && (
          <ToolbarButton variant="sidebar" tooltip="Send feedback" aria-label="Send feedback" className={ICON_BUTTON} onClick={onFeedback}>
            <MessageSquareIcon />
          </ToolbarButton>
        )}
        <UpdateButton className="ml-auto" />
      </div>
    </div>
  )
}
