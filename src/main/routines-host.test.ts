import { describe, expect, it, vi } from 'vitest'
import type { Routine, RoutineRun } from '../features/routines/shared'
import type { ChatId } from '../shared/core/ids'
import { NO_PROJECT } from '../shared/core/no-project'
import type { TranscriptItem } from '../shared/core/transcript'
import { DEFAULT_SETTINGS } from '../shared/settings'
import { routinesHost, runOutcome, type RoutinesApp } from './routines-host'

const user: TranscriptItem = { id: 'u', kind: 'user', text: 'Go', ts: 0 }
const says = (text: string): TranscriptItem => ({ id: text, kind: 'assistant', text, ts: 0 })
const error = (text: string): TranscriptItem => ({ id: text, kind: 'notice', level: 'error', text, ts: 0 })
const end = (stopped?: true): TranscriptItem => ({ id: 'end', kind: 'turn-end', ts: 0, ...(stopped && { stopped }) })

describe('how a run ended', () => {
  it.each<[string, Parameters<typeof runOutcome>, ReturnType<typeof runOutcome>]>([
    ['done, with the last words', ['idle', [user, says('Looking'), says('6 new tickets'), says(' '), end()]], { state: 'done', text: '6 new tickets' }],
    ['done without a word', ['idle', [user, end()]], { state: 'done', text: undefined }],
    ['with what it said when it began again by itself', ['idle', [user, says('Wait'), end(), says('All pass'), end()]], { state: 'done', text: 'All pass' }],
    ['never with what the user asked next', ['error', [user, says('First'), end(), user, says('Second'), error('No'), end()]], { state: 'done', text: 'First', followed: true }],
    ['stopped, whatever was said', ['idle', [user, says('Looking'), end(true)]], { state: 'stopped' }],
    ['failed, with the last error', ['error', [user, error('Retrying'), error('Not signed in'), end()]], { state: 'failed', text: 'Not signed in' }]
  ])('%s', (_name, args, expected) => expect(runOutcome(...args)).toEqual(expected))
})

function setup({ session = {}, ...app }: Partial<RoutinesApp> & { session?: object } = {}) {
  const found = {
    meta: { id: 's1', chats: [{ id: 'c1' as ChatId, status: 'idle' }, { id: 'c2' as ChatId, status: 'error' }] },
    data: { chats: { c1: { items: [user, says('All good'), end()] }, c2: { items: [error('Other')] } } },
    chats: new Map([
      ['c1', { background: [{ id: 'server' }] }],
      ['c2', { background: [] }]
    ]),
    setUnread: vi.fn(),
    setSettled: vi.fn(),
    ...session
  }
  const create = vi.fn(async () => ({ id: 's1' }))
  const manager = { started: true, create, find: (id: string) => (id === 's1' ? found : undefined), isActive: (id: string) => id === 's1' }
  const playSound = vi.fn()
  const host = routinesHost({
    file: () => '/data/routines.json',
    manager: () => manager as unknown as ReturnType<RoutinesApp['manager']>,
    focused: () => true,
    settings: () => DEFAULT_SETTINGS,
    project: (path) => (path === '/work/shop' ? { path, name: 'shop', addedAt: 0, git: true } : undefined),
    playSound,
    banner: () => {},
    onResume: () => {},
    changed: () => {},
    track: () => {},
    ...app
  })
  return { host, create, found, playSound }
}

describe('the routines’ host', () => {
  const routine = { id: 'r1', name: 'Tickets', message: 'Summarize', project: '/work/shop', provider: 'claude', permissionMode: 'auto', worktree: true } as Routine
  const run = { id: 'run1', due: 5 } as RoutineRun

  it('starts a run as a session of its place and agent, marked with the run', async () => {
    const { host, create } = setup()
    expect(await host.start(routine, run)).toBe('s1')
    expect(create).toHaveBeenCalledWith(expect.objectContaining({ project: '/work/shop', provider: 'claude', permissionMode: 'auto', worktree: true, prompt: 'Summarize' }), {
      id: 'r1',
      name: 'Tickets',
      run: 'run1',
      at: 5
    })
  })

  it('says when the run’s agent left work in the background', () => {
    expect(setup().host.session('s1')).toMatchObject({ background: true })
    expect(setup({ session: { chats: new Map() } }).host.session('s1')).toMatchObject({ background: false })
  })

  it('a run takes the project’s default environment once its own is deleted', async () => {
    const { host, create } = setup()
    await host.start({ ...routine, environment: 'gone' }, run)
    await host.start({ ...routine, environment: 'default' }, run)
    expect(create.mock.calls.map(([options]: unknown[]) => (options as { environment?: string }).environment)).toEqual([undefined, 'default'])
  })

  it('without a window there is nothing to start in', async () => {
    const { host } = setup({ manager: () => null })
    expect(host.ready()).toBe(false)
    await expect(host.start(routine, run)).rejects.toThrow('The window is closed.')
    expect(host.session('s1')).toBeUndefined()
  })

  it("reads the run off its session's first chat; a deleted one was stopped", () => {
    const { host } = setup()
    expect(host.outcome('s1')).toEqual({ state: 'done', text: 'All good' })
    expect(host.outcome('gone')).toEqual({ state: 'stopped' })
  })

  it('is watched only in a focused window', () => {
    expect(setup().host.watching('s1')).toBe(true)
    expect(setup({ focused: () => false }).host.session('s1')?.onScreen).toBe(false)
  })

  it('a session that cannot be settled stays', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const { host } = setup({ session: { setSettled: () => { throw new Error('It waits for you.') } } })
    expect(() => host.settle('s1')).not.toThrow()
    expect(warn).toHaveBeenCalled()
    warn.mockRestore()
  })

  it('plays the sound the user chose, if any', () => {
    const { host, playSound } = setup({ settings: () => ({ ...DEFAULT_SETTINGS, soundOnApproval: true, notificationSound: 'Ping' }) })
    host.sound('finish')
    expect(playSound).not.toHaveBeenCalled()
    host.sound('approval')
    expect(playSound).toHaveBeenCalledExactlyOnceWith('Ping')
  })

  it('says why a place cannot be used', () => {
    const { host } = setup()
    const at = (project: string) => host.problem({ project })
    expect([at(NO_PROJECT), at('/work/shop')]).toEqual([undefined, undefined])
    expect(at('/work/gone')).toMatch(/project/)
  })
})
