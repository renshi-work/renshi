import { useMemo, type ReactNode } from 'react'
import { AlarmClockIcon, ChevronRightIcon } from 'lucide-react'
import { Button } from '@renshi/design/components/button'
import { useTimerNow } from '@/hooks/use-now'
import { cn } from '@/lib/utils'
import { runActive, type RoutineState } from '../shared'
import { routinesHost } from './host'
import { linkStatus } from './link-status'
import { useRoutine, useRoutines, useRoutinesLoaded } from './use-routines'

/**
 * A link to a routine in an answer, live; a click opens the routine. `look`: a card of its own, a row of a list of
 * routines (the list draws the border), or a chip inside a sentence. `children`: the link's words, for a routine that
 * is gone, and until main has said which there are.
 */
export function RoutineLinkCard({ id, look = 'card', children }: { id: string; look?: 'card' | 'row' | 'chip'; children: ReactNode }) {
  const routine = useRoutine(id)
  const loaded = useRoutinesLoaded()
  if (look === 'chip') {
    if (!routine) return <>{children}</>
    return (
      <Button variant="outline" size="xs" className="mx-0.5 align-baseline" onClick={() => routinesHost().show(id)}>
        <AlarmClockIcon data-icon="inline-start" />
        {routine.name}
      </Button>
    )
  }
  if (routine) return <LiveCard routine={routine} look={look} />
  // The card's place is held from the start: the answer does not move when the routines arrive.
  if (!loaded) return <CardButton id={id} look={look} name={children} />
  return look === 'row' ? <div className="px-3 py-2.5 text-muted-foreground">{children}</div> : <p>{children}</p>
}

function LiveCard({ routine, look }: { routine: RoutineState; look: 'card' | 'row' }) {
  const { runs } = useRoutines()
  const own = useMemo(() => runs.filter((run) => run.routineId === routine.id), [runs, routine.id])
  const active = own.find(runActive)
  // Each second while a run is young; each minute otherwise, so "Tomorrow" becomes "Today".
  const now = useTimerNow(active && (active.startedAt ?? active.due))
  return <CardButton id={routine.id} look={look} name={routine.name} {...linkStatus(routine, own, now, look)} />
}

function CardButton({ id, look, name, line, side }: { id: string; look: 'card' | 'row'; name: ReactNode; line?: string; side?: string }) {
  return (
    <button
      type="button"
      className={cn(
        'flex w-full items-center gap-3 px-3 py-2.5 text-left outline-none hover:bg-muted/50 focus-visible:ring-2 focus-visible:ring-ring/50',
        look === 'card' ? 'my-2.5 max-w-110 rounded-xl border' : 'focus-visible:ring-inset'
      )}
      onClick={() => routinesHost().show(id)}
    >
      <AlarmClockIcon className="size-4 shrink-0 text-muted-foreground" aria-hidden />
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="truncate text-sm font-medium">{name}</span>
        <span className="truncate text-xs text-muted-foreground">{line ?? '\u00a0'}</span>
      </span>
      <span className="shrink-0 text-xs text-muted-foreground tabular-nums">{side}</span>
      <ChevronRightIcon className="size-4 shrink-0 text-muted-foreground" aria-hidden />
    </button>
  )
}
