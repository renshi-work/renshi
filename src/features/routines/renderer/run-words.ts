import { clock, dayWords, runActive, type RoutineRun } from '../shared'

/** How a run reads in its routine's list (pure). */

/** The mark before it. */
export type RunMark = 'unread' | 'done' | 'quiet' | 'running' | 'waiting' | 'failed' | 'stopped' | 'missed'

export function runMark(run: RoutineRun, unread: boolean): RunMark {
  if (run.state !== 'done') return run.state
  return unread ? 'unread' : run.quiet ? 'quiet' : 'done'
}

/** The mark in words, for a screen reader, where the line does not say it already. */
export const MARK_WORDS: Partial<Record<RunMark, string>> = { unread: 'Not read yet' }

const MISSED: Record<NonNullable<RoutineRun['missed']>, string> = {
  closed: 'Renshi was closed',
  asleep: 'the computer was asleep',
  busy: 'the run before it was still going'
}

/** "Late: Renshi was closed at 09:00", with the day when it was another one. */
function lateWords(run: RoutineRun): string | undefined {
  if (!run.late || runActive(run)) return undefined
  const started = run.startedAt ?? run.due
  const day = dayWords(run.due, started)
  return `Late: ${MISSED[run.late]} ${day === dayWords(started, started) ? '' : `on ${day} `}at ${clock(run.due)}`
}

function stateWords(run: RoutineRun): string {
  switch (run.state) {
    case 'running':
      return 'Running'
    case 'waiting':
      return run.waits ? `Waits for you: ${run.waits.text}` : 'Waits for you'
    case 'done':
      return run.result ?? (run.quiet ? 'Nothing to report' : 'Done')
    case 'stopped':
      return 'Stopped'
    case 'failed':
      return run.error ? `Failed: ${run.error}` : 'Failed'
    case 'missed':
      return run.missed ? `Missed: ${MISSED[run.missed]}` : 'Missed'
  }
}

/** The run's line: what it came to, and why it was late. */
export function runWords(run: RoutineRun): string {
  const words = stateWords(run)
  const late = lateWords(run)
  return late ? `${words}${/[.!?…]$/.test(words) ? '' : '.'} ${late}` : words
}
