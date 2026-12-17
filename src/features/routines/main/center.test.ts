import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ChatMeta, SessionMeta } from '../../../shared/core/sessions'
import type { Routine, RoutineDraft, RoutineRun, RoutinesState } from '../shared'
import { createRoutineCenter } from './center'
import type { RoutineCenter, RunOutcome } from './host'

const MINUTE = 60_000
const HOUR = 60 * MINUTE
const at = (text: string) => new Date(text).getTime()
/** A Wednesday. */
const NOW = at('2026-12-16T08:00')
const NINE = at('2026-12-16T09:00')

const DRAFT: RoutineDraft = {
  name: 'New tickets',
  message: 'Summarize the new tickets',
  schedule: { kind: 'daily', time: '09:00' },
  project: '/shop',
  provider: 'claude',
  permissionMode: 'ask'
}

interface FakeSession {
  meta: SessionMeta
  onScreen: boolean
  background?: boolean
}

const dirs: string[] = []
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
  vi.restoreAllMocks()
})

/** Lets the pending promises settle (the clock is the host's own, so Node's is real). */
const settle = () => new Promise<void>((resolve) => setImmediate(resolve))

/** A center on a fake computer: its clock moves only with `pass`, its sessions start at once unless `hold`. */
function setup({ now = NOW, ready = true, file }: { now?: number; ready?: boolean; file?: unknown } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'renshi-routines-'))
  dirs.push(dir)
  const path = join(dir, 'routines.json')
  if (file !== undefined) writeFileSync(path, JSON.stringify(file))
  let clock = now
  let timers: { at: number; fn: () => void }[] = []
  let resume = () => {}
  const sessions = new Map<string, FakeSession>()
  const outcomes = new Map<string, RunOutcome>()
  const held: (() => void)[] = []
  const log = {
    started: [] as string[],
    notes: [] as (string | undefined)[],
    banners: [] as string[],
    sounds: [] as string[],
    settled: [] as string[],
    read: [] as string[],
    tracked: [] as [string, unknown][],
    states: [] as RoutinesState[]
  }
  const fake = { ready, hold: false, fail: undefined as string | undefined, watching: false, problem: undefined as string | undefined, profile: undefined as string | undefined }
  const center: RoutineCenter = createRoutineCenter({
    file: () => path,
    ready: () => fake.ready,
    async start(routine: Routine, run: RoutineRun) {
      log.started.push(routine.name)
      if (fake.hold) await new Promise<void>((resolve) => held.push(resolve))
      if (fake.fail) throw new Error(fake.fail)
      const id = `s${sessions.size + 1}`
      const chat = { id: `${id}-c1`, slot: 1, status: 'running', ...(fake.profile && { profile: fake.profile }) } as ChatMeta
      const meta = { id, cwd: dir, chats: [chat], routine: { id: routine.id, name: routine.name, run: run.id, at: run.due } } as SessionMeta
      sessions.set(id, { meta, onScreen: false })
      // Its first message goes out before its id comes back.
      log.notes.push(center.note(id))
      return id
    },
    session: (id) => sessions.get(id),
    outcome: (id) => outcomes.get(id) ?? { state: 'done', text: 'All good' },
    markRead: (id) => {
      log.read.push(id)
      sessions.get(id)!.meta.chats[0].unread = false
    },
    settle: (id) => {
      log.settled.push(id)
      sessions.get(id)!.meta.settledAt = clock
    },
    banner: (title, body) => void log.banners.push(`${title} | ${body}`),
    sound: (kind) => void log.sounds.push(kind),
    watching: () => fake.watching,
    problem: () => fake.problem,
    onResume: (listener) => (resume = listener),
    changed: (state) => void log.states.push(state),
    track: (event, ...[properties]) => void log.tracked.push([event, properties]),
    now: () => clock,
    setTimeout(fn, ms) {
      const timer = { at: clock + ms, fn }
      timers.push(timer)
      return () => (timers = timers.filter((t) => t !== timer))
    }
  })
  return {
    center,
    fake,
    log,
    sessions,
    outcomes,
    path,
    saved: () => JSON.parse(readFileSync(path, 'utf8')) as { version: number; routines: Routine[]; runs: RoutineRun[] },
    timers: () => timers.length,
    /** Goes on to `to`, every timer on its way. */
    async until(to: number) {
      for (;;) {
        const due = timers.filter((t) => t.at <= to).sort((a, b) => a.at - b.at)[0]
        if (!due) break
        timers = timers.filter((t) => t !== due)
        clock = Math.max(clock, due.at)
        due.fn()
        await settle()
      }
      clock = to
      await settle()
    },
    /** The computer sleeps until `to`: no timer fires on the way. */
    async sleep(to: number) {
      clock = to
      resume()
      await settle()
    },
    set: (to: number) => (clock = to),
    release: async () => {
      held.shift()?.()
      await settle()
    },
    /** A run's first turn ends as the chat tells it. */
    async finish(id: string, text = 'All good', state: RunOutcome['state'] = 'done') {
      outcomes.set(id, { state, text })
      const chat = sessions.get(id)!.meta.chats[0]
      chat.status = state === 'failed' ? 'error' : 'idle'
      chat.waiting = false
      chat.unread = !sessions.get(id)!.onScreen
      center.sessionChanged(sessions.get(id)!.meta)
      const told = center.notify(id, 'finish', 'Finished')
      await settle()
      return told
    },
    ask(id: string, text: string, waitingFor: 'approval' | 'question' = 'approval') {
      Object.assign(sessions.get(id)!.meta.chats[0], { waiting: true, waitingFor })
      return center.notify(id, 'approval', text)
    },
    answer(id: string) {
      Object.assign(sessions.get(id)!.meta.chats[0], { waiting: false, waitingFor: undefined })
      center.sessionChanged(sessions.get(id)!.meta)
    }
  }
}

