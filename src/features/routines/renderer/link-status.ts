import { clock, dayWords, momentLabel, momentWords, runActive, runLength, scheduleWords, type RoutineRun, type RoutineState } from '../shared'
import { pauseEndWords } from './status'

/** What a routine's card in an answer says besides its name. */
export interface LinkStatus {
  /** Under the name: its schedule, or what its run is doing. */
  line: string
  /** At the right: its next time, a run's length, or why none comes. */
  side: string
}

/** "4 Jan", with the year only when it is most of one away. */
const shortDay = (at: number, now: number) => dayWords(at, at - now > 300 * 24 * 3600_000 ? now : at).replace(/^\S+ /, '')

/** Why no run comes, or when the next one does. */
function nextLabel(routine: RoutineState, last: RoutineRun | undefined, now: number): string {
  if (routine.paused) return routine.pausedUntil === undefined ? 'Paused' : `Paused until ${pauseEndWords(routine.pausedUntil, now, shortDay(routine.pausedUntil, now))}`
  if (routine.nextAt !== undefined) return momentLabel(routine.nextAt, now)
  return last?.state === 'failed' ? 'Failed' : last?.state === 'missed' ? 'Missed' : 'Done'
}

/**
 * `runs`: the routine's, newest first. In a list of routines (`row`) only a run going on takes the schedule's place;
 * on its own, the card also says that the last run failed, which is what the answer is about then.
 */
export function linkStatus(routine: RoutineState, runs: RoutineRun[], now: number, look: 'card' | 'row'): LinkStatus {
  const active = runs.find(runActive)
  if (active) {
    const since = active.startedAt ?? active.due
    return { line: `${active.state === 'waiting' ? 'Waits for you' : 'Running'}, started ${clock(since)}`, side: runLength(now - since) }
  }
  const [last] = runs
  // A time missed since does not say that the failure is over.
  const ran = runs.find((run) => run.state !== 'missed')
  const next = nextLabel(routine, last, now)
  // Changed since: the answer is about the change.
  if (look === 'card' && ran?.state === 'failed' && routine.updatedAt <= (ran.endedAt ?? ran.due)) {
    const length = ran.startedAt !== undefined && ran.endedAt !== undefined ? runLength(ran.endedAt - ran.startedAt) : undefined
    return { line: `Failed ${momentWords(ran.due, now).replace(/^on /, '')}`, side: routine.paused ? next : (length ?? next) }
  }
  return { line: scheduleWords(routine.schedule), side: next }
}
