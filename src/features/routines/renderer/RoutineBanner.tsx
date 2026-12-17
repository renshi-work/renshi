import { CircleXIcon, ShieldQuestionMarkIcon } from 'lucide-react'
import { Button } from '@renshi/design/components/button'
import type { RoutineRun } from '../shared'
import { runRoutine } from './actions'
import { routinesHost } from './host'
import { sentence, sinceWords } from './status'

/** Above a routine's message: a run that waits for the user, or the last one that failed, and what to do about it. */
export function RoutineBanner({ kind, run, now, hasSession }: { kind: 'waiting' | 'failed'; run: RoutineRun; now: number; hasSession: boolean }) {
  const open = () => run.sessionId && routinesHost().openSession(run.sessionId)
  const waits = kind === 'waiting'
  return (
    <div role="status" className="mb-3.5 flex items-center gap-2.5 rounded-lg border bg-card py-2.5 pr-2.5 pl-3">
      {waits ? <ShieldQuestionMarkIcon aria-hidden className="size-4 shrink-0 text-warning-text" /> : <CircleXIcon aria-hidden className="size-4 shrink-0 text-destructive" />}
      <p className="min-w-0 flex-1 text-2sm wrap-break-word">
        <span className="font-semibold">{waits ? `This run waits for you${run.waits ? ` since ${sinceWords(run.waits.since, now)}` : ''}.` : 'The last run failed.'}</span>{' '}
        <span className="text-muted-foreground">{waits ? run.waits?.text : run.error && sentence(run.error)}</span>
      </p>
      {waits ? (
        hasSession && (
          <Button size="sm" onClick={open}>
            Answer
          </Button>
        )
      ) : (
        <span className="flex shrink-0 gap-1">
          {hasSession && (
            <Button variant="ghost" size="sm" onClick={open}>
              See the session
            </Button>
          )}
          <Button size="sm" onClick={() => runRoutine(run.routineId)}>
            Run again
          </Button>
        </span>
      )}
    </div>
  )
}
