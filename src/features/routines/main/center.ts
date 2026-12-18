import { randomUUID } from 'node:crypto'
import { settleRefusal } from '../../../shared/chats'
import { errorMessage } from '../../../shared/core/errors'
import { NO_PROFILE_ID } from '../../../shared/core/no-profile'
import type { ChatMeta, SessionMeta } from '../../../shared/core/sessions'
import {
  clock,
  dayWords,
  lastMissed,
  LONGEST_NAME,
  momentWords,
  nextTime,
  runActive,
  scheduleProblem,
  type Routine,
  type RoutineDraft,
  type RoutinePatch,
  type RoutineRun,
  type RoutinesState
} from '../shared'
import { allowanceOf, sameAllowance, stableJson } from './allowances'
import type { RoutineCenter, RoutineCenterHost } from './host'
import { launchNote } from './launch-note'
import { errorLine, oneLine, resultLine, saysNothing } from './result-line'
import { readRoutines, tidyRuns, writeRoutines, type StoredRoutine } from './routines-file'

/**
 * The routines' main side: keeps them and their runs (`<userData>/routines.json`), looks at the time, starts each run's
 * session, follows its first turn to its end and tells the user as the routine says. A next time is never stored: a
 * routine keeps the moment up to which its times are dealt with (`since`), and its schedule says the rest. Sessions and
 * the computer are reached only through `RoutineCenterHost`.
 */

/** The longest wait between two looks: a timer does not count the time the computer sleeps. */
const LOOK = 30_000
/** A time found later than this was missed. */
const LATE = 2 * 60_000
const HOUR = 3600_000
const CLOSED = 'Renshi was closed before it finished'

const SETUP = ['worktree', 'provider', 'model', 'effort', 'fast', 'permissionMode', 'profile', 'tell', 'missed', 'schedule'] as const
/** What can go back to the default: an empty one is none. */
const CLEARABLE = ['model', 'effort', 'profile'] as const

const copy = <T>(value: T): T => structuredClone(value)

/** A routine without what only the center reads. */
function shown({ since: _since, ...routine }: StoredRoutine): Routine {
  return copy(routine)
}

/** The chat a run's message went to: the session's first. */
const runChat = (meta: SessionMeta | undefined): ChatMeta | undefined => meta && [...meta.chats].sort((a, b) => a.slot - b.slot)[0]

