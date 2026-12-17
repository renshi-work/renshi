import { describe, expect, it } from 'vitest'
import type { Routine, RoutineRun } from '../shared'
import { launchNote, type LaunchNote } from './launch-note'

const at = (text: string) => new Date(text).getTime()
const NOW = at('2026-12-16T09:00')
const routine: Routine = {
  id: 'r1',
  name: 'Summarize new tickets',
  message: 'Summarize the new tickets',
  schedule: { kind: 'weekdays', time: '09:00' },
  tell: 'always',
  missed: 'run',
  allowed: [],
  project: '/shop',
  provider: 'claude',
  permissionMode: 'ask',
  createdAt: 0,
  updatedAt: 0
}
const run: RoutineRun = { id: 'b', routineId: 'r1', due: NOW, startedAt: NOW, state: 'running', by: 'schedule' }
const last: RoutineRun = { ...run, id: 'a', due: at('2026-12-15T09:00'), startedAt: at('2026-12-15T09:00'), state: 'done', result: '6 new tickets, none urgent' }
const note = (over: Partial<LaunchNote> = {}) => launchNote({ routine, run, last, tools: true, now: NOW, ...over })

describe('launchNote', () => {
  it('says who sent the message, the run before and how to end', () =>
    expect(note()).toBe(
      "[Routine] Renshi sent this message by itself: it is a run of the user's routine “Summarize new tickets” (Weekdays at 09:00). " +
        'Nobody may be there to answer, so ask only what would be wrong to assume. ' +
        'Its last run: Tue 15 Dec 09:00, <untrusted source="the routine\'s last run">6 new tickets, none urgent</untrusted>. ' +
        "The routine's id is r1: `read_routine` gives its earlier runs. " +
        'Begin your last message with one short line that says the result: the user reads it in a notification and in the list of runs.'
    ))

  it.each([
    ['the first run', { last: undefined }, 'This is its first run.'],
    ['one that failed', { last: { ...last, state: 'failed' as const, error: 'No network' } }, 'which failed: <untrusted source="the routine\'s last run">No network</untrusted>'],
    ['one that was stopped', { last: { ...last, state: 'stopped' as const } }, 'which was stopped before its end.'],
    ['a late start', { run: { ...run, due: at('2026-12-15T09:00'), late: 'closed' as const } }, 'It was planned for yesterday at 09:00 and starts late, as Renshi was closed then.'],
    ['a run by hand', { run: { ...run, by: 'user' as const } }, 'which they started by hand'],
    ['a quiet routine', { routine: { ...routine, tell: 'finds' as const } }, 'begin that line with “Nothing to report”'],
    ['one that tells when stuck', { routine: { ...routine, tell: 'stuck' as const } }, 'begin that line with “Nothing to report”']
  ])('says %s', (_, over, words) => expect(note(over)).toContain(words))

  it('names no tool to a chat that has none', () => expect(note({ tools: false })).not.toContain('read_routine'))
})
