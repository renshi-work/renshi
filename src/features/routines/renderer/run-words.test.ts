import { describe, expect, it } from 'vitest'
import { localMoment, type RoutineRun } from '../shared'
import { runMark, runWords } from './run-words'

const at = (s: string) => localMoment(s) as number
const run = (over: Partial<RoutineRun>): RoutineRun => ({ id: 'x', routineId: 'a', due: at('2026-12-14T09:00'), startedAt: at('2026-12-14T11:42'), state: 'done', by: 'schedule', ...over })

describe('runWords', () => {
  it.each<[string, Partial<RoutineRun>]>([
    ['9 new tickets', { result: '9 new tickets' }],
    ['Done', {}],
    ['3 new tickets. Late: Renshi was closed at 09:00', { result: '3 new tickets', late: 'closed' }],
    ['Nothing new. Late: the computer was asleep on Sun 13 Dec at 09:00', { result: 'Nothing new.', late: 'asleep', due: at('2026-12-13T09:00') }],
    ['Running', { state: 'running', late: 'closed' }],
    ['Waits for you: run pnpm install', { state: 'waiting', waits: { for: 'approval', text: 'run pnpm install', since: 0 } }],
    ['Failed: Linear refused the key', { state: 'failed', error: 'Linear refused the key' }],
    ['Stopped', { state: 'stopped' }],
    ['Missed: Renshi was closed', { state: 'missed', missed: 'closed' }],
    ['Missed: the computer was asleep', { state: 'missed', missed: 'asleep' }],
    ['Missed: the run before it was still going', { state: 'missed', missed: 'busy' }]
  ])('%s', (words, over) => expect(runWords(run(over))).toBe(words))
})

it('runMark: not read wins over a check, a quiet one is muted', () => {
  expect(runMark(run({}), true)).toBe('unread')
  expect(runMark(run({}), false)).toBe('done')
  expect(runMark(run({ quiet: true }), false)).toBe('quiet')
  expect(runMark(run({ state: 'failed' }), true)).toBe('failed')
})
