import { z } from 'zod'
import { localDateTime, localMoment, nextTime, scheduleProblem, type RoutineSchedule } from '../shared'

/** A schedule as an agent gives it: flat, each kind reading the fields it needs. */
export const scheduleInput = z
  .object({
    kind: z.enum(['once', 'hourly', 'daily', 'weekdays', 'weekly', 'monthly']).describe('"weekdays": Monday to Friday. "weekly": the `days` you give, one or several'),
    at: z.string().optional().describe('once: the local date and time, "2026-12-18T17:00"'),
    in_minutes: z.number().int().min(1).optional().describe('once, instead of `at`: that many minutes from now ("in two hours": 120)'),
    time: z.string().optional().describe('daily, weekdays, weekly, monthly: the local time, 24 hours, "09:00"'),
    days: z.array(z.string()).optional().describe('weekly: the days by name, ["monday", "thursday"]'),
    day_of_month: z.union([z.number().int(), z.literal('last')]).optional().describe('monthly: 1 to 31 (a shorter month runs on its last day), or "last"'),
    every_hours: z.number().int().optional().describe('hourly: 1, 2, 3, 4, 6 or 12. Default: 1'),
    minute: z.number().int().optional().describe('hourly: the minute past the hour, 0 to 59. Default: 0')
  })
  .describe("When it runs, in this computer's local time (list_routines says what time it is)")

export type ScheduleInput = z.infer<typeof scheduleInput>

const WEEK = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday']

/** "Mon", "monday" or "Mondays" as 1 to 7. */
function dayNumber(name: string): number {
  const word = name.trim().toLowerCase().replace(/s$/, '')
  const index = word.length < 3 ? -1 : WEEK.findIndex((day) => day.startsWith(word))
  if (index === -1) throw new Error(`"${name}" is not a day: use ${WEEK.join(', ')}.`)
  return index + 1
}

/** "9:00" as "09:00"; anything else as it came, for `scheduleProblem` to refuse. */
const clockOf = (time: string) => time.trim().replace(/^(\d):/, '0$1:')

/** "2026-12-18 17:00:00" as "2026-12-18T17:00". */
const localOf = (at: string) =>
  at
    .trim()
    .replace(/^(\d{4}-\d\d-\d\d) /, '$1T')
    .replace(/(T\d\d:\d\d):\d\d(\.\d+)?$/, '$1')

/** The moment `minutes` from `now`, as a schedule's minute: never sooner than asked. */
const minutesAway = (minutes: number, now: number) => localDateTime(Math.ceil((now + minutes * 60_000) / 60_000) * 60_000)

function convert(input: ScheduleInput, now: number): RoutineSchedule {
  const time = () => {
    if (!input.time) throw new Error(`A ${input.kind} schedule needs \`time\`, such as "09:00".`)
    return clockOf(input.time)
  }
  switch (input.kind) {
    case 'once':
      if (input.in_minutes !== undefined) return { kind: 'once', at: minutesAway(input.in_minutes, now) }
      if (!input.at) throw new Error('A routine that runs once needs `at` (a local date and time, "2026-12-18T17:00") or `in_minutes`.')
      return { kind: 'once', at: localOf(input.at) }
    case 'hourly':
      return { kind: 'hourly', every: (input.every_hours ?? 1) as Extract<RoutineSchedule, { kind: 'hourly' }>['every'], minute: input.minute ?? 0 }
    case 'daily':
    case 'weekdays':
      return { kind: input.kind, time: time() }
    case 'weekly':
      if (!input.days?.length) throw new Error('A weekly schedule needs `days`, such as ["monday"].')
      return { kind: 'weekly', days: [...new Set(input.days.map(dayNumber))].sort((a, b) => a - b), time: time() }
    case 'monthly':
      if (input.day_of_month === undefined) throw new Error('A monthly schedule needs `day_of_month`: 1 to 31, or "last".')
      return { kind: 'monthly', day: input.day_of_month, time: time() }
  }
}

/** The schedule an agent asked for; throws in plain words when it is none, or over already. */
export function scheduleOf(input: ScheduleInput, now: number): RoutineSchedule {
  const schedule = convert(input, now)
  const problem = scheduleProblem(schedule)
  if (problem) throw new Error(problem)
  if (nextTime(schedule, now) === undefined) throw new Error(`That time has passed: it is ${localDateTime(now)} here. Give a later one.`)
  return schedule
}

/** When a pause ends: the start of a day, or a date and time. */
export function pauseEnd(until: string, now: number): number {
  const given = localOf(until)
  const at = localMoment(/^\d{4}-\d\d-\d\d$/.test(given) ? `${given}T00:00` : given)
  if (at === undefined) throw new Error(`"${until}" is not a date (2027-01-04) nor a date and time (2027-01-04T09:00).`)
  if (at <= now) throw new Error(`${until} has passed: it is ${localDateTime(now)} here.`)
  return at
}
