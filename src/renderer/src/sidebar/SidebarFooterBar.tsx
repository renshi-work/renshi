import { MessageSquareIcon, SettingsIcon } from 'lucide-react'
import type { ProviderStatus } from '../../../features/agents/shared'
import { agentList, providerUsable } from '../../../features/agents/shared'
import { UpdateButton } from '../../../features/updates/renderer'
import { Button } from '@renshi/design/components/button'
import { StatusDot } from '@/components/StatusDot'
import { ICON_BUTTON } from '@/sidebar/SidebarViewsRow'
import type { SettingsPageId } from '@/settings/page-ids'

/**
 * The sidebar's footer: the "Connect …" notice while no agent can run, then under a hairline Settings as a gear and
 * Send feedback as a speech bubble (only in a build that can send it) on the left, and on the right the update button
 * once an update is ready. Nothing else lives down here: Notifications and the views are in `SidebarViewsRow`, at
 * the top.
 */
export function SidebarFooterBar({
  providers,
  onSettings,
  onFeedback
}: {
  providers: ProviderStatus[]
  onSettings: (page?: SettingsPageId) => void
  onFeedback?: () => void
}) {
  const noAgent = providers.length > 0 && !providers.some((p) => providerUsable(providers, p.id))
  return (
    <div className="flex flex-col gap-1.5">
      {noAgent && (
        <button
          type="button"
          title={`Sessions need ${agentList()} signed in, or an API key`}
          className="mx-2 flex items-start gap-2 rounded-lg bg-muted px-2.5 py-1.5 text-left text-xs text-foreground outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring"
          onClick={() => onSettings('agents')}
        >
          <StatusDot status="error" className="mt-1" />
          <span>Connect {agentList()}</span>
        </button>
      )}
      <div className="flex items-center gap-0.5 border-t border-sidebar-border px-2.5 py-1.5">
        <Button variant="sidebar" size="icon-sm" title="Settings" aria-label="Settings" className={ICON_BUTTON} onClick={() => onSettings()}>
          <SettingsIcon />
        </Button>
        {onFeedback && (
          <Button variant="sidebar" size="icon-sm" title="Send feedback" aria-label="Send feedback" className={ICON_BUTTON} onClick={onFeedback}>
            <MessageSquareIcon />
          </Button>
        )}
        <UpdateButton className="ml-auto" />
      </div>
    </div>
  )
}