/** Started, with one routine. */
function withRoutine(draft: Partial<RoutineDraft> = {}, options?: Parameters<typeof setup>[0]) {
  const s = setup(options)
  s.center.start()
  const routine = s.center.create({ ...DRAFT, ...draft }, 'agent')
  return { ...s, routine, runs: () => s.center.runsOf(routine.id) }
}

describe('a time that comes', () => {
  it('starts a run on time, then waits for the next', async () => {
    const s = withRoutine()
    expect(s.center.nextAt(s.routine.id)).toBe(NINE)
    await s.until(NINE - 1)
    expect(s.log.started).toEqual([])
    await s.until(NINE)
    expect(s.runs()).toMatchObject([{ due: NINE, startedAt: NINE, state: 'running', by: 'schedule', sessionId: 's1' }])
    expect(s.runs()[0].late).toBeUndefined()
    expect(s.center.nextAt(s.routine.id)).toBe(NINE + 24 * HOUR)
    await s.until(NINE + 5 * MINUTE)
    expect(s.log.started).toHaveLength(1)
  })

  it('a routine of one date runs once and has no next', async () => {
    const s = withRoutine({ schedule: { kind: 'once', at: '2026-12-16T09:00' } })
    expect(s.center.waiting()).toBe(true)
    await s.until(NINE)
    // No time to come, but a run that goes: the window stays.
    expect(s.center.waiting()).toBe(true)
    await s.finish('s1')
    expect(s.center.waiting()).toBe(false)
    expect(s.center.state().routines[0].nextAt).toBeUndefined()
    expect(s.timers()).toBe(0)
    // Another date brings it back.
    s.center.change(s.routine.id, { schedule: { kind: 'once', at: '2026-12-17T09:00' } })
    await s.until(NINE + 24 * HOUR)
    expect(s.log.started).toHaveLength(2)
  })

  it('a few seconds late is on time', async () => {
    const s = withRoutine()
    await s.sleep(NINE + 2 * MINUTE)
    expect(s.runs()[0].late).toBeUndefined()
  })

  it('routines due together start one after the other', async () => {
    const s = withRoutine({ name: 'A' })
    s.center.create({ ...DRAFT, name: 'B' }, 'user')
    s.fake.hold = true
    await s.until(NINE)
    expect(s.log.started).toEqual(['A'])
    await s.release()
    expect(s.log.started).toEqual(['A', 'B'])
    await s.release()
    expect(s.center.state().runs.map((r) => r.sessionId).sort()).toEqual(['s1', 's2'])
  })

  it('one that fails to start does not hold back the next', async () => {
    const s = withRoutine({ name: 'A' })
    s.center.create({ ...DRAFT, name: 'B' }, 'user')
    s.fake.fail = 'fatal: not a git repository\nmore'
    await s.until(NINE)
    expect(s.log.started).toEqual(['A', 'B'])
    expect(s.runs()).toMatchObject([{ state: 'failed', error: 'fatal: not a git repository', endedAt: NINE }])
    expect(s.log.banners[0]).toBe('A | Failed: fatal: not a git repository')
  })

  it('runs again after the computer’s clock is set back', async () => {
    const s = withRoutine()
    await s.sleep(at('2030-01-01T10:00'))
    await s.finish('s1')
    s.set(NOW)
    await s.sleep(NOW)
    await s.until(NINE)
    expect(s.log.started).toHaveLength(2)
  })
})

