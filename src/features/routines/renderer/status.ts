import { sessionStatus } from '../../../shared/chats'
import type { SessionMeta } from '../../../shared/core/sessions'
import { clock, dayWords, momentLabel, momentWords, runActive, type RoutineRun, type RoutineState } from '../shared'

/** What the Routines screen says of a routine: its place in the list, its status, its head line, its banner (pure). */

export type RoutineStatus =
  | { kind: 'waiting' }
  | { kind: 'running' }
  | { kind: 'paused' }
  /** Once, and over. */
  | { kind: 'done' }
  | { kind: 'next'; at: number }
  | { kind: 'none' }

/** `runs`: the routine's. */
export function routineStatus(routine: RoutineState, runs: RoutineRun[]): RoutineStatus {
  if (runs.some((r) => r.state === 'waiting')) return { kind: 'waiting' }
  if (runs.some((r) => r.state === 'running')) return { kind: 'running' }
  if (routine.paused) return { kind: 'paused' }
  if (routine.nextAt !== undefined) return { kind: 'next', at: routine.nextAt }
  return { kind: routine.schedule.kind === 'once' ? 'done' : 'none' }
}

/** A "Once" routine whose time is over: no switch, nothing left to miss. */
export const isOver = (routine: RoutineState): boolean => routine.schedule.kind === 'once' && !routine.paused && routine.nextAt === undefined

/** The status in the list's corner: "Fri 09:00", "Running", "Waits for you", "Paused", "Done". */
export function statusLabel(status: RoutineStatus, now: number): string {
  switch (status.kind) {
    case 'waiting':
      return 'Waits for you'
    case 'running':
      return 'Running'
    case 'paused':
      return 'Paused'
    case 'done':
      return 'Done'
    case 'next':
      return momentLabel(status.at, now)
    case 'none':
      return ''
  }
}

/** Each routine's runs, newest first as main sends them. */
export function runsByRoutine(runs: RoutineRun[]): Map<string, RoutineRun[]> {
  const by = new Map<string, RoutineRun[]>()
  for (const run of runs) {
    const list = by.get(run.routineId)
    if (list) list.push(run)
    else by.set(run.routineId, [run])
  }
  return by
}

/**
 * The list's groups: those with a run to come or going, the ones that wait for the user first, then by their next
 * time; "Paused"; and "Done", those of one date that passed.
 */
export function routineGroups(routines: RoutineState[], runs: Map<string, RoutineRun[]>): { planned: RoutineState[]; paused: RoutineState[]; done: RoutineState[] } {
  const keyed = routines.map((routine) => {
    const own = runs.get(routine.id) ?? []
    const active = own.find(runActive)
    return {
      routine,
      waits: active?.state === 'waiting',
      // Its only run is at work: it was due already.
      at: routine.nextAt ?? active?.due ?? Infinity,
      done: isOver(routine) && !active
    }
  })
  const byName = (a: RoutineState, b: RoutineState) => a.name.localeCompare(b.name)
  const group = (of: (k: (typeof keyed)[number]) => boolean) => keyed.filter(of).map((k) => k.routine).sort(byName)
  return {
    planned: keyed
      .filter((k) => !k.routine.paused && !k.done)
      .sort((a, b) => Number(b.waits) - Number(a.waits) || (a.at === b.at ? 0 : a.at - b.at) || byName(a.routine, b.routine))
      .map((k) => k.routine),
    paused: group((k) => !!k.routine.paused),
    done: group((k) => k.done)
  }
}

/** The sessions of routines' runs that ended and were not looked at since. */
export const unreadSessions = (sessions: SessionMeta[]): Set<string> =>
  new Set(sessions.filter((s) => s.routine && sessionStatus(s).unread).map((s) => s.id))

/** A run that ended and that the user has not read. */
export const runUnread = (run: RoutineRun, unread: ReadonlySet<string>): boolean => !runActive(run) && !!run.sessionId && unread.has(run.sessionId)

/** What the sidebar's button says: the runs that wait for the user, and those not read yet. */
export function barNews(runs: RoutineRun[], unread: ReadonlySet<string>): { waiting: number; unread: number; label: string } {
  const waiting = runs.filter((r) => r.state === 'waiting').length
  const fresh = runs.filter((r) => runUnread(r, unread)).length
  const label = [
    'Routines',
    waiting > 0 && `${waiting} ${waiting === 1 ? 'run waits' : 'runs wait'} for you`,
    fresh > 0 && `${fresh} ${fresh === 1 ? 'run' : 'runs'} not read yet`
  ]
  return { waiting, unread: fresh, label: label.filter(Boolean).join(', ') }
}

/** "Mon 4 Jan 2027" for a day's start, "Mon 4 Jan 2027 at 14:00", "14:00" today. */
export function pauseEndWords(at: number, now: number, day = dayWords(at, now)): string {
  if (dayWords(at, now) === dayWords(now, now)) return clock(at)
  return clock(at) === '00:00' ? day : `${day} at ${clock(at)}`
}

/** The page's first line. `muted`: nothing will run by itself. */
export function headLine(routine: RoutineState, runs: RoutineRun[], now: number): { text: string; muted?: true } {
  const status = routineStatus(routine, runs)
  if (status.kind === 'running') return { text: 'Running now' }
  if (routine.paused) {
    return { text: routine.pausedUntil === undefined ? 'Paused. No run is planned.' : `Paused until ${pauseEndWords(routine.pausedUntil, now)}`, muted: true }
  }
  // On its own, not in a sentence: "Next run Mon 21 Dec at 08:00".
  if (routine.nextAt !== undefined) return { text: `Next run ${momentWords(routine.nextAt, now).replace(/^on /, '')}` }
  if (status.kind === 'waiting') return { text: 'Waits for you' }
  const last = runs[0]
  if (routine.schedule.kind !== 'once' || !last) return { text: 'No run is planned.', muted: true }
  if (last.startedAt === undefined) return { text: `Missed. It was planned ${momentWords(last.due, now)}` }
  return { text: `Done. It ran ${momentWords(last.startedAt, now)}` }
}

/** What the page says above the message: a run that waits for the user, or the last one that failed. */
export function pageBanner(runs: RoutineRun[]): { kind: 'waiting' | 'failed'; run: RoutineRun } | undefined {
  const waiting = runs.find((r) => r.state === 'waiting')
  if (waiting) return { kind: 'waiting', run: waiting }
  // A time missed since does not say that the failure is over.
  const last = runs.find((r) => r.state !== 'missed')
  return last?.state === 'failed' ? { kind: 'failed', run: last } : undefined
}

/** "02:04", or "yesterday at 23:10" when it began another day. */
export function sinceWords(at: number, now: number): string {
  return dayWords(at, now) === dayWords(now, now) ? clock(at) : momentWords(at, now).replace(/^on /, '')
}

/** A line as a sentence, with its full stop. */
export const sentence = (text: string): string => (/[.!?…]$/.test(text) ? text : `${text}.`)

/** The Delete dialog's words; `sessions`: how many sessions it started are still there. */
export function deleteWords(sessions: number): string {
  if (!sessions) return 'It will not run again.'
  return `It will not run again. ${sessions === 1 ? 'The session it started stays where it is.' : `The ${sessions} sessions it started stay where they are.`}`
}
