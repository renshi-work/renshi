import { BellIcon } from 'lucide-react'
import { Button } from '@renshi/design/components/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '@renshi/design/components/tooltip'
import { IconDot } from '@/components/IconDot'
import { useNotifications } from './use-notifications'
import { unreadCount, unreadLabel } from './list'

/**
 * The bell first in the sidebar's views row: opens the Notifications screen; its name in a tooltip. A dot on the bell while some are unread
 * (how many is in its name), a warning one instead while an app's key is refused.
 */
export function NotificationsBarButton({ active, onOpen, className }: { active: boolean; onOpen: () => void; className?: string }) {
  const { items, trouble } = useNotifications()
  const unread = unreadCount(items)
  const refused = trouble.some((t) => t.kind === 'refused')
  const label = ['Notifications', unread > 0 && `${unreadLabel(unread)} unread`, refused && 'an app’s key was refused'].filter(Boolean).join(', ')
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button variant="sidebar" size="icon" aria-label={label} aria-current={active ? 'page' : undefined} className={className} onClick={onOpen}>
          <IconDot tone={refused ? 'warning' : unread > 0 ? 'count' : undefined}>
            <BellIcon className="size-4.5" />
          </IconDot>
        </Button>
      </TooltipTrigger>
      <TooltipContent side="bottom">Notifications</TooltipContent>
    </Tooltip>
  )
}