describe('missed times', () => {
  it('slept through several: one run, late', async () => {
    const s = withRoutine()
    const back = at('2026-12-19T11:42')
    await s.sleep(back)
    expect(s.runs()).toMatchObject([{ due: at('2026-12-19T09:00'), startedAt: back, late: 'asleep', state: 'running' }])
    expect(s.center.nextAt(s.routine.id)).toBe(at('2026-12-20T09:00'))
    await s.finish('s1', '6 new tickets')
    expect(s.log.banners).toEqual(['New tickets | 6 new tickets. Ran at 11:42: the computer was asleep at 09:00'])
  })

  it('"Skip it": one line says it, nothing runs', async () => {
    const s = withRoutine({ missed: 'skip' })
    await s.sleep(at('2026-12-19T11:42'))
    expect(s.log.started).toEqual([])
    expect(s.runs()).toEqual([expect.objectContaining({ due: at('2026-12-19T09:00'), state: 'missed', missed: 'asleep' })])
    expect(s.runs()[0].startedAt).toBeUndefined()
    expect(s.log.banners).toEqual([])
  })

  it('"Skip it", back in time for the last one: that one runs', async () => {
    const s = withRoutine({ missed: 'skip' })
    await s.sleep(at('2026-12-18T09:01'))
    expect(s.runs()).toMatchObject([
      { due: at('2026-12-18T09:00'), state: 'running' },
      { due: at('2026-12-17T09:00'), state: 'missed' }
    ])
  })

  it('Renshi closed at the time: the run starts once its sessions are there', async () => {
    const before = withRoutine()
    const s = setup({ now: NINE + 3 * HOUR, ready: false, file: before.saved() })
    s.center.start()
    await s.until(NINE + 3 * HOUR + MINUTE)
    expect(s.log.started).toEqual([])
    s.fake.ready = true
    s.center.sessionsReady()
    await settle()
    expect(s.center.state().runs).toMatchObject([{ due: NINE, late: 'closed', state: 'running' }])
    await s.finish('s1', '6 new tickets.')
    expect(s.log.banners).toEqual(['New tickets | 6 new tickets. Ran at 12:01: Renshi was closed at 09:00'])
  })

  it('a time of yesterday says so', async () => {
    const s = withRoutine({ schedule: { kind: 'once', at: '2026-12-16T09:00' } })
    await s.sleep(at('2026-12-17T07:00'))
    await s.finish('s1', 'Done')
    expect(s.log.banners).toEqual(['New tickets | Done. Ran at 07:00: the computer was asleep yesterday at 09:00'])
  })

  it('a run still going: the times that come meanwhile are one busy line', async () => {
    const s = withRoutine({ schedule: { kind: 'hourly', every: 1, minute: 0 } })
    await s.until(NINE)
    await s.until(NINE + 3 * HOUR)
    expect(s.log.started).toHaveLength(1)
    expect(s.runs()).toMatchObject([
      { state: 'missed', missed: 'busy', due: NINE + 3 * HOUR },
      { state: 'running', due: NINE }
    ])
    await s.finish('s1')
    await s.until(NINE + 4 * HOUR)
    expect(s.log.started).toHaveLength(2)
  })
})

