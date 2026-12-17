import type { SessionMeta } from '../../../shared/core/sessions'
import type { Routine, RoutineAllowance, RoutineDraft, RoutinePatch, RoutineRun, RoutinesState } from '../shared'

/** How a run's first turn ended, read off its chat. */
export interface RunOutcome {
  state: 'done' | 'stopped' | 'failed'
  /** The agent's last message (`done`), or the error's text (`failed`). */
  text?: string
  /** The user wrote since: what goes on in the session is theirs. */
  followed?: true
}

/** A run's session as the center looks at it. */
export interface RunSession {
  meta: SessionMeta
  /** It is the one on screen, in a focused window. */
  onScreen: boolean
  /** The run's agent left work going in the background: it may begin again by itself. */
  background?: boolean
}

/** What the routines need of the app (src/main/index.ts implements it over the session manager). */
export interface RoutineCenterHost {
  /** `<userData>/routines.json`. */
  file(): string
  /** Sessions can be started (the window's session manager is there). */
  ready(): boolean
  /**
   * Starts a run's session: its place and agent, named after the routine, its message sent, `SessionMeta.routine` set.
   * Resolves with its id once it exists; rejects when it cannot be made (project gone, git's refusal).
   */
  start(routine: Routine, run: RoutineRun): Promise<string>
  /** A session, or undefined once it is deleted. */
  session(id: string): RunSession | undefined
  /** How a run's agent ended: its turns up to the user's next message (it begins again by itself when its background work ends). */
  outcome(sessionId: string): RunOutcome
  /** Marks a session read; settles it (never throws: one that cannot be settled stays). */
  markRead(sessionId: string): void
  settle(sessionId: string): void
  /** The computer's banner, whose click opens the session. */
  banner(title: string, body: string, sessionId?: string): void
  /** The sound of a run that ended or waits, if the user's settings have one. */
  sound(kind: 'finish' | 'approval'): void
  /** The session is really on screen in front of the user: no banner. */
  watching(sessionId: string): boolean
  /** Why a routine cannot use this project, in words; undefined when it can. Checked when one is saved. */
  problem(setup: Pick<Routine, 'project'>): string | undefined
  /** The computer is back from sleep. */
  onResume(listener: () => void): void
  changed(state: RoutinesState): void
  track(event: string, properties?: Record<string, string | number | boolean | undefined>): void
  now(): number
  /** Electron's and Node's timers, or a test's. Returns what cancels it. */
  setTimeout(fn: () => void, ms: number): () => void
}

/** What core's sessions ask of the routines: for a session of no run, the empty answer. */
export interface RunSessions {
  /** Told with a run's first message, once: that nobody typed it, its last run, how to end. */
  note(sessionId: string): string | undefined
  /**
   * Only for a request that could be allowed for good (`canAlwaysAllow`): the user allowed it for the routine (`given`,
   * the agent is not asked), could (`possible`), or nothing narrow enough could be kept (`never`).
   */
  allowance(sessionId: string, toolName: string, input: unknown): 'given' | 'possible' | 'never' | undefined
  /** "Allow for this routine". */
  allow(sessionId: string, toolName: string, input: unknown): void
  /** A chat's turn ended or it waits for the user. True: the routine told the user its own way, the ordinary banner and sound stay out. */
  notify(sessionId: string, kind: 'finish' | 'approval', text: string): boolean
  /** A session's meta changed (a wait is over, it is read). */
  sessionChanged(meta: SessionMeta): void
  sessionDeleted(sessionId: string): void
}

export interface RoutineCenter extends RunSessions {
  /** Reads the file and starts looking at the time; runs that were going when Renshi stopped are failed ones. */
  start(): void
  stop(): void
  /** The window's sessions are there (again): what came due meanwhile is dealt with now. */
  sessionsReady(): void
  state(): RoutinesState
  get(id: string): Routine | undefined
  /** Newest first. */
  runsOf(id: string): RoutineRun[]
  nextAt(id: string): number | undefined
  /** The routine whose run this session is, until the user writes there; undefined afterwards and for any other session. */
  running(sessionId: string): Routine | undefined
  /** Throws in plain words when the draft cannot be used. */
  check(draft: RoutineDraft): void
  create(draft: RoutineDraft, by: 'user' | 'agent'): Routine
  /** The routine as `patch` would leave it, checked, not saved. */
  patched(id: string, patch: RoutinePatch): Routine
  change(id: string, patch: RoutinePatch): Routine
  duplicate(id: string): Routine
  delete(id: string): void
  /** `until`: it resumes by itself then. */
  pause(id: string, until?: number): Routine
  resume(id: string): Routine
  run(id: string, by: 'user' | 'agent'): Promise<RoutineRun>
  disallow(id: string, allowance: RoutineAllowance): void
  /** The project is removed from Renshi: its routines go with its sessions. */
  forgetProject(project: string): void
  /** A routine has a run to come, or one that goes: closing the window leaves Renshi running. */
  waiting(): boolean
}
