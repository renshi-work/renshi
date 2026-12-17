import { useState } from 'react'
import { CheckIcon, CircleStopIcon, CircleXIcon, ClockAlertIcon, ShieldQuestionMarkIcon } from 'lucide-react'
import { useTimerNow } from '@/hooks/use-now'
import { cn } from '@/lib/utils'
import { momentLabel, runLength, type RoutineRun } from '../shared'
import { routinesHost } from './host'
import { MARK_WORDS, runMark, runWords, type RunMark } from './run-words'
import { runUnread } from './status'

/** Runs listed at a time; "Show N more" adds as many. */
const PAGE = 20

/** A routine's runs, newest first; one whose session is still there opens it. */
export function RoutineRuns({ runs, unread, sessions }: { runs: RoutineRun[]; unread: ReadonlySet<string>; sessions: ReadonlySet<string> }) {
  const [shown, setShown] = useState(PAGE)
  const left = runs.length - shown
  return (
    <section aria-label="Runs" className="mt-5.5 flex flex-col">
      <h3 className="mb-1.5 text-2sm font-semibold">Runs</h3>
      {!runs.length && <p className="text-2sm text-muted-foreground">It has not run yet.</p>}
      <ul className="-mx-2.5 flex flex-col">
        {runs.slice(0, shown).map((run) => (
          <li key={run.id}>
            <RunRow run={run} unread={runUnread(run, unread)} hasSession={!!run.sessionId && sessions.has(run.sessionId)} />
          </li>
        ))}
      </ul>
      {left > 0 && (
        <button
          type="button"
          className="-mx-2.5 flex h-9.5 items-center rounded-lg px-2.5 text-left text-2sm text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
          onClick={() => setShown(shown + PAGE)}
        >
          Show {Math.min(PAGE, left)} more
        </button>
      )}
    </section>
  )
}

function RunRow({ run, unread, hasSession }: { run: RoutineRun; unread: boolean; hasSession: boolean }) {
  // A run at work counts its seconds, then its minutes.
  const now = useTimerNow(run.state === 'running' ? run.startedAt : undefined)
  const mark = runMark(run, unread)
  const words = runWords(run)
  const ended = run.state === 'running' ? now : run.state === 'waiting' ? undefined : run.endedAt
  const row = (
    <>
      <Mark mark={mark} />
      {MARK_WORDS[mark] && <span className="sr-only">{MARK_WORDS[mark]}</span>}
      <span className={cn('min-w-0 flex-1 truncate', (unread || mark === 'waiting') && 'font-semibold')} title={words}>
        {words}
      </span>
      <span className="w-30 shrink-0 text-right text-xs text-muted-foreground tabular-nums">{momentLabel(run.startedAt ?? run.due, now)}</span>
      <span className="w-11 shrink-0 text-right text-xs text-muted-foreground tabular-nums">
        {run.startedAt !== undefined && ended !== undefined && runLength(ended - run.startedAt)}
      </span>
    </>
  )
  const look = cn('flex min-h-9.5 w-full items-center gap-2.5 rounded-lg px-2.5 text-left text-2sm', (mark === 'quiet' || mark === 'missed' || mark === 'stopped') && 'text-muted-foreground')
  if (!hasSession) return <div className={look}>{row}</div>
  return (
    <button
      type="button"
      className={cn(look, 'cursor-default outline-none hover:bg-muted/50 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset')}
      onClick={() => run.sessionId && routinesHost().openSession(run.sessionId)}
    >
      {row}
    </button>
  )
}

const DOT = 'mx-0.75 size-2 shrink-0 rounded-full bg-info'

function Mark({ mark }: { mark: RunMark }) {
  const icon = 'size-3.5 shrink-0'
  switch (mark) {
    case 'unread':
      return <span aria-hidden className={DOT} />
    case 'running':
      return <span aria-hidden className={cn(DOT, 'ring-3 ring-info/20 motion-safe:animate-pulse')} />
    case 'waiting':
      return <ShieldQuestionMarkIcon aria-hidden className={cn(icon, 'text-warning-text')} />
    case 'failed':
      return <CircleXIcon aria-hidden className={cn(icon, 'text-destructive')} />
    case 'missed':
      return <ClockAlertIcon aria-hidden className={cn(icon, 'text-muted-foreground')} />
    case 'stopped':
      return <CircleStopIcon aria-hidden className={cn(icon, 'text-muted-foreground')} />
    case 'done':
    case 'quiet':
      return <CheckIcon aria-hidden className={cn(icon, 'text-muted-foreground')} />
  }
}