export function createRoutineCenter(host: RoutineCenterHost): RoutineCenter {
  let routines: StoredRoutine[] = []
  let runs: RoutineRun[] = []
  let going = false
  let listening = false
  let cancelTimer: (() => void) | undefined
  /** Up to here nothing could run: Renshi was not started yet, or had no window. A time missed later was slept through. */
  let closedUntil = 0
  let away = false
  /** Runs in the queue or whose session is being made. */
  const starting = new Set<string>()
  /** Runs whose agent was told what they are. */
  const noted = new Set<string>()
  /** Runs whose agent was seen at rest without a word of its turn's end, and since when. */
  const resting = new Map<string, number>()
  /** Sessions are made one after the other: git makes one worktree at a time. */
  let queue: Promise<unknown> = Promise.resolve()

  const find = (id: string) => routines.find((r) => r.id === id)
  function known(id: string): StoredRoutine {
    const routine = find(id)
    if (!routine) throw new Error('This routine does not exist any more.')
    return routine
  }
  const activeRun = (routineId: string) => runs.find((run) => run.routineId === routineId && runActive(run))

  // ---- the list --------------------------------------------------------------------------------------

  function state(): RoutinesState {
    return {
      routines: routines.map((r) => {
        const at = next(r)
        return { ...shown(r), ...(at !== undefined && { nextAt: at }) }
      }),
      runs: copy(runs)
    }
  }

  function changed() {
    runs = tidyRuns(runs)
    try {
      writeRoutines(host.file(), { routines, runs })
    } catch (err) {
      // A full disk must not stop the clock: the next change is written again.
      console.error('Could not save the routines:', err)
    }
    host.changed(state())
    plan()
  }

  /** Where a paused routine starts again: a time planned for that very minute runs. */
  const resumesFrom = (until: number) => until - 1

  function next(r: StoredRoutine): number | undefined {
    if (!r.paused) return nextTime(r.schedule, r.since)
    return r.pausedUntil === undefined ? undefined : nextTime(r.schedule, resumesFrom(r.pausedUntil))
  }

  // ---- saving one ------------------------------------------------------------------------------------

  /** `newTimes`: its schedule was just given, so a date has to be one to come. */
  function checkRoutine(r: Omit<RoutineDraft, 'tell' | 'missed'>, newTimes: boolean) {
    if (!r.name) throw new Error('Give the routine a name.')
    if (r.name.length > LONGEST_NAME) throw new Error(`A routine's name has ${LONGEST_NAME} characters at most.`)
    if (!r.message) throw new Error('Write the message the routine sends.')
    const problem = scheduleProblem(r.schedule)
    if (problem) throw new Error(problem)
    if (newTimes && nextTime(r.schedule, host.now()) === undefined) throw new Error('That date and time has passed: choose one to come.')
    const refused = host.problem({ project: r.project })
    if (refused) throw new Error(refused)
  }

  const cleanName = (name: string) => name.replace(/\s+/g, ' ').trim()

  /** `routine` with the patch on it. A field given as undefined is one that was not given. */
  function merge<T extends RoutineDraft>(routine: T, patch: RoutinePatch): T {
    const merged = copy(routine)
    if (patch.name !== undefined) merged.name = cleanName(patch.name)
    if (patch.message !== undefined) merged.message = patch.message.trim()
    if (patch.project !== undefined && patch.project !== routine.project) {
      merged.project = patch.project
      // Environments are each project's own.
      delete merged.environment
    }
    if (patch.environment !== undefined) {
      if (patch.environment) merged.environment = patch.environment
      else delete merged.environment
    }
    if (patch.provider !== undefined && patch.provider !== routine.provider) {
      // So are an agent's models.
      for (const key of ['model', 'effort', 'fast'] as const) delete merged[key]
    }
    const given = Object.fromEntries(SETUP.flatMap((key) => (patch[key] === undefined ? [] : [[key, copy(patch[key])]])))
    Object.assign(merged, given)
    for (const key of CLEARABLE) if (!merged[key]) delete merged[key]
    return merged
  }

  /** A draft as it is saved: only the fields a routine has, tidied. */
  function fromDraft(draft: RoutineDraft): RoutineDraft & Pick<Routine, 'tell' | 'missed'> {
    const { name, message, schedule, project, provider, permissionMode } = draft
    return merge({ name, message, schedule, project, provider, permissionMode, tell: 'always' as const, missed: 'run' as const }, draft)
  }

  function check(draft: RoutineDraft) {
    checkRoutine(fromDraft(draft), true)
  }

  function add(draft: RoutineDraft, by: 'user' | 'agent', extra: Partial<Routine> = {}): Routine {
    const now = host.now()
    const routine: StoredRoutine = { ...fromDraft(draft), id: randomUUID(), allowed: [], ...extra, createdAt: now, updatedAt: now, since: now }
    routines.push(routine)
    host.track('routine_created', { by, kind: routine.schedule.kind, tell: routine.tell })
    changed()
    return shown(routine)
  }

  function create(draft: RoutineDraft, by: 'user' | 'agent'): Routine {
    check(draft)
    return add(draft, by)
  }

  const sameJson = (a: unknown, b: unknown) => stableJson(a) === stableJson(b)

  function patched(id: string, patch: RoutinePatch): Routine {
    const routine = known(id)
    const merged = merge(shown(routine), patch)
    checkRoutine(merged, !sameJson(merged.schedule, routine.schedule))
    return merged
  }

  function change(id: string, patch: RoutinePatch): Routine {
    const routine = known(id)
    const merged = patched(id, patch)
    if (sameJson(merged, shown(routine))) return merged
    const now = host.now()
    // Other times: those of the new schedule that went by are not its own.
    const since = sameJson(merged.schedule, routine.schedule) ? routine.since : now
    const saved: StoredRoutine = { ...merged, updatedAt: now, since }
    routines = routines.map((r) => (r === routine ? saved : r))
    changed()
    return shown(saved)
  }

  function duplicate(id: string): Routine {
    const routine = known(id)
    const taken = new Set(routines.map((r) => r.name))
    // The copy of "X 2" is "X 3", but a name of its own that ends with a number keeps it.
    const numbered = /^(.+) \d+$/.exec(routine.name)?.[1]
    const base = numbered && taken.has(numbered) ? numbered : routine.name
    const name = (n: number) => `${base.slice(0, LONGEST_NAME - ` ${n}`.length).trimEnd()} ${n}`
    let n = 2
    while (taken.has(name(n))) n++
    return add({ ...shown(routine), name: name(n) }, 'user', { paused: true })
  }

  function remove(gone: StoredRoutine[]) {
    if (!gone.length) return
    const ids = new Set(gone.map((r) => r.id))
    routines = routines.filter((r) => !ids.has(r.id))
    runs = runs.filter((run) => !ids.has(run.routineId))
    for (const _ of gone) host.track('routine_deleted', {})
    changed()
  }

  function pause(id: string, until?: number): Routine {
    const routine = known(id)
    if (until !== undefined && !(until > host.now())) throw new Error('That date and time has passed: choose one to come.')
    routine.paused = true
    if (until === undefined) delete routine.pausedUntil
    else routine.pausedUntil = until
    changed()
    return shown(routine)
  }

  function resume(id: string): Routine {
    const routine = known(id)
    if (routine.paused) {
      delete routine.paused
      delete routine.pausedUntil
      // What went by while it was paused was not to run.
      routine.since = host.now()
      changed()
    }
    return shown(routine)
  }

  // ---- the clock -------------------------------------------------------------------------------------

  /** Sets the timer to the next time there is something to do. */
  function plan() {
    cancelTimer?.()
    cancelTimer = undefined
    if (!going) return
    const times = routines.flatMap((r) => (r.paused ? r.pausedUntil : next(r)) ?? [])
    if (runs.some(runActive)) times.push(host.now() + LOOK)
    if (!times.length) return
    // With no window to start a session in, a time that came stays due: no need to look for it in a loop.
    const wait = host.ready() ? Math.min(...times) - host.now() : LOOK
    cancelTimer = host.setTimeout(look, Math.min(LOOK, Math.max(1, wait)))
  }

  /** Deals with every time that came. */
  function look() {
    if (!going) return
    const now = host.now()
    const ready = host.ready()
    if (ready && away) closedUntil = now
    away = !ready
    if (ready) followUp(now)
    let news = false
    for (const r of routines) {
      // The computer's clock was set back: without this, nothing would run until it is there again.
      if (r.since > now + HOUR) {
        r.since = now
        news = true
      }
      if (r.paused && r.pausedUntil !== undefined && r.pausedUntil <= now) {
        r.since = resumesFrom(r.pausedUntil)
        delete r.paused
        delete r.pausedUntil
        news = true
      }
      if (ready && !r.paused && came(r, now)) news = true
    }
    if (news) changed()
    else plan()
  }

  /**
   * A run whose agent is at rest is over, even when nobody said so (its process ended before its turn began): left
   * going, it would hold back every later run. Given the time of a look, as the end is usually told a moment later.
   */
  function followUp(now: number) {
    for (const run of runs.filter((r) => runActive(r) && !starting.has(r.id))) {
      const session = run.sessionId ? host.session(run.sessionId) : undefined
      const since = resting.get(run.id) ?? now
      if (atWork(session?.meta)) resting.delete(run.id)
      else if (now - since < LOOK) resting.set(run.id, since)
      else {
        resting.delete(run.id)
        if (session && run.sessionId) finished(run, run.sessionId)
        else {
          end(run, 'stopped')
          changed()
        }
      }
    }
  }

  const why = (at: number) => (at <= closedUntil ? 'closed' : 'asleep')

  /** One routine's times since the last look: a run, a missed one, or nothing. */
  function came(r: StoredRoutine, now: number): boolean {
    const last = lastMissed(r.schedule, r.since, now)
    if (!last) return false
    const { at, several } = last
    const late = now - at > LATE
    if (activeRun(r.id)) {
      missed(r, at, 'busy')
    } else if (!late) {
      // Back just in time for this one: those before it were missed all the same.
      const before = several && r.missed === 'skip' ? lastMissed(r.schedule, r.since, at - 1) : undefined
      if (before) missed(r, before.at, why(before.at))
      void launch(r, { due: at, by: 'schedule' }).catch(() => {})
    } else if (r.missed === 'run') {
      void launch(r, { due: at, by: 'schedule', late: why(at) }).catch(() => {})
    } else {
      missed(r, at, why(at))
    }
    r.since = late ? now : at
    return true
  }

  function missed(r: StoredRoutine, due: number, reason: NonNullable<RoutineRun['missed']>) {
    // A run that waits for days misses many times: one line says it, with the last.
    const last = runs.find((run) => run.routineId === r.id)
    if (reason === 'busy' && last?.missed === 'busy') {
      last.due = due
      return
    }
    runs = tidyRuns([{ id: randomUUID(), routineId: r.id, due, state: 'missed', by: 'schedule', missed: reason }, ...runs])
    host.track('routine_run', { by: 'schedule', outcome: 'missed', late: false, quiet: false })
  }

  // ---- a run's start ---------------------------------------------------------------------------------

  /** Puts a run in the queue; resolves once its session exists, rejects when it cannot be made. */
  function launch(r: StoredRoutine, about: Pick<RoutineRun, 'due' | 'by' | 'late'>): Promise<RoutineRun> {
    const run: RoutineRun = { id: randomUUID(), routineId: r.id, startedAt: host.now(), state: 'running', ...about }
    runs = tidyRuns([run, ...runs])
    starting.add(run.id)
    const started = queue.then(() => begin(run)).finally(() => starting.delete(run.id))
    queue = started.catch(() => {})
    return started
  }

  async function begin(run: RoutineRun): Promise<RoutineRun> {
    const routine = find(run.routineId)
    if (!going || !routine) throw new Error('This routine was deleted before it started.')
    run.startedAt = host.now()
    let sessionId: string
    try {
      sessionId = await host.start(shown(routine), copy(run))
    } catch (err) {
      const error = errorLine(errorMessage(err))
      if (going && find(run.routineId) && runActive(run)) {
        end(run, 'failed', { error })
        changed()
        // Whoever started it by hand is told by the error itself.
        if (run.by === 'schedule') tellFailed(run)
      }
      throw new Error(error, { cause: err })
    }
    // Its first turn may be over already: what it came to stands.
    if (!going || !find(run.routineId)) return copy(run)
    run.sessionId = sessionId
    changed()
    settleEarlier(run)
    return copy(run)
  }

  /** Earlier runs the user has read, and that nothing goes on in, leave the sidebar's list. */
  function settleEarlier(run: RoutineRun) {
    const earlier = new Set(runs.flatMap((r) => (r.routineId === run.routineId && r.sessionId && r.sessionId !== run.sessionId ? [r.sessionId] : [])))
    for (const id of earlier) {
      const session = host.session(id)
      if (!session || session.onScreen) continue
      const { meta } = session
      if (meta.settledAt || settleRefusal(meta) || meta.chats.some((c) => !c.closedAt && c.unread)) continue
      host.settle(id)
    }
  }

  async function run(id: string, by: 'user' | 'agent'): Promise<RoutineRun> {
    const routine = known(id)
    if (activeRun(id)) throw new Error('It is already running.')
    if (!host.ready()) throw new Error('Open Renshi’s window to run a routine.')
    const started = launch(routine, { due: host.now(), by })
    changed()
    return started
  }

  // ---- a run's end -----------------------------------------------------------------------------------

  function end(run: RoutineRun, outcome: 'done' | 'stopped' | 'failed', more: Pick<RoutineRun, 'result' | 'error' | 'quiet'> = {}) {
    // Ended before, and its agent began again by itself.
    const again = !runActive(run)
    for (const key of ['waits', 'result', 'error', 'quiet'] as const) delete run[key]
    Object.assign(run, { state: outcome, endedAt: host.now() }, more)
    if (!again) host.track('routine_run', { by: run.by, outcome, late: !!run.late, quiet: !!run.quiet, session_id: run.sessionId })
  }

  function banner(run: RoutineRun, body: string) {
    const name = find(run.routineId)?.name
    if (name && !(run.sessionId && host.watching(run.sessionId))) host.banner(name, body, run.sessionId)
  }

  function tellFailed(run: RoutineRun) {
    banner(run, `Failed: ${run.error}`)
    host.sound('finish')
  }

  /** Runs that were going when Renshi, or its window, closed. */
  function cutOff(cut: RoutineRun[]) {
    if (!cut.length) return
    for (const run of cut) end(run, 'failed', { error: CLOSED })
    changed()
    // Their sessions are not read yet when Renshi starts: the banner is all there is to tell.
    for (const run of cut) banner(run, `Failed: ${CLOSED}`)
  }

  /** "6 new tickets. Ran at 11:42: Renshi was closed at 09:00". */
  function finishedWords(run: RoutineRun): string {
    const result = run.result ?? 'Finished'
    if (!run.late || run.startedAt === undefined) return result
    const now = host.now()
    const planned = dayWords(run.due, now) === dayWords(now, now) ? `at ${clock(run.due)}` : momentWords(run.due, now)
    return `${result}${/[.!?…]$/.test(result) ? '' : '.'} Ran at ${clock(run.startedAt)}: ${run.late === 'closed' ? 'Renshi was closed' : 'the computer was asleep'} ${planned}`
  }

  function finished(run: RoutineRun, sessionId: string) {
    const routine = known(run.routineId)
    const { state: outcome, text } = host.outcome(sessionId)
    if (outcome === 'failed') {
      end(run, 'failed', { error: errorLine(text ?? '') })
      changed()
      return tellFailed(run)
    }
    const { onScreen, background } = host.session(sessionId) ?? {}
    const result = resultLine(text)
    const quiet = outcome === 'done' && routine.tell !== 'always' && saysNothing(result)
    end(run, outcome, { ...(result && { result }), ...(quiet && { quiet }) })
    changed()
    // The user stopped it: they know.
    if (outcome === 'stopped') return
    if (!quiet && routine.tell !== 'stuck') {
      banner(run, finishedWords(run))
      host.sound('finish')
    } else if (!onScreen) {
      host.markRead(sessionId)
      // With work still going its agent may begin again, and ask: out of the list nobody would see it.
      if (!background) host.settle(sessionId)
    }
  }

  // ---- what sessions ask -----------------------------------------------------------------------------

  /** The run whose first turn this session is at. Its first message goes out before `host.start` gives the session's id: its meta names the run. */
  function runOf(sessionId: string): RoutineRun | undefined {
    const bySession = runs.find((run) => run.sessionId === sessionId && runActive(run))
    if (bySession) return bySession
    const id = host.session(sessionId)?.meta.routine?.run
    const run = id ? runs.find((r) => r.id === id && !r.sessionId && runActive(r)) : undefined
    if (run) run.sessionId = sessionId
    return run
  }

  /**
   * The run whose agent goes on in this session: at its first turn, or begun again by itself when its background work
   * ended. Once the user wrote there, what goes on is theirs.
   */
  function goingOn(sessionId: string): RoutineRun | undefined {
    const active = runOf(sessionId)
    if (active) return active
    const run = runs.find((r) => r.sessionId === sessionId && r.state === 'done')
    return run && host.session(sessionId) && !host.outcome(sessionId).followed ? run : undefined
  }

  function routineOf(sessionId: string): { routine: StoredRoutine; cwd: string } | undefined {
    const meta = host.session(sessionId)?.meta
    const routine = meta?.routine && find(meta.routine.id)
    return routine && { routine, cwd: meta.cwd }
  }

  function notify(sessionId: string, kind: 'finish' | 'approval', text: string): boolean {
    const run = goingOn(sessionId)
    if (!run) return false
    // Renshi is quitting, which ends every turn: the next start says what became of the run.
    if (!going) return true
    const chat = runChat(host.session(sessionId)?.meta)
    // Another chat the user opened in the session: its news is an ordinary one.
    if (kind === 'finish' && chat?.status === 'running') return false
    if (kind === 'approval' && chat && !chat.waiting && host.session(sessionId)?.meta.chats.some((c) => c.waiting)) return false
    if (kind === 'finish') {
      finished(run, sessionId)
      return true
    }
    const words = oneLine(text)
    run.waits = { for: chat?.waitingFor ?? 'approval', text: words, since: run.waits?.since ?? host.now() }
    run.state = 'waiting'
    delete run.endedAt
    changed()
    banner(run, `Waits for you: ${words}`)
    host.sound('approval')
    return true
  }

  /** A session of `meta` is at its run's first turn. */
  const atWork = (meta: SessionMeta | undefined) => {
    const chat = runChat(meta)
    return !!chat && (chat.status === 'running' || !!chat.waiting)
  }

  return {
    start() {
      if (going) return
      going = true
      const now = host.now()
      closedUntil = now
      ;({ routines, runs } = readRoutines(host.file(), now))
      cutOff(runs.filter(runActive))
      if (!listening) host.onResume(look)
      listening = true
      look()
    },
    stop() {
      going = false
      cancelTimer?.()
      cancelTimer = undefined
    },
    sessionsReady() {
      if (!going) return
      const cut = runs.filter((run) => runActive(run) && !starting.has(run.id) && !atWork(run.sessionId ? host.session(run.sessionId)?.meta : undefined))
      cutOff(cut)
      look()
    },
    state,
    get(id) {
      const routine = find(id)
      return routine && shown(routine)
    },
    runsOf: (id) => copy(runs.filter((run) => run.routineId === id)),
    nextAt(id) {
      const routine = find(id)
      return routine && next(routine)
    },
    running(sessionId) {
      const run = goingOn(sessionId)
      const routine = run && find(run.routineId)
      return routine && shown(routine)
    },
    check,
    create,
    patched,
    change,
    duplicate,
    delete: (id) => remove([known(id)]),
    pause,
    resume,
    run,
    disallow(id, allowance) {
      const routine = known(id)
      const left = routine.allowed.filter((a) => !sameAllowance(a, allowance))
      if (left.length === routine.allowed.length) return
      routine.allowed = left
      changed()
    },
    forgetProject: (project) => remove(routines.filter((r) => r.project === project)),
    waiting: () => routines.some((r) => next(r) !== undefined) || runs.some(runActive),

    note(sessionId) {
      const run = runOf(sessionId)
      const routine = run && find(run.routineId)
      if (!routine || noted.has(run.id)) return undefined
      noted.add(run.id)
      return launchNote({
        routine,
        run,
        last: runs.find((r) => r.routineId === routine.id && r.id !== run.id && r.startedAt !== undefined),
        tools: runChat(host.session(sessionId)?.meta)?.profile !== NO_PROFILE_ID,
        now: host.now()
      })
    },
    allowance(sessionId, toolName, input) {
      const of = routineOf(sessionId)
      if (!of) return undefined
      const asked = allowanceOf(toolName, input, of.cwd)
      if (!asked) return 'never'
      return of.routine.allowed.some((a) => sameAllowance(a, asked)) ? 'given' : 'possible'
    },
    allow(sessionId, toolName, input) {
      const of = routineOf(sessionId)
      const allowance = of && allowanceOf(toolName, input, of.cwd)
      if (!allowance || of.routine.allowed.some((a) => sameAllowance(a, allowance))) return
      of.routine.allowed.push(allowance)
      changed()
    },
    notify,
    sessionChanged(meta) {
      if (!going) return
      const run = runs.find((r) => r.sessionId === meta.id && r.state === 'waiting')
      if (!run?.waits) return
      const waiting = meta.chats.find((c) => !c.closedAt && c.waiting)
      if (!waiting) {
        run.state = 'running'
        delete run.waits
      } else if (waiting.waitingFor && waiting.waitingFor !== run.waits.for) {
        run.waits.for = waiting.waitingFor
      } else return
      changed()
    },
    sessionDeleted(sessionId) {
      const run = going && runs.find((r) => r.sessionId === sessionId && runActive(r))
      if (!run) return
      end(run, 'stopped')
      changed()
    }
  }
}
