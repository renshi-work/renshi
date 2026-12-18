/**
 * When a routine runs: the schedule, its next time and its words. Every time is the computer's local one, worked out
 * again at each look, so a change of time zone or of summer time moves the next run with the clock on the wall.
 */

/** "HH:MM", 24 hours. */
export type ClockTime = string

export const HOURLY_STEPS = [1, 2, 3, 4, 6, 12] as const

export type RoutineSchedule =
  /** `at`: a local date and time, "YYYY-MM-DDTHH:MM". */
  | { kind: 'once'; at: string }
  /** At `minute` past the hours of the day that `every` divides (every 6: 00, 06, 12, 18). */
  | { kind: 'hourly'; every: (typeof HOURLY_STEPS)[number]; minute: number }
  | { kind: 'daily'; time: ClockTime }
  /** Monday to Friday. */
  | { kind: 'weekdays'; time: ClockTime }
  /** `days`: 1 (Monday) to 7 (Sunday), at least one. */
  | { kind: 'weekly'; days: number[]; time: ClockTime }
  /** `day`: 1 to 31 (the last day of a month that has fewer), or the last day. */
  | { kind: 'monthly'; day: number | 'last'; time: ClockTime }

const CLOCK = /^([01]\d|2[0-3]):([0-5]\d)$/
const LOCAL = /^(\d{4})-(\d\d)-(\d\d)T([01]\d|2[0-3]):([0-5]\d)$/

const pad = (n: number) => String(n).padStart(2, '0')

/** The local date and time of `ms`, as `{ kind: 'once' }` writes it. */
export function localDateTime(ms: number): string {
  const d = new Date(ms)
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
}

/** The moment a local "YYYY-MM-DDTHH:MM" names, or undefined when it is none (30 February). */
export function localMoment(at: string): number | undefined {
  const m = LOCAL.exec(at)
  if (!m) return undefined
  const [year, month, day, hour, minute] = m.slice(1).map(Number)
  const date = new Date(year, month - 1, day, hour, minute)
  return date.getMonth() === month - 1 && date.getDate() === day ? date.getTime() : undefined
}

/** Why a schedule cannot be used, for the user or the agent; undefined when it can. */
export function scheduleProblem(schedule: RoutineSchedule): string | undefined {
  switch (schedule.kind) {
    case 'once':
      return localMoment(schedule.at) === undefined ? `"${schedule.at}" is not a date and time (YYYY-MM-DDTHH:MM).` : undefined
    case 'hourly':
      if (!HOURLY_STEPS.includes(schedule.every)) return `Every ${String(schedule.every)} hours is not offered: use ${HOURLY_STEPS.join(', ')}.`
      return Number.isInteger(schedule.minute) && schedule.minute >= 0 && schedule.minute <= 59 ? undefined : 'The minute goes from 0 to 59.'
    case 'weekly':
      if (!schedule.days.length) return 'Choose at least one day.'
      if (schedule.days.some((d) => !Number.isInteger(d) || d < 1 || d > 7)) return 'Days go from 1 (Monday) to 7 (Sunday).'
      break
    case 'monthly':
      if (schedule.day !== 'last' && !(Number.isInteger(schedule.day) && schedule.day >= 1 && schedule.day <= 31)) return 'The day of the month goes from 1 to 31, or "last".'
      break
    case 'daily':
    case 'weekdays':
      break
  }
  return CLOCK.test(schedule.time) ? undefined : `"${schedule.time}" is not a time (HH:MM, 24 hours).`
}

/** 1 (Monday) to 7 (Sunday). */
const weekday = (date: Date) => date.getDay() || 7

function runsOn(schedule: Extract<RoutineSchedule, { time: ClockTime }>, date: Date): boolean {
  switch (schedule.kind) {
    case 'daily':
      return true
    case 'weekdays':
      return weekday(date) <= 5
    case 'weekly':
      return schedule.days.includes(weekday(date))
    case 'monthly': {
      const last = new Date(date.getFullYear(), date.getMonth() + 1, 0).getDate()
      return date.getDate() === (schedule.day === 'last' ? last : Math.min(schedule.day, last))
    }
  }
}

/** The first time strictly after `after`; undefined when there is none left (once, over) or the schedule is not valid. */
export function nextTime(schedule: RoutineSchedule, after: number): number | undefined {
  if (scheduleProblem(schedule)) return undefined
  if (schedule.kind === 'once') {
    const at = localMoment(schedule.at)
    return at !== undefined && at > after ? at : undefined
  }
  if (schedule.kind === 'hourly') {
    const from = new Date(after)
    from.setMinutes(schedule.minute, 0, 0)
    // 12 hours apart at most, 14 with a change of summer time.
    for (let i = 0; i <= 26; i++) {
      const at = new Date(from.getTime() + i * 3600_000)
      if (at.getTime() > after && at.getHours() % schedule.every === 0) return at.getTime()
    }
    return undefined
  }
  const [hour, minute] = schedule.time.split(':').map(Number)
  const from = new Date(after)
  for (let i = 0; i <= 62; i++) {
    const at = new Date(from.getFullYear(), from.getMonth(), from.getDate() + i, hour, minute)
    if (at.getTime() > after && runsOn(schedule, new Date(from.getFullYear(), from.getMonth(), from.getDate() + i))) return at.getTime()
  }
  return undefined
}

