import { describe, expect, it } from 'vitest'
import { lastMissed, localDateTime, localMoment, momentLabel, momentWords, nextTime, ordinal, scheduleProblem, scheduleWords, type RoutineSchedule } from './schedule'

const at = (s: string) => localMoment(s) as number
const next = (schedule: RoutineSchedule, after: string) => {
  const t = nextTime(schedule, at(after))
  return t && localDateTime(t)
}

describe('nextTime', () => {
  // 2026-12-16 is a Wednesday.
  it.each<[string, RoutineSchedule, string, string | undefined]>([
    ['once, to come', { kind: 'once', at: '2026-12-18T17:00' }, '2026-12-16T10:00', '2026-12-18T17:00'],
    ['once, over', { kind: 'once', at: '2026-12-18T17:00' }, '2026-12-18T17:00', undefined],
    ['hourly', { kind: 'hourly', every: 1, minute: 0 }, '2026-12-16T10:00', '2026-12-16T11:00'],
    ['hourly, later this hour', { kind: 'hourly', every: 1, minute: 30 }, '2026-12-16T10:10', '2026-12-16T10:30'],
    ['every 6 hours', { kind: 'hourly', every: 6, minute: 15 }, '2026-12-16T18:15', '2026-12-17T00:15'],
    ['daily, today', { kind: 'daily', time: '09:00' }, '2026-12-16T08:59', '2026-12-16T09:00'],
    ['daily, the next day', { kind: 'daily', time: '09:00' }, '2026-12-16T09:00', '2026-12-17T09:00'],
    ['weekdays over a weekend', { kind: 'weekdays', time: '09:00' }, '2026-12-18T09:00', '2026-12-21T09:00'],
    ['weekly, several days', { kind: 'weekly', days: [1, 4], time: '08:00' }, '2026-12-16T10:00', '2026-12-17T08:00'],
    ['weekly, the same day passed', { kind: 'weekly', days: [3], time: '08:00' }, '2026-12-16T10:00', '2026-12-23T08:00'],
    ['Sunday', { kind: 'weekly', days: [7], time: '08:00' }, '2026-12-16T10:00', '2026-12-20T08:00'],
    ['monthly', { kind: 'monthly', day: 1, time: '08:00' }, '2026-12-16T10:00', '2027-01-01T08:00'],
    ['the 31st in a short month', { kind: 'monthly', day: 31, time: '08:00' }, '2027-01-31T08:00', '2027-02-28T08:00'],
    ['the last day', { kind: 'monthly', day: 'last', time: '08:00' }, '2028-02-01T08:00', '2028-02-29T08:00']
  ])('%s', (_name, schedule, after, expected) => expect(next(schedule, after)).toBe(expected))

  it('has none for a schedule that is not valid', () => expect(nextTime({ kind: 'daily', time: '25:00' }, 0)).toBeUndefined())
})

describe('lastMissed', () => {
  it('is the last of several', () => {
    const missed = lastMissed({ kind: 'daily', time: '09:00' }, at('2026-12-13T09:00'), at('2026-12-16T11:42'))
    expect(missed && { ...missed, at: localDateTime(missed.at) }).toEqual({ at: '2026-12-16T09:00', several: true })
  })
  it('is none before the next time', () => expect(lastMissed({ kind: 'daily', time: '09:00' }, at('2026-12-16T09:00'), at('2026-12-16T11:42'))).toBeUndefined())
  it('looks at the end of a long absence', () => {
    const missed = lastMissed({ kind: 'hourly', every: 1, minute: 0 }, at('2024-01-01T00:00'), at('2026-12-16T11:42'))
    expect(missed && localDateTime(missed.at)).toBe('2026-12-16T11:00')
  })
})

describe('scheduleProblem', () => {
  it.each<[RoutineSchedule]>([
    [{ kind: 'once', at: '2026-02-30T10:00' }],
    [{ kind: 'weekly', days: [], time: '09:00' }],
    [{ kind: 'weekly', days: [0], time: '09:00' }],
    [{ kind: 'monthly', day: 32, time: '09:00' }],
    [{ kind: 'hourly', every: 1, minute: 60 }],
    [{ kind: 'daily', time: '9:00' }]
  ])('refuses %o', (schedule) => expect(scheduleProblem(schedule)).toBeTruthy())
})

describe('words', () => {
  const now = at('2026-12-16T10:00')
  it('says a schedule', () => {
    expect(scheduleWords({ kind: 'weekly', days: [4, 1], time: '08:00' })).toBe('Mondays and Thursdays at 08:00')
    expect(scheduleWords({ kind: 'monthly', day: 'last', time: '08:00' })).toBe('On the last day at 08:00')
    expect(scheduleWords({ kind: 'hourly', every: 2, minute: 0 })).toBe('Every 2 hours')
    expect(scheduleWords({ kind: 'hourly', every: 1, minute: 5 })).toBe('Every hour at :05')
  })
  it('says a moment', () => {
    expect(momentWords(at('2026-12-17T09:00'), now)).toBe('tomorrow at 09:00')
    expect(momentWords(at('2026-12-21T08:00'), now)).toBe('on Mon 21 Dec at 08:00')
    expect(momentLabel(at('2026-12-18T17:00'), now)).toBe('Fri 17:00')
    expect(momentLabel(at('2026-12-15T09:00'), now)).toBe('Yesterday 09:00')
    expect(momentLabel(at('2025-12-15T09:00'), now)).toBe('Mon 15 Dec 2025 09:00')
  })
  it('says ordinals', () => expect([1, 2, 3, 4, 11, 12, 13, 21, 22, 23, 31].map(ordinal)).toEqual(['1st', '2nd', '3rd', '4th', '11th', '12th', '13th', '21st', '22nd', '23rd', '31st']))
})
