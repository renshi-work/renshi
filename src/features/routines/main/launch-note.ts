import { untrusted } from '../../../shared/core/untrusted'
import { clock, dayWords, momentWords, scheduleWords, type Routine, type RoutineRun } from '../shared'
import { NOTHING } from './result-line'

export interface LaunchNote {
  routine: Routine
  run: RoutineRun
  /** The last run before this one that started. */
  last?: RoutineRun
  /** The chat has Renshi's tools (it runs with a profile). */
  tools: boolean
  now: number
}

/** An earlier run's words can repeat what others wrote (a ticket's title): fenced like any such text. */
const quoted = (text: string) => untrusted("the routine's last run", text)

function lastRun(last: RoutineRun | undefined, now: number): string {
  if (!last) return 'This is its first run.'
  const at = last.startedAt ?? last.due
  const when = `Its last run: ${dayWords(at, now)} ${clock(at)}`
  switch (last.state) {
    case 'failed':
      return `${when}, which failed${last.error ? `: ${quoted(last.error)}` : ''}.`
    case 'stopped':
      return `${when}, which was stopped before its end.`
    default:
      return `${when}${last.result ? `, ${quoted(last.result)}` : ''}.`
  }
}

/** What a run's agent is told with the routine's message: who sent it, the run before, how to end. */
export function launchNote({ routine, run, last, tools, now }: LaunchNote): string {
  const named = `the user's routine “${routine.name}” (${scheduleWords(routine.schedule)})`
  const sent = {
    schedule: `Renshi sent this message by itself: it is a run of ${named}.`,
    user: `This is a run of ${named}, which they started by hand: Renshi sent its message for them.`,
    agent: `This is a run of ${named}, which an agent started for them: Renshi sent its message.`
  }[run.by]
  const late = run.late && `It was planned for ${momentWords(run.due, now)} and starts late, as ${run.late === 'closed' ? 'Renshi was closed' : 'the computer was asleep'} then.`
  const end = 'Begin your last message with one short line that says the result: the user reads it in a notification and in the list of runs.'
  const quiet = `When nothing is worth the user's attention, begin that line with “${NOTHING}”, then why (“${NOTHING}: 1,204 tests passed”).`
  return [
    `[Routine] ${sent}`,
    late,
    'Nobody may be there to answer, so ask only what would be wrong to assume.',
    lastRun(last, now),
    tools && `The routine's id is ${routine.id}: \`read_routine\` gives its earlier runs.`,
    end,
    routine.tell !== 'always' && quiet
  ]
    .filter(Boolean)
    .join(' ')
}