describe('pausing', () => {
  it('nothing runs until it is resumed, and what went by is not missed', async () => {
    const s = withRoutine()
    s.center.pause(s.routine.id)
    expect(s.center.nextAt(s.routine.id)).toBeUndefined()
    expect(s.center.waiting()).toBe(false)
    await s.sleep(at('2026-12-18T12:00'))
    s.center.resume(s.routine.id)
    await settle()
    expect(s.runs()).toEqual([])
    expect(s.center.nextAt(s.routine.id)).toBe(at('2026-12-19T09:00'))
  })

  it('until a date, it resumes by itself', async () => {
    const s = withRoutine()
    const until = at('2026-12-18T00:00')
    expect(s.center.pause(s.routine.id, until)).toMatchObject({ paused: true, pausedUntil: until })
    expect(s.center.nextAt(s.routine.id)).toBe(at('2026-12-18T09:00'))
    expect(s.center.waiting()).toBe(true)
    await s.until(until)
    expect(s.center.get(s.routine.id)).not.toHaveProperty('paused')
    expect(s.runs()).toEqual([])
    await s.until(at('2026-12-18T09:00'))
    expect(s.runs()).toMatchObject([{ due: at('2026-12-18T09:00'), state: 'running' }])
  })

  it('refuses a date that passed', () => {
    const s = withRoutine()
    expect(() => s.center.pause(s.routine.id, NOW - 1)).toThrow('has passed')
  })
})

describe('how a run ends', () => {
  it('always: the result in a banner, with a sound', async () => {
    const s = withRoutine()
    await s.until(NINE)
    expect(s.center.running('s1')).toMatchObject({ id: s.routine.id })
    expect(await s.finish('s1', '\n## **6 new tickets**, none urgent\n\nDetails')).toBe(true)
    expect(s.runs()).toMatchObject([{ state: 'done', result: '6 new tickets, none urgent', endedAt: NINE }])
    expect(s.log.banners).toEqual(['New tickets | 6 new tickets, none urgent'])
    expect(s.log.sounds).toEqual(['finish'])
    expect(s.log.settled).toEqual([])
    // Its agent may begin again by itself; once the user writes there it is a session like any other.
    expect(s.center.running('s1')?.id).toBe(s.routine.id)
    s.outcomes.set('s1', { state: 'done', followed: true })
    expect(s.center.running('s1')).toBeUndefined()
    expect(s.center.notify('s1', 'finish', 'Finished')).toBe(false)
  })

  it.each([
    ['finds', 'Nothing to report: 1,204 tests passed', true],
    ['finds', '2 tests fail', false],
    ['stuck', 'Nothing to report', true],
    ['stuck', '2 tests fail', true],
    ['always', 'Nothing to report', false]
  ] as const)('%s, "%s": to Settled without a word is %s', async (tell, text, silent) => {
    const s = withRoutine({ tell })
    await s.until(NINE)
    await s.finish('s1', text)
    expect(s.log.banners).toEqual(silent ? [] : [`New tickets | ${text}`])
    expect(s.log.sounds).toEqual(silent ? [] : ['finish'])
    expect(s.log.settled).toEqual(silent ? ['s1'] : [])
    expect(s.log.read).toEqual(silent ? ['s1'] : [])
    expect(s.runs()[0].quiet).toBe(tell !== 'always' && text.startsWith('Nothing') ? true : undefined)
  })

  it('a quiet one on screen stays', async () => {
    const s = withRoutine({ tell: 'finds' })
    await s.until(NINE)
    s.sessions.get('s1')!.onScreen = true
    await s.finish('s1', 'Nothing to report')
    expect(s.log.settled).toEqual([])
  })

  it('an error is always told', async () => {
    const s = withRoutine({ tell: 'stuck' })
    await s.until(NINE)
    expect(await s.finish('s1', 'usage limit reached\nretry later', 'failed')).toBe(true)
    expect(s.runs()).toMatchObject([{ state: 'failed', error: 'usage limit reached' }])
    expect(s.log.banners).toEqual(['New tickets | Failed: usage limit reached'])
    expect(s.log.settled).toEqual([])
  })

  it('stopped by the user: no banner', async () => {
    const s = withRoutine()
    await s.until(NINE)
    expect(await s.finish('s1', undefined, 'stopped')).toBe(true)
    expect(s.runs()).toMatchObject([{ state: 'stopped' }])
    expect(s.log.banners).toEqual([])
  })

  it('in front of the user: no banner', async () => {
    const s = withRoutine()
    s.fake.watching = true
    await s.until(NINE)
    expect(await s.finish('s1')).toBe(true)
    expect(s.log.banners).toEqual([])
  })

  it('another chat of its session has ordinary news', async () => {
    const s = withRoutine()
    await s.until(NINE)
    expect(s.center.notify('s1', 'finish', 'Finished')).toBe(false)
    expect(s.runs()).toMatchObject([{ state: 'running' }])
  })

  it('waits for the user, then goes on', async () => {
    const s = withRoutine({ tell: 'stuck' })
    await s.until(NINE)
    expect(s.ask('s1', 'Which project?', 'question')).toBe(true)
    expect(s.runs()).toMatchObject([{ state: 'waiting', waits: { for: 'question', text: 'Which project?', since: NINE } }])
    expect(s.log.banners).toEqual(['New tickets | Waits for you: Which project?'])
    expect(s.log.sounds).toEqual(['approval'])
    const before = s.log.states.length
    s.center.sessionChanged(s.sessions.get('s1')!.meta)
    expect(s.log.states).toHaveLength(before)
    s.answer('s1')
    expect(s.runs()[0]).toMatchObject({ state: 'running' })
    expect(s.runs()[0].waits).toBeUndefined()
  })

  it('its session is deleted', async () => {
    const s = withRoutine()
    await s.until(NINE)
    s.sessions.delete('s1')
    s.center.sessionDeleted('s1')
    expect(s.runs()).toMatchObject([{ state: 'stopped', sessionId: 's1', endedAt: NINE }])
  })

  it('at rest without a word: it ends by itself, so the next one runs', async () => {
    const s = withRoutine()
    await s.until(NINE)
    s.sessions.get('s1')!.meta.chats[0].status = 'error'
    await s.until(NINE + 2 * MINUTE)
    expect(s.runs()).toMatchObject([{ state: 'done' }])
  })

  it('a session of no run is none of its business', async () => {
    const s = withRoutine()
    expect(s.center.notify('other', 'finish', 'x')).toBe(false)
    expect(s.center.note('other')).toBeUndefined()
    expect(s.center.running('other')).toBeUndefined()
  })
})

