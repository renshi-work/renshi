import { describe, expect, it } from 'vitest'
import { localMoment, type RoutineRun, type RoutineState } from '../shared'
import { linkStatus } from './link-status'

const at = (s: string) => localMoment(s) as number
const now = at('2026-12-16T10:21')
const routine = (over: Partial<RoutineState> = {}) => ({ id: 'r1', schedule: { kind: 'daily', time: '02:00' }, updatedAt: 0, nextAt: at('2026-12-18T02:00'), ...over }) as RoutineState
const run = (over: Partial<RoutineRun>): RoutineRun => ({ id: 'a', routineId: 'r1', due: at('2026-12-14T08:00'), state: 'done', by: 'schedule', ...over })
const failed = run({ state: 'failed', startedAt: at('2026-12-14T08:00'), endedAt: at('2026-12-14T08:00') + 41_000 })

describe('linkStatus', () => {
  it('says the schedule and the next time', () => {
    expect(linkStatus(routine(), [run({})], now, 'card')).toEqual({ line: 'Every day at 02:00', side: 'Fri 02:00' })
  })

  it('a run going on or waiting takes their place, its time counted', () => {
    const since = now - 12_000
    expect(linkStatus(routine(), [run({ state: 'running', startedAt: since })], now, 'row')).toEqual({ line: 'Running, started 10:20', side: '12s' })
    const waiting = run({ state: 'waiting', startedAt: since, waits: { for: 'question', text: 'Which?', since } })
    expect(linkStatus(routine(), [waiting], now, 'card').line).toBe('Waits for you, started 10:20')
  })

  it('paused, with or without a date', () => {
    expect(linkStatus(routine({ paused: true, nextAt: undefined }), [], now, 'card').side).toBe('Paused')
    expect(linkStatus(routine({ paused: true, pausedUntil: at('2027-01-04T00:00') }), [], now, 'row').side).toBe('Paused until 4 Jan')
    expect(linkStatus(routine({ paused: true, pausedUntil: at('2028-01-04T00:00') }), [], now, 'row').side).toBe('Paused until 4 Jan 2028')
    expect(linkStatus(routine({ paused: true, pausedUntil: at('2026-12-16T14:00') }), [], now, 'row').side).toBe('Paused until 14:00')
  })

  it('a failed last run shows on a card of its own, not in a list', () => {
    expect(linkStatus(routine(), [failed, run({})], now, 'card')).toEqual({ line: 'Failed Mon 14 Dec at 08:00', side: '41s' })
    expect(linkStatus(routine(), [run({ state: 'missed' }), failed], now, 'card').line).toBe('Failed Mon 14 Dec at 08:00')
    expect(linkStatus(routine({ paused: true }), [failed], now, 'card').side).toBe('Paused')
    // Changed since: the card is about that.
    expect(linkStatus(routine({ updatedAt: now }), [failed], now, 'card')).toEqual({ line: 'Every day at 02:00', side: 'Fri 02:00' })
    expect(linkStatus(routine(), [failed], now, 'row')).toEqual({ line: 'Every day at 02:00', side: 'Fri 02:00' })
  })

  it('one that ran its only time', () => {
    const once = routine({ schedule: { kind: 'once', at: '2026-12-14T08:00' }, nextAt: undefined })
    expect(linkStatus(once, [run({})], now, 'card')).toEqual({ line: 'Once', side: 'Done' })
    expect(linkStatus(once, [failed], now, 'row').side).toBe('Failed')
    expect(linkStatus(once, [run({ state: 'missed' })], now, 'row').side).toBe('Missed')
  })
})
