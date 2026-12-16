import '@/test-window-api'
import { describe, expect, it } from 'vitest'
import type { SessionMeta } from '../../../shared/core/sessions'
import { localMoment, type RoutineRun, type RoutineState } from '../shared'
import { barNews, deleteWords, headLine, isOver, pageBanner, routineGroups, routineStatus, runsByRoutine, runUnread, sinceWords, statusLabel, unreadSessions } from './status'

const at = (s: string) => localMoment(s) as number
// A Wednesday.
const NOW = at('2026-12-16T10:21')
const routine = (over: Partial<RoutineState> = {}) => ({ id: 'a', name: 'A', schedule: { kind: 'daily', time: '09:00' }, nextAt: at('2026-12-17T09:00'), ...over }) as RoutineState
const run = (over: Partial<RoutineRun> = {}): RoutineRun => ({ id: 'x', routineId: 'a', due: at('2026-12-16T09:00'), startedAt: at('2026-12-16T09:00'), state: 'done', by: 'schedule', ...over })
const once = (over: Partial<RoutineState> = {}) => routine({ schedule: { kind: 'once', at: '2026-12-15T17:00' }, nextAt: undefined, ...over })

describe('routineStatus', () => {
  it.each<[string, RoutineState, RoutineRun[]]>([
    ['Tomorrow 09:00', routine(), [run()]],
    ['Running', routine(), [run({ state: 'running' })]],
    ['Waits for you', routine({ paused: true }), [run({ state: 'waiting' })]],
    ['Paused', routine({ paused: true, pausedUntil: NOW }), []],
    ['Done', once(), [run()]]
  ])('%s', (label, r, runs) => expect(statusLabel(routineStatus(r, runs), NOW)).toBe(label))

  it('a "Once" routine is over without a next time, unless it is paused', () => {
    expect(isOver(once())).toBe(true)
    expect(isOver(once({ paused: true }))).toBe(false)
    expect(isOver(routine({ nextAt: undefined }))).toBe(false)
  })
})

describe('routineGroups', () => {
  const groups = (routines: RoutineState[], runs: RoutineRun[] = []) => {
    const { planned, paused, done } = routineGroups(routines, runsByRoutine(runs))
    return [planned, paused, done].map((group) => group.map((r) => r.id))
  }

  it('is by next time, the paused and the finished ones apart', () => {
    expect(
      groups([
        routine({ id: 'late', nextAt: NOW + 5 }),
        routine({ id: 'p', name: 'Z', paused: true, nextAt: undefined }),
        once({ id: 'over', name: 'Y' }),
        routine({ id: 'soon', nextAt: NOW + 1 })
      ])
    ).toEqual([
      ['soon', 'late'],
      ['p'],
      ['over']
    ])
  })

  it('one that waits for the user is first, and a "Once" at work is not over', () => {
    const list = [routine({ id: 'soon', nextAt: NOW + 1 }), routine({ id: 'waits' }), once({ id: 'works' })]
    expect(groups(list, [run({ routineId: 'waits', state: 'waiting' }), run({ routineId: 'works', state: 'running' })])).toEqual([['waits', 'works', 'soon'], [], []])
  })
})

describe('unread runs', () => {
  it('are those that ended whose session was not looked at', () => {
    const unread = new Set(['s1'])
    expect(runUnread(run({ sessionId: 's1' }), unread)).toBe(true)
    expect(runUnread(run({ sessionId: 's1', state: 'running' }), unread)).toBe(false)
    expect(runUnread(run({ sessionId: 's2' }), unread)).toBe(false)
    expect(runUnread(run(), unread)).toBe(false)
  })

  it('only a session of a routine counts', () => {
    const session = (id: string, unread: boolean, routine?: object) => ({ id, routine, chats: [{ id: `${id}c`, status: 'idle', unread }] }) as unknown as SessionMeta
    const ofRoutine = { id: 'a' }
    expect([...unreadSessions([session('own', true), session('read', false, ofRoutine), session('new', true, ofRoutine)])]).toEqual(['new'])
  })

  it("the sidebar's button names them", () => {
    expect(barNews([], new Set()).label).toBe('Routines')
    expect(barNews([run({ state: 'waiting' }), run({ sessionId: 's1' }), run({ sessionId: 's2' })], new Set(['s1', 's2']))).toEqual({
      waiting: 1,
      unread: 2,
      label: 'Routines, 1 run waits for you, 2 runs not read yet'
    })
  })
})

describe('headLine', () => {
  it.each<[string, RoutineState, RoutineRun[]]>([
    ['Next run tomorrow at 09:00', routine(), []],
    ['Next run Mon 21 Dec at 08:00', routine({ nextAt: at('2026-12-21T08:00') }), []],
    ['Running now', routine(), [run({ state: 'running' })]],
    ['Paused. No run is planned.', routine({ paused: true, nextAt: undefined }), []],
    ['Paused until 14:00', routine({ paused: true, pausedUntil: at('2026-12-16T14:00') }), []],
    ['Paused until Thu 17 Dec at 14:00', routine({ paused: true, pausedUntil: at('2026-12-17T14:00') }), []],
    ['Paused until Mon 4 Jan 2027', routine({ paused: true, pausedUntil: at('2027-01-04T00:00') }), []],
    ['Done. It ran yesterday at 17:00', once(), [run({ startedAt: at('2026-12-15T17:00') })]],
    ['Missed. It was planned yesterday at 17:00', once(), [run({ state: 'missed', due: at('2026-12-15T17:00'), startedAt: undefined })]]
  ])('%s', (text, r, runs) => expect(headLine(r, runs, NOW).text).toBe(text))
})

describe('pageBanner', () => {
  it('is for a run that waits, before one that failed', () => {
    expect(pageBanner([run({ state: 'failed' }), run({ state: 'waiting' })])?.kind).toBe('waiting')
  })
  it('a missed time does not end a failure, a good run does', () => {
    expect(pageBanner([run({ state: 'missed' }), run({ state: 'failed' })])?.kind).toBe('failed')
    expect(pageBanner([run(), run({ state: 'failed' })])).toBeUndefined()
  })
  it('says the day when the wait began on another one', () => {
    expect(sinceWords(at('2026-12-16T02:04'), NOW)).toBe('02:04')
    expect(sinceWords(at('2026-12-15T23:10'), NOW)).toBe('yesterday at 23:10')
  })
})

it('deleteWords counts the sessions that stay', () => {
  expect(deleteWords(0)).toBe('It will not run again.')
  expect(deleteWords(1)).toBe('It will not run again. The session it started stays where it is.')
  expect(deleteWords(6)).toBe('It will not run again. The 6 sessions it started stay where they are.')
})
