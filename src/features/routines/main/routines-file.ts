import { isRecord, readJson, writeJsonAtomic } from '../../../main/platform'
import { runActive, scheduleProblem, type Routine, type RoutineAllowance, type RoutineRun, type RoutineSchedule } from '../shared'

/** A routine as the file keeps it. */
export interface StoredRoutine extends Routine {
  /** Its times up to this moment are dealt with: run, missed or not its own any more. */
  since: number
}

export interface RoutinesFile {
  routines: StoredRoutine[]
  runs: RoutineRun[]
}

/** At most this many runs of one routine are kept, the newest. */
const RUNS_KEPT = 100

const text = (v: unknown): v is string => typeof v === 'string' && !!v
const optional = (v: unknown, type: 'string' | 'number' | 'boolean') => v === undefined || typeof v === type
const oneOf = <T extends string>(v: unknown, values: Record<T, true>): v is T => typeof v === 'string' && Object.hasOwn(values, v)

const PROVIDERS: Record<Routine['provider'], true> = { claude: true, codex: true, copilot: true, deepseek: true }
const MODES: Record<Routine['permissionMode'], true> = { ask: true, acceptEdits: true, auto: true, bypass: true }
const TELLS: Record<Routine['tell'], true> = { always: true, finds: true, stuck: true }
const KINDS: Record<RoutineSchedule['kind'], true> = { once: true, hourly: true, daily: true, weekdays: true, weekly: true, monthly: true }
const STATES: Record<RoutineRun['state'], true> = { running: true, waiting: true, done: true, stopped: true, failed: true, missed: true }

function isSchedule(v: unknown): v is RoutineSchedule {
  if (!isRecord(v) || !oneOf(v.kind, KINDS)) return false
  if (v.kind === 'once' && typeof v.at !== 'string') return false
  if (v.kind === 'weekly' && !Array.isArray(v.days)) return false
  return scheduleProblem(v as RoutineSchedule) === undefined
}

const isAllowance = (v: unknown): v is RoutineAllowance => isRecord(v) && text(v.tool) && optional(v.what, 'string')

/** A routine of the file, or undefined when it cannot run as it is. */
function readRoutine(v: unknown, now: number): StoredRoutine | undefined {
  if (!isRecord(v) || !text(v.id) || !text(v.name) || !text(v.message) || !text(v.project) || !isSchedule(v.schedule)) return undefined
  if (!oneOf(v.provider, PROVIDERS) || !oneOf(v.permissionMode, MODES)) return undefined
  if (!optional(v.environment, 'string') || !optional(v.model, 'string') || !optional(v.effort, 'string') || !optional(v.profile, 'string')) return undefined
  if (!optional(v.worktree, 'boolean') || !optional(v.fast, 'boolean')) return undefined
  const { paused, pausedUntil, ...rest } = v
  const when = (at: unknown) => (typeof at === 'number' && Number.isFinite(at) ? at : now)
  return {
    ...(rest as unknown as StoredRoutine),
    tell: oneOf(v.tell, TELLS) ? v.tell : 'always',
    missed: v.missed === 'skip' ? 'skip' : 'run',
    allowed: Array.isArray(v.allowed) ? v.allowed.filter(isAllowance) : [],
    ...(paused === true && { paused, ...(typeof pausedUntil === 'number' && { pausedUntil }) }),
    createdAt: when(v.createdAt),
    updatedAt: when(v.updatedAt),
    since: when(v.since)
  }
}

function isRun(v: unknown): v is RoutineRun {
  if (!isRecord(v) || !text(v.id) || !text(v.routineId) || typeof v.due !== 'number' || !oneOf(v.state, STATES) || !text(v.by)) return false
  if (!optional(v.startedAt, 'number') || !optional(v.endedAt, 'number')) return false
  return optional(v.result, 'string') && optional(v.error, 'string') && optional(v.sessionId, 'string') && (v.waits === undefined || isRecord(v.waits))
}

/** Reads `routines.json`: an entry that cannot be read is left out, the rest stays. */
export function readRoutines(file: string, now: number): RoutinesFile {
  const guard = (v: unknown) => isRecord(v) && (v.routines === undefined || Array.isArray(v.routines)) && (v.runs === undefined || Array.isArray(v.runs))
  const stored = readJson<{ routines?: unknown[]; runs?: unknown[] }>(file, { fallback: {}, guard })
  const routines = (stored.routines ?? []).flatMap((r) => readRoutine(r, now) ?? [])
  const known = new Set(routines.map((r) => r.id))
  return { routines, runs: tidyRuns((stored.runs ?? []).filter(isRun).filter((run) => known.has(run.routineId))) }
}

export const writeRoutines = (file: string, { routines, runs }: RoutinesFile): void => writeJsonAtomic(file, { version: 1, routines, runs })

const runTime = (run: RoutineRun) => run.startedAt ?? run.due

/** Newest first, the last ones of each routine; one still going always stays. */
export function tidyRuns(runs: RoutineRun[]): RoutineRun[] {
  const kept = new Map<string, number>()
  return [...runs]
    .sort((a, b) => runTime(b) - runTime(a))
    .filter((run) => {
      const count = (kept.get(run.routineId) ?? 0) + 1
      kept.set(run.routineId, count)
      return count <= RUNS_KEPT || runActive(run)
    })
}
