import { describe, expect, it } from 'vitest'
import { localDateTime, localMoment, type RoutineSchedule } from '../shared'
import { HALF_HOURS, nearHalfHour, onceDay, parseClock, withDay, withKind, withTime, type ScheduleKind } from './schedule-form'

// A Wednesday.
const NOW = localMoment('2026-12-16T10:21') as number

describe('withKind keeps the time, and a day to come', () => {
  const weekdays: RoutineSchedule = { kind: 'weekdays', time: '09:00' }
  it.each<[RoutineSchedule, ScheduleKind, RoutineSchedule]>([
    [weekdays, 'weekdays', weekdays],
    [weekdays, 'daily', { kind: 'daily', time: '09:00' }],
    [weekdays, 'once', { kind: 'once', at: '2026-12-17T09:00' }],
    [weekdays, 'weekly', { kind: 'weekly', days: [1, 2, 3, 4, 5], time: '09:00' }],
    [weekdays, 'hourly', { kind: 'hourly', every: 1, minute: 0 }],
    [weekdays, 'monthly', { kind: 'monthly', day: 1, time: '09:00' }],
    [{ kind: 'once', at: '2026-12-18T17:00' }, 'weekly', { kind: 'weekly', days: [5], time: '17:00' }],
    [{ kind: 'once', at: '2026-12-18T17:00' }, 'monthly', { kind: 'monthly', day: 18, time: '17:00' }],
    [{ kind: 'hourly', every: 2, minute: 15 }, 'daily', { kind: 'daily', time: '09:00' }]
  ])('%o as %s', (from, kind, to) => expect(withKind(from, kind, NOW)).toEqual(to))
})

it('the day and the time of a "Once" change apart', () => {
  const once = { kind: 'once', at: '2026-12-18T17:00' } as const
  expect(withTime(once, '08:30', NOW)).toEqual({ kind: 'once', at: '2026-12-18T08:30' })
  expect(withDay(once, new Date(2027, 0, 4), NOW)).toEqual({ kind: 'once', at: '2027-01-04T17:00' })
  expect(localDateTime(onceDay(once)?.getTime() ?? 0)).toBe('2026-12-18T17:00')
})

it('a "Once" whose date passed can be moved to later today, the day or the time first', () => {
  const over = { kind: 'once', at: '2026-12-15T09:00' } as const
  expect(withTime(over, '18:00', NOW)).toEqual({ kind: 'once', at: '2026-12-16T18:00' })
  expect(withTime(over, '08:00', NOW)).toEqual({ kind: 'once', at: '2026-12-17T08:00' })
  expect(withDay(over, new Date(2026, 11, 16), NOW)).toEqual({ kind: 'once', at: '2026-12-16T10:30' })
  expect(withDay({ kind: 'once', at: '2026-12-17T18:00' }, new Date(2026, 11, 16), NOW)).toEqual({ kind: 'once', at: '2026-12-16T18:00' })
  // One still to come keeps its day: main refuses a time that passed.
  expect(withTime({ kind: 'once', at: '2026-12-16T18:00' }, '08:00', NOW)).toEqual({ kind: 'once', at: '2026-12-16T08:00' })
})

describe('the time field', () => {
  it.each([
    ['9', '09:00'],
    ['9:05', '09:05'],
    ['0905', '09:05'],
    ['9h30', '09:30'],
    ['9.30', '09:30'],
    ['9 pm', '21:00'],
    ['12am', '00:00'],
    ['23:59', '23:59'],
    ['24:00', undefined],
    ['13 pm', undefined],
    ['9:75', undefined],
    ['soon', undefined],
    ['', undefined]
  ])('"%s" is %s', (text, time) => expect(parseClock(text)).toBe(time))

  it('opens its list at the half hour before', () => {
    expect(HALF_HOURS[nearHalfHour('09:45')]).toBe('09:30')
    expect(HALF_HOURS[nearHalfHour('00:00')]).toBe('00:00')
    expect(HALF_HOURS).toHaveLength(48)
  })
})