describe('a new run', () => {
  /** Two days of runs: the first one ended as `first` leaves it. */
  async function second(first: (s: ReturnType<typeof withRoutine>) => void) {
    const s = withRoutine()
    await s.until(NINE)
    await s.finish('s1')
    s.sessions.get('s1')!.meta.chats[0].unread = false
    first(s)
    await s.until(NINE + 24 * HOUR)
    return s.log.settled
  }

  it('settles the earlier ones that are read and at rest', async () => {
    expect(await second(() => {})).toEqual(['s1'])
    expect(await second((s) => (s.sessions.get('s1')!.meta.chats[0].unread = true))).toEqual([])
    expect(await second((s) => (s.sessions.get('s1')!.onScreen = true))).toEqual([])
    expect(await second((s) => (s.sessions.get('s1')!.meta.chats[0].status = 'running'))).toEqual([])
    expect(await second((s) => (s.sessions.get('s1')!.meta.chats[0].queued = 1))).toEqual([])
    expect(await second((s) => (s.sessions.get('s1')!.meta.settledAt = 1))).toEqual([])
    expect(await second((s) => void s.sessions.delete('s1'))).toEqual([])
  })

  it('is told what it is once, with the run before', async () => {
    const s = withRoutine()
    await s.until(NINE)
    expect(s.log.notes).toEqual([expect.stringContaining('This is its first run.')])
    expect(s.center.note('s1')).toBeUndefined()
    await s.finish('s1', '6 new tickets')
    s.fake.profile = 'none'
    await s.until(NINE + 24 * HOUR)
    expect(s.log.notes[1]).toContain('Wed 16 Dec 09:00')
    expect(s.log.notes[1]).toContain('6 new tickets')
    expect(s.log.notes[0]).toContain('read_routine')
    expect(s.log.notes[1]).not.toContain('read_routine')
  })
})

