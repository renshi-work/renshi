import { localDateTime, localMoment, nextTime, ordinal, type ClockTime, type RoutineSchedule } from '../shared'

/** The page's When row: its choices, and a schedule changed one control at a time (pure). */

export type ScheduleKind = RoutineSchedule['kind']

export const KIND_LABELS: Record<ScheduleKind, string> = {
  once: 'Once',
  hourly: 'Hourly',
  daily: 'Daily',
  weekdays: 'Weekdays',
  weekly: 'Weekly',
  monthly: 'Monthly'
}

export const WEEK = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']

export const hoursLabel = (every: number): string => (every === 1 ? '1 hour' : `${every} hours`)
export const monthDayLabel = (day: number | 'last'): string => (day === 'last' ? 'The last day' : `The ${ordinal(day)}`)

const DEFAULT_TIME = '09:00'

/** The time of day a schedule runs at; none for an hourly one. */
export function scheduleTime(schedule: RoutineSchedule): ClockTime | undefined {
  if (schedule.kind === 'hourly') return undefined
  return schedule.kind === 'once' ? schedule.at.slice(11) : schedule.time
}

const passed = (at: string, now: number) => (localMoment(at) ?? 0) <= now

/** Day and time are saved one after the other, so a "Once" whose date passed takes the next day that has this time. */
export function withTime(schedule: RoutineSchedule, time: ClockTime, now: number): RoutineSchedule {
  if (schedule.kind === 'hourly') return schedule
  if (schedule.kind !== 'once') return { ...schedule, time }
  const at = `${schedule.at.slice(0, 10)}T${time}`
  const next = passed(at, now) && passed(schedule.at, now) ? nextTime({ kind: 'daily', time }, now) : undefined
  return { kind: 'once', at: next === undefined ? at : localDateTime(next) }
}

/** Another kind, keeping what the two have in common: the time, and the day it would have run next. */
export function withKind(schedule: RoutineSchedule, kind: ScheduleKind, now: number): RoutineSchedule {
  if (kind === schedule.kind) return schedule
  const time = scheduleTime(schedule) ?? DEFAULT_TIME
  const next = new Date(nextTime(schedule, now) ?? nextTime({ kind: 'daily', time }, now) ?? now)
  switch (kind) {
    case 'once':
      return { kind, at: localDateTime(nextTime({ kind: 'daily', time }, now) ?? now) }
    case 'hourly':
      return { kind, every: 1, minute: 0 }
    case 'daily':
    case 'weekdays':
      return { kind, time }
    case 'weekly':
      return { kind, days: schedule.kind === 'weekdays' ? [1, 2, 3, 4, 5] : [next.getDay() || 7], time }
    case 'monthly':
      return { kind, day: schedule.kind === 'once' ? next.getDate() : 1, time }
  }
}

/** The day of a "Once" schedule, for the calendar. */
export function onceDay(schedule: Extract<RoutineSchedule, { kind: 'once' }>): Date | undefined {
  const at = localMoment(schedule.at)
  return at === undefined ? undefined : new Date(at)
}

const HALF_HOUR = 30 * 60_000

/** Today, at a time that passed: the next half hour, for the time to be changed from there. */
export function withDay(schedule: Extract<RoutineSchedule, { kind: 'once' }>, day: Date, now: number): RoutineSchedule {
  const at = `${localDateTime(day.getTime()).slice(0, 10)}T${schedule.at.slice(11)}`
  return { kind: 'once', at: passed(at, now) ? localDateTime((Math.floor(now / HALF_HOUR) + 1) * HALF_HOUR) : at }
}

// ---- the time field --------------------------------------------------------------------------------------

/** "00:00", "00:30" … "23:30": what the time field lists; any other time is typed. */
export const HALF_HOURS: ClockTime[] = Array.from({ length: 48 }, (_, i) => `${String(Math.floor(i / 2)).padStart(2, '0')}:${i % 2 ? '30' : '00'}`)

/** A typed time: "9", "9:05", "0905", "9h30", "9.30", "9 pm". Undefined when it is none. */
export function parseClock(text: string): ClockTime | undefined {
  const m = /^(\d{1,2})(?:\s*[:.h]\s*(\d{2})?|(\d{2}))?\s*(am|pm)?$/i.exec(text.trim())
  if (!m) return undefined
  const half = m[4]?.toLowerCase()
  let hour = Number(m[1])
  const minute = Number(m[2] ?? m[3] ?? 0)
  if (half && (hour < 1 || hour > 12)) return undefined
  if (half) hour = (hour % 12) + (half === 'pm' ? 12 : 0)
  return hour > 23 || minute > 59 ? undefined : `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`
}

/** The half hour at or before `time`, where the list opens. */
export const nearHalfHour = (time: ClockTime): number => HALF_HOURS.findLastIndex((t) => t <= time)
