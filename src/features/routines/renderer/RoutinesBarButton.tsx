import { useMemo } from 'react'
import { AlarmClockIcon } from 'lucide-react'
import { Button } from '@renshi/design/components/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '@renshi/design/components/tooltip'
import { IconDot } from '@/components/IconDot'
import { useSessionList } from '@/store/sessions/hooks'
import { barNews, unreadSessions } from './status'
import { useRoutines } from './use-routines'

/**
 * The alarm clock after the bell in the sidebar's views row: opens the Routines screen. A dot while a run waits for the
 * user or was not read yet (its accessible name says which).
 */
export function RoutinesBarButton({ active, onOpen, className }: { active: boolean; onOpen: () => void; className?: string }) {
  const { runs } = useRoutines()
  const sessions = useSessionList()
  const news = useMemo(() => barNews(runs, unreadSessions(sessions)), [runs, sessions])
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button variant="sidebar" size="icon" aria-label={news.label} aria-current={active ? 'page' : undefined} className={className} onClick={onOpen}>
          <IconDot tone={news.waiting || news.unread ? 'count' : undefined}>
            <AlarmClockIcon className="size-4.5" />
          </IconDot>
        </Button>
      </TooltipTrigger>
      <TooltipContent side="bottom">Routines</TooltipContent>
    </Tooltip>
  )
}