describe('"Run now"', () => {
  it('runs on top of the planned ones', async () => {
    const s = withRoutine()
    expect(await s.center.run(s.routine.id, 'user')).toMatchObject({ by: 'user', due: NOW, sessionId: 's1', state: 'running' })
    await expect(s.center.run(s.routine.id, 'agent')).rejects.toThrow('It is already running.')
    await s.finish('s1')
    await s.until(NINE)
    expect(s.runs()).toHaveLength(2)
  })

  it('rejects when it cannot start', async () => {
    const s = withRoutine()
    s.fake.fail = 'The project is gone'
    await expect(s.center.run(s.routine.id, 'user')).rejects.toThrow('The project is gone')
    expect(s.runs()).toMatchObject([{ state: 'failed', error: 'The project is gone' }])
    expect(s.log.banners).toEqual([])
    s.fake.ready = false
    await expect(s.center.run(s.routine.id, 'user')).rejects.toThrow('window')
  })

  it('a routine deleted while its session is made keeps nothing', async () => {
    const s = withRoutine()
    s.fake.hold = true
    const run = s.center.run(s.routine.id, 'user')
    await settle()
    s.center.delete(s.routine.id)
    await s.release()
    await run
    expect(s.center.state()).toEqual({ routines: [], runs: [] })
  })
})

describe('Renshi starts again', () => {
  it('a run that was going failed', async () => {
    const before = withRoutine()
    await before.until(NINE)
    before.center.stop()
    // Quitting ends its turn: no news of it.
    expect(await before.finish('s1')).toBe(true)
    expect(before.log.banners).toEqual([])
    const s = setup({ now: NINE + MINUTE, file: before.saved() })
    s.center.start()
    expect(s.center.state().runs).toMatchObject([{ state: 'failed', error: 'Renshi was closed before it finished', endedAt: NINE + MINUTE }])
    expect(s.log.banners).toEqual([`${before.routine.name} | Failed: Renshi was closed before it finished`])
  })

  it('its sessions are read again: only a run that is not at work any more failed', async () => {
    const s = withRoutine()
    await s.until(NINE)
    s.center.sessionsReady()
    expect(s.runs()).toMatchObject([{ state: 'running' }])
    s.sessions.get('s1')!.meta.chats[0].status = 'idle'
    s.center.sessionsReady()
    expect(s.runs()).toMatchObject([{ state: 'failed' }])
  })

  it('keeps what it can read of the file', () => {
    const { center, saved } = withRoutine()
    center.create({ ...DRAFT, name: 'Other' }, 'user')
    const { routines } = saved()
    const run = { id: 'x', routineId: routines[0].id, due: NOW, startedAt: NOW, state: 'done', by: 'schedule' }
    const file = {
      version: 1,
      routines: [routines[0], { ...routines[1], schedule: { kind: 'weekly', time: '09:00' } }, null, 'x', { ...routines[1], provider: 'other' }],
      runs: [run, { ...run, id: 'y', state: 'odd' }, { ...run, id: 'z', routineId: 'gone' }, 3]
    }
    const s = setup({ file })
    s.center.start()
    expect(s.center.state().routines.map((r) => r.name)).toEqual(['New tickets'])
    expect(s.center.state().runs.map((r) => r.id)).toEqual(['x'])
  })

  it('a broken file is none', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const s = setup({ file: { routines: 3 } })
    s.center.start()
    expect(s.center.state()).toEqual({ routines: [], runs: [] })
  })

  it('writes only when something changed, and shows nothing of its own bookkeeping', async () => {
    const s = setup()
    s.center.start()
    await s.until(NOW + HOUR)
    expect(existsSync(s.path)).toBe(false)
    s.center.create(DRAFT, 'user')
    expect(s.saved()).toMatchObject({ version: 1, routines: [{ since: NOW + HOUR }] })
    expect(s.center.state().routines[0]).not.toHaveProperty('since')
  })

  it('keeps the last 100 runs', () => {
    const { saved } = withRoutine()
    const file = saved()
    const runs = Array.from({ length: 130 }, (_, i) => ({ id: `r${i}`, routineId: file.routines[0].id, due: i, startedAt: i, state: 'done', by: 'schedule' }))
    const s = setup({ file: { ...file, runs } })
    s.center.start()
    expect(s.center.state().runs).toHaveLength(100)
    expect(s.center.state().runs[0].id).toBe('r129')
  })
})