/** The last planned time in (`after`, `now`], and whether there were several; undefined when none came. */
export function lastMissed(schedule: RoutineSchedule, after: number, now: number): { at: number; several: boolean } | undefined {
  let at = nextTime(schedule, after)
  if (at === undefined || at > now) return undefined
  let several = false
  // Closed for months on an hourly one: the last day is enough to find its last time.
  const near = now - 62 * 24 * 3600_000
  if (at < near) {
    const later = nextTime(schedule, near)
    if (later !== undefined && later <= now) [at, several] = [later, true]
  }
  for (let next = nextTime(schedule, at); next !== undefined && next <= now; next = nextTime(schedule, next)) [at, several] = [next, true]
  return { at, several }
}

// ---- words ----------------------------------------------------------------------------------------------

const DAYS = ['Mondays', 'Tuesdays', 'Wednesdays', 'Thursdays', 'Fridays', 'Saturdays', 'Sundays']

/** "1st", "2nd", "23rd". */
export function ordinal(n: number): string {
  const tens = n % 100
  return `${n}${tens >= 11 && tens <= 13 ? 'th' : (['th', 'st', 'nd', 'rd'][n % 10] ?? 'th')}`
}

const list = (words: string[]) => (words.length < 2 ? words.join('') : `${words.slice(0, -1).join(', ')} and ${words[words.length - 1]}`)

/** "Every day at 02:00", "Weekdays at 09:00", "Mondays and Thursdays at 08:00", "On the 1st at 08:00", "Every 2 hours", "Once". */
export function scheduleWords(schedule: RoutineSchedule): string {
  switch (schedule.kind) {
    case 'once':
      return 'Once'
    case 'hourly':
      return `${schedule.every === 1 ? 'Every hour' : `Every ${schedule.every} hours`}${schedule.minute ? ` at :${pad(schedule.minute)}` : ''}`
    case 'daily':
      return `Every day at ${schedule.time}`
    case 'weekdays':
      return `Weekdays at ${schedule.time}`
    case 'weekly':
      return `${list([...new Set(schedule.days)].sort((a, b) => a - b).map((d) => DAYS[d - 1]))} at ${schedule.time}`
    case 'monthly':
      return `On the ${schedule.day === 'last' ? 'last day' : ordinal(schedule.day)} at ${schedule.time}`
  }
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const SHORT_DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']

export const clock = (at: number): ClockTime => localDateTime(at).slice(11)

/** Days from `now`'s to `at`'s: 0 today, 1 tomorrow, -1 yesterday. */
function daysAway(at: number, now: number): number {
  const day = (ms: number) => {
    const d = new Date(ms)
    return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate())
  }
  return Math.round((day(at) - day(now)) / (24 * 3600_000))
}

/** "Thu 17 Dec", with the year when it is another one. */
export function dayWords(at: number, now: number): string {
  const d = new Date(at)
  const year = d.getFullYear() === new Date(now).getFullYear() ? '' : ` ${d.getFullYear()}`
  return `${SHORT_DAYS[weekday(d) - 1]} ${d.getDate()} ${MONTHS[d.getMonth()]}${year}`
}

/** In a sentence: "today at 18:40", "tomorrow at 09:00", "yesterday at 09:00", "Mon 21 Dec at 08:00". */
export function momentWords(at: number, now: number): string {
  const near = { 0: 'today', 1: 'tomorrow', [-1]: 'yesterday' }[daysAway(at, now)]
  return `${near ?? `on ${dayWords(at, now)}`} at ${clock(at)}`
}

/** On its own, short: "Today 09:00", "Tomorrow 02:00", "Fri 17:00" in the days to come, "Yesterday 09:00", else "Tue 15 Dec 09:00". */
export function momentLabel(at: number, now: number): string {
  const days = daysAway(at, now)
  const near = { 0: 'Today', 1: 'Tomorrow', [-1]: 'Yesterday' }[days]
  const day = near ?? (days > 1 && days < 7 ? SHORT_DAYS[weekday(new Date(at)) - 1] : dayWords(at, now))
  return `${day} ${clock(at)}`
}

/** A run's length: "4s", "14m", "1h 5m". */
export function runLength(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000))
  if (s < 60) return `${s}s`
  if (s < 3600) return `${Math.floor(s / 60)}m`
  return `${Math.floor(s / 3600)}h ${Math.floor((s % 3600) / 60)}m`
}
