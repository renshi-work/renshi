import { AlarmClockIcon, ChevronRightIcon } from 'lucide-react'
import { Button } from '@renshi/design/components/button'
import type { SessionMeta } from '../../../shared/core/sessions'
import { useNow } from '@/hooks/use-now'
import { momentWords } from '../shared'
import { routinesHost } from './host'
import { useRoutine } from './use-routines'

/** "Routine, today at 09:00 ›" above a run's first message, opening the routine; nothing for any other session. */
export function RoutineRunLine({ meta: { routine } }: { meta: Pick<SessionMeta, 'routine'> }) {
  return routine ? <RunLine id={routine.id} at={routine.at} /> : null
}

function RunLine({ id, at }: { id: string; at: number }) {
  const now = useNow()
  const known = useRoutine(id)
  const words = `Routine, ${momentWords(at, now)}`
  // Deleted: when it ran still says where the message came from.
  if (!known)
    return (
      <div className="-mb-2 flex h-6 items-center gap-1 self-end px-2 text-xs text-muted-foreground">
        <AlarmClockIcon className="size-3" aria-hidden />
        {words}
      </div>
    )
  return (
    <Button variant="quiet" size="xs" className="-mb-2 self-end" title={known.name} onClick={() => routinesHost().show(id)}>
      <AlarmClockIcon data-icon="inline-start" />
      {words}
      <ChevronRightIcon data-icon="inline-end" />
    </Button>
  )
}