describe('saving one', () => {
  it('fills in what was not said', () => {
    const { routine } = withRoutine({ name: '  New \n tickets ', message: ' Go ' })
    expect(routine).toMatchObject({ name: 'New tickets', message: 'Go', tell: 'always', missed: 'run', allowed: [], createdAt: NOW, updatedAt: NOW })
  })

  it.each([
    ['no name', { name: '  ' }, 'name'],
    ['a name too long', { name: 'x'.repeat(81) }, '80'],
    ['no message', { message: '\n' }, 'message'],
    ['a schedule that is none', { schedule: { kind: 'daily', time: '25:00' } }, 'not a time'],
    ['a date that passed', { schedule: { kind: 'once', at: '2026-12-16T07:59' } }, 'has passed']
  ] as [string, Partial<RoutineDraft>, string][])('refuses %s', (_, draft, words) => {
    const s = withRoutine()
    expect(() => s.center.check({ ...DRAFT, ...draft })).toThrow(words)
    expect(() => s.center.create({ ...DRAFT, ...draft }, 'user')).toThrow(words)
    expect(() => s.center.change(s.routine.id, draft)).toThrow(words)
    expect(s.center.state().routines).toHaveLength(1)
  })

  it('refuses a place or an agent the host refuses', () => {
    const s = withRoutine()
    s.fake.problem = 'The project /shop is not in Renshi.'
    expect(() => s.center.check(DRAFT)).toThrow('not in Renshi')
  })

  it('shows a change without saving it, then saves it', () => {
    const s = withRoutine({ environment: 'staging', model: 'opus', effort: 'high' })
    const { id } = s.routine
    expect(s.center.patched(id, { name: 'Other' }).name).toBe('Other')
    expect(s.center.get(id)?.name).toBe('New tickets')
    expect(s.center.change(id, { name: 'Other', environment: null })).not.toHaveProperty('environment')
    expect(s.saved().routines[0]).toMatchObject({ name: 'Other', model: 'opus' })
  })

  it('another project drops the environment, another agent its model', () => {
    const s = withRoutine({ environment: 'staging', model: 'opus', effort: 'high' })
    const { id } = s.routine
    expect(s.center.patched(id, { project: '/blog' })).not.toHaveProperty('environment')
    expect(s.center.patched(id, { project: '/blog', environment: 'dev' })).toMatchObject({ environment: 'dev' })
    expect(s.center.patched(id, { provider: 'codex' })).not.toHaveProperty('model')
    expect(s.center.patched(id, { provider: 'codex', model: 'gpt' })).toMatchObject({ model: 'gpt' })
    expect(s.center.patched(id, { model: undefined })).toMatchObject({ model: 'opus' })
    expect(s.center.patched(id, { model: '' })).not.toHaveProperty('model')
  })

  it('other times start from now', async () => {
    const s = withRoutine()
    await s.until(NINE - MINUTE)
    s.center.change(s.routine.id, { schedule: { kind: 'daily', time: '08:30' } })
    await settle()
    expect(s.runs()).toEqual([])
    expect(s.center.nextAt(s.routine.id)).toBe(at('2026-12-17T08:30'))
  })

  it('a copy is paused, with nothing allowed, under the next free name', async () => {
    const s = withRoutine()
    await s.until(NINE)
    s.center.allow('s1', 'WebFetch', { url: 'https://acme.dev' })
    const two = s.center.duplicate(s.routine.id)
    expect(two).toMatchObject({ name: 'New tickets 2', paused: true, allowed: [] })
    expect(s.center.runsOf(two.id)).toEqual([])
    expect(s.center.duplicate(two.id).name).toBe('New tickets 3')
    expect(s.center.duplicate(s.center.create({ ...DRAFT, name: 'Team 7' }, 'user').id).name).toBe('Team 7 2')
  })

  it('a project that leaves takes its routines along', async () => {
    const s = withRoutine()
    const other = s.center.create({ ...DRAFT, project: '/blog' }, 'user')
    await s.until(NINE)
    s.center.forgetProject('/shop')
    expect(s.center.state().routines.map((r) => r.id)).toEqual([other.id])
    expect(s.center.state().runs.every((r) => r.routineId === other.id)).toBe(true)
    expect(await s.finish('s1')).toBe(false)
  })

  it('says plainly that a routine is gone', () => {
    const s = withRoutine()
    s.center.delete(s.routine.id)
    expect(() => s.center.delete(s.routine.id)).toThrow('does not exist any more')
    expect(s.center.waiting()).toBe(false)
  })
})

