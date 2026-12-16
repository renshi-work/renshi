import type { PermissionMode, ProviderId } from '../../../shared/core/agents'
import type { RoutineSchedule } from './schedule'

/** When the user hears of a run (an approval, a question and an error are always told). */
export type RoutineTell =
  /** A banner, and the session waits in the sidebar. */
  | 'always'
  /** The agent decides: with nothing to report, the session goes to Settled, no banner. */
  | 'finds'
  /** Only an approval, a question or an error; any other run goes to Settled. */
  | 'stuck'

/** A time that passed while Renshi was closed or the computer asleep: one run once it is back (however many were missed), or none. */
export type RoutineMissed = 'run' | 'skip'

/** Something a routine's runs may do without asking ("Allow for this routine"). */
export interface RoutineAllowance {
  /** The tool it is for, as agents name it: `Bash` for every agent's shell, `Edit` for every file edit, else the tool's own name. */
  tool: string
  /** What of it: the exact command, the file, the site. Unset: all of the tool (a connector's tool; every edit in the session's folder). */
  what?: string
}

/** What starts a run's session: the place and the agent. */
export interface RoutineSetup {
  /** A Project.path, or NO_PROJECT. */
  project: string
  /** A ProjectEnvironment.id. Unset: the project's default when it runs. */
  environment?: string
  /** A new branch in a separate copy for each run (git projects), or the project folder. */
  worktree?: boolean
  provider: ProviderId
  model?: string
  effort?: string
  fast?: boolean
  permissionMode: PermissionMode
  /** An AgentProfile id, or 'none'. */
  profile?: string
}

export const LONGEST_NAME = 80

/** A message Renshi sends by itself at its times, each time in a new session (GLOSSARY.md, Routine). */
export interface Routine extends RoutineSetup {
  id: string
  name: string
  message: string
  schedule: RoutineSchedule
  tell: RoutineTell
  missed: RoutineMissed
  allowed: RoutineAllowance[]
  /** Paused: until the user resumes it, or until `pausedUntil`. */
  paused?: true
  pausedUntil?: number
  createdAt: number
  updatedAt: number
}

/** What a routine is made from; the rest has a default. */
export type RoutineDraft = RoutineSetup & Pick<Routine, 'name' | 'message' | 'schedule'> & Partial<Pick<Routine, 'tell' | 'missed'>>

/** What the user, or an agent for them, can change; `environment: null` goes back to the project's default. */
export type RoutinePatch = Partial<Omit<RoutineDraft, 'environment'>> & { environment?: string | null }

export type RoutineRunState = 'running' | 'waiting' | 'done' | 'stopped' | 'failed' | 'missed'

/** One time a routine came due or was started (GLOSSARY.md, Run). */
export interface RoutineRun {
  id: string
  routineId: string
  /** The time it was planned for; the moment it was started, by hand. */
  due: number
  /** Unset: it never started (missed). */
  startedAt?: number
  endedAt?: number
  state: RoutineRunState
  by: 'schedule' | 'user' | 'agent'
  /** Started after its time, and why. */
  late?: 'closed' | 'asleep'
  /** `missed`: why it did not run. `busy`: the run before it was still going. */
  missed?: 'closed' | 'asleep' | 'busy'
  /** The agent said there was nothing to report. */
  quiet?: true
  /** The first line of the agent's last message. */
  result?: string
  /** `failed`: why, one line. */
  error?: string
  /** `waiting`: for what (one line), and since when. */
  waits?: { for: 'approval' | 'question'; text: string; since: number }
  /** Its session (which the user may have deleted since). */
  sessionId?: string
}

/** A routine as the window shows it. */
export interface RoutineState extends Routine {
  /** Its next planned run; none while paused without a date, or once its only run is over. */
  nextAt?: number
}

export interface RoutinesState {
  routines: RoutineState[]
  /** Every routine's runs, newest first. */
  runs: RoutineRun[]
}

export const NO_ROUTINES: RoutinesState = { routines: [], runs: [] }

/** A run whose session is still at it. */
export const runActive = (run: Pick<RoutineRun, 'state'>): boolean => run.state === 'running' || run.state === 'waiting'

/** A permission card that a routine tool raises (`PermissionRequest.input`): "Create this routine?" and its rows. */
export interface RoutineAsk {
  routineAsk: true
  /** "Create this routine?", "Change “Summarize new tickets”?". */
  title: string
  /** The button that accepts: "Create", "Change", "Delete". */
  confirm: string
  destructive?: true
  /** `before`: a change, shown before and after. */
  rows: { label: string; value: string; before?: string }[]
}

export const isRoutineAsk = (input: unknown): input is RoutineAsk => typeof input === 'object' && input !== null && 'routineAsk' in input && input.routineAsk === true

// ---- links ----------------------------------------------------------------------------------------------

/** A link to a routine in an agent's answer, drawn as its card (internal, never an OS protocol). */
const ROUTINE_LINK = 'renshi://routine/'
export const routineLink = (id: string): string => ROUTINE_LINK + encodeURIComponent(id)
/** The routine a link names, or null for any other link. */
export function routineOfLink(href: string | undefined): string | null {
  if (!href?.startsWith(ROUTINE_LINK)) return null
  const id = href.slice(ROUTINE_LINK.length).split(/[?#/]/)[0]
  try {
    return decodeURIComponent(id) || null
  } catch {
    return null
  }
}