describe('an agent that begins again by itself', () => {
  it('is still at its run: the last words are the result, told the routine’s way', async () => {
    const s = withRoutine({ tell: 'finds' })
    await s.until(NINE)
    s.sessions.get('s1')!.background = true
    await s.finish('s1', 'Nothing to report yet: the tests run')
    expect(s.runs()).toMatchObject([{ state: 'done', quiet: true }])
    // It may still ask: it stays in the list.
    expect(s.log.settled).toEqual([])
    expect(s.center.running('s1')?.id).toBe(s.routine.id)
    s.sessions.get('s1')!.background = false
    expect(await s.finish('s1', '2 tests failed')).toBe(true)
    expect(s.runs()).toMatchObject([{ state: 'done', result: '2 tests failed' }])
    expect(s.runs()[0].quiet).toBeUndefined()
    expect(s.log.banners).toEqual([`${s.routine.name} | 2 tests failed`])
    expect(s.log.tracked.filter(([event]) => event === 'routine_run')).toHaveLength(1)
  })

  it('waits for the user like any run', async () => {
    const s = withRoutine({ tell: 'stuck' })
    await s.until(NINE)
    s.sessions.get('s1')!.background = true
    await s.finish('s1')
    expect(s.ask('s1', 'Needs your approval to use Bash.')).toBe(true)
    expect(s.runs()).toMatchObject([{ state: 'waiting' }])
    expect(s.log.banners).toHaveLength(1)
    s.answer('s1')
    await s.finish('s1', 'Done now')
    expect(s.runs()).toMatchObject([{ state: 'done', result: 'Done now' }])
  })

  it('no longer once the user wrote there', async () => {
    const s = withRoutine()
    await s.until(NINE)
    await s.finish('s1', 'First')
    s.outcomes.set('s1', { state: 'done', text: 'First', followed: true })
    expect(s.center.running('s1')).toBeUndefined()
    expect(s.center.notify('s1', 'finish', 'Finished')).toBe(false)
    expect(s.log.banners).toHaveLength(1)
  })
})

describe('"Allow for this routine"', () => {
  it('cannot be given to what nothing narrow enough would keep', async () => {
    const s = withRoutine()
    await s.until(NINE)
    expect(s.center.allowance('s1', 'Edit', { file_path: '.claude/settings.json' })).toBe('never')
  })

  it('lasts for the later runs, and after the run in its session', async () => {
    const s = withRoutine()
    await s.until(NINE)
    const input = { command: 'npm test' }
    expect(s.center.allowance('s1', 'Bash', input)).toBe('possible')
    s.center.allow('s1', 'Bash', input)
    s.center.allow('s1', 'Bash', input)
    expect(s.center.get(s.routine.id)?.allowed).toEqual([{ tool: 'Bash', what: 'npm test' }])
    await s.finish('s1')
    expect(s.center.allowance('s1', 'Bash', input)).toBe('given')
    await s.until(NINE + 24 * HOUR)
    expect(s.center.allowance('s2', 'Shell', input)).toBe('given')
    expect(s.center.allowance('s2', 'Bash', { command: 'npm test -- -u' })).toBe('possible')
    s.center.disallow(s.routine.id, { tool: 'Bash', what: 'npm test' })
    expect(s.center.allowance('s2', 'Bash', input)).toBe('possible')
  })

  it('is nothing to a session of no routine', () => {
    const s = withRoutine()
    s.sessions.set('mine', { meta: { id: 'mine', cwd: '/shop', chats: [] as ChatMeta[] } as SessionMeta, onScreen: false })
    s.center.allow('mine', 'Bash', { command: 'ls' })
    expect(s.center.allowance('mine', 'Bash', { command: 'ls' })).toBeUndefined()
  })
})

it('counts what happens, never in words', async () => {
  const s = withRoutine({ tell: 'finds' })
  await s.until(NINE)
  await s.finish('s1', 'Nothing to report')
  s.center.delete(s.routine.id)
  expect(s.log.tracked).toEqual([
    ['routine_created', { by: 'agent', kind: 'daily', tell: 'finds' }],
    ['routine_run', { by: 'schedule', outcome: 'done', late: false, quiet: true, session_id: 's1' }],
    ['routine_deleted', {}]
  ])
})
