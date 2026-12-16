import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { NO_PROJECT } from '../../../shared/core/no-project'
import type { ChatMeta, SessionMeta } from '../../../shared/core/sessions'
import { localMoment, nextTime, type Routine, type RoutineAsk, type RoutineDraft, type RoutinePatch, type RoutineRun, type RoutineState } from '../shared'
import type { RoutineCenter } from './host'
import { registerRoutineTools, type RoutineToolsContext } from './tools'

const at = (s: string) => localMoment(s) as number
// A Wednesday.
const NOW = at('2026-12-16T10:21')

beforeEach(() => void vi.useFakeTimers({ now: NOW, toFake: ['Date'] }))
afterEach(() => void vi.useRealTimers())

const routine = (over: Partial<Routine> = {}): Routine => ({
  id: 'r1',
  name: 'Summarize new tickets',
  message: 'Summarize the Linear tickets created since your last run.',
  schedule: { kind: 'weekdays', time: '09:00' },
  tell: 'always',
  missed: 'run',
  allowed: [],
  project: '/w/renshi',
  worktree: true,
  provider: 'claude',
  model: 'claude-opus-5-5',
  permissionMode: 'auto',
  createdAt: 0,
  updatedAt: 0,
  ...over
})

/** A center that keeps routines in memory and starts nothing. */
function fakeCenter(routines: Routine[], runs: RoutineRun[]) {
  const get = (id: string) => routines.find((r) => r.id === id)
  const put = (id: string, next: Routine) => {
    routines[routines.findIndex((r) => r.id === id)] = next
    return next
  }
  const merged = (id: string, { environment, ...patch }: RoutinePatch): Routine => {
    const { environment: was, ...rest } = get(id)!
    const env = environment === undefined ? was : environment
    return { ...rest, ...patch, ...(env && { environment: env }) }
  }
  return {
    running: vi.fn<RoutineCenter['running']>(() => undefined),
    state: () => ({ routines: routines.map((r): RoutineState => ({ ...r, nextAt: r.paused ? undefined : nextTime(r.schedule, Date.now()) })), runs }),
    runsOf: (id: string) => runs.filter((r) => r.routineId === id),
    check: vi.fn(),
    create: vi.fn((draft: RoutineDraft) => {
      const made = routine({ allowed: [], ...draft, id: 'new' })
      routines.push(made)
      return made
    }),
    patched: vi.fn(merged),
    change: vi.fn((id: string, patch: RoutinePatch) => put(id, merged(id, patch))),
    delete: vi.fn(),
    pause: vi.fn((id: string, until?: number) => put(id, { ...get(id)!, paused: true, pausedUntil: until })),
    resume: vi.fn((id: string) => put(id, { ...get(id)!, paused: undefined, pausedUntil: undefined })),
    run: vi.fn(async () => ({}) as RoutineRun)
  }
}

interface Given {
  routines?: Routine[]
  runs?: RoutineRun[]
  chat?: Partial<ChatMeta>
  session?: Partial<SessionMeta>
  allowed?: boolean
}

async function tools({ routines = [], runs = [], chat, session, allowed = true }: Given = {}) {
  const center = fakeCenter(routines, runs)
  const approve = vi.fn(async (_tool: string, _ask: unknown) => allowed)
  const ctx = {
    routines: center as unknown as RoutineCenter,
    session: { id: 's1', project: '/w/renshi', cwd: '/w/x', worktree: { branch: 'b', base: 'main' }, environment: { id: 'default', name: 'Default' }, ...session } as unknown as SessionMeta,
    chat: { id: 'c1', provider: 'claude', model: 'claude-opus-5-5', effort: 'medium', permissionMode: 'auto', profile: 'qa', ...chat } as unknown as ChatMeta,
    approve,
    projects: () => [
      { path: '/w/renshi', name: 'renshi', git: true },
      { path: '/w/notes', name: 'notes', git: false }
    ],
    projectSettings: (path) =>
      path === '/w/renshi'
        ? {
            environments: [
              { id: 'default', name: 'Default' },
              { id: 'e2', name: 'Staging' }
            ]
          }
        : undefined,
    modelName: ({ model }) => (model === 'claude-opus-5-5' ? 'Opus 5.5' : 'Sonnet')
  } satisfies RoutineToolsContext
  const server = new McpServer({ name: 'settings', version: '0' })
  registerRoutineTools(server, ctx)
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair()
  await server.connect(serverSide)
  const client = new Client({ name: 'agent', version: '0' })
  await client.connect(clientSide)
  const call = async (name: string, args: Record<string, unknown> = {}) => ((await client.callTool({ name, arguments: args })).content as { text: string }[])[0].text
  return { call, center, approve, ask: () => approve.mock.calls.at(-1)?.[1] as RoutineAsk | undefined }
}

const DAILY = { name: 'Tickets', message: 'Summarize the new tickets.', schedule: { kind: 'weekdays', time: '9:00' } }

describe('create_routine', () => {
  it("takes the chat's setup, asks with what it will be, and answers with its link and first run", async () => {
    const { call, center, approve, ask } = await tools()
    const answer = await call('create_routine', DAILY)
    expect(center.check).toHaveBeenCalledBefore(approve)
    expect(center.create).toHaveBeenCalledWith(
      {
        name: 'Tickets',
        message: 'Summarize the new tickets.',
        schedule: { kind: 'weekdays', time: '09:00' },
        tell: 'always',
        missed: 'run',
        project: '/w/renshi',
        environment: 'default',
        worktree: true,
        provider: 'claude',
        model: 'claude-opus-5-5',
        effort: 'medium',
        permissionMode: 'auto',
        profile: 'qa'
      },
      'agent'
    )
    expect(approve).toHaveBeenCalledWith('mcp__settings__create_routine', expect.anything())
    expect(ask()).toEqual({
      routineAsk: true,
      title: 'Create this routine?',
      confirm: 'Create',
      rows: [
        { label: 'When', value: 'Weekdays at 09:00, first tomorrow, Thu 17 Dec' },
        { label: 'Message', value: 'Summarize the new tickets.' },
        { label: 'Runs in', value: 'renshi, on a new branch, with Opus 5.5 and Auto' }
      ]
    })
    expect(answer).toContain('[Tickets](renshi://routine/new)')
    expect(answer).toContain('It first runs tomorrow at 09:00')
    expect(answer).toContain('offer to run it once now')
  })

  it('says the options that are not the default, and another environment', async () => {
    const { call, ask } = await tools()
    await call('create_routine', { ...DAILY, tell: 'finds', missed: 'skip', environment: 'staging', new_branch: false, permissions: 'ask' })
    expect(ask()?.rows.slice(2)).toEqual([
      { label: 'Runs in', value: 'renshi, in its folder, in Staging, with Opus 5.5 and Ask first' },
      { label: 'Tell me', value: 'When it finds something' },
      { label: 'If missed', value: 'Skip it' }
    ])
  })

  it.each([
    [{ kind: 'once', at: '2026-12-16 18:40' }, 'Once, today at 18:40'],
    [{ kind: 'once', in_minutes: 120 }, 'Once, today at 12:21'],
    [{ kind: 'weekly', days: ['Thursday', 'mon'], time: '08:00' }, 'Mondays and Thursdays at 08:00, first tomorrow, Thu 17 Dec'],
    [{ kind: 'monthly', day_of_month: 'last', time: '08:00' }, 'On the last day at 08:00, first on Thu 31 Dec'],
    [{ kind: 'hourly', every_hours: 2 }, 'Every 2 hours, first today at 12:00']
  ])('reads %o', async (schedule, words) => {
    const { call, ask } = await tools()
    await call('create_routine', { ...DAILY, schedule })
    expect(ask()?.rows[0].value).toBe(words)
  })

  it.each([
    [{ kind: 'once', at: '2026-12-16T09:00' }, 'That time has passed: it is 2026-12-16T10:21 here'],
    [{ kind: 'once' }, 'needs `at`'],
    [{ kind: 'daily' }, 'needs `time`'],
    [{ kind: 'daily', time: '9am' }, 'is not a time'],
    [{ kind: 'weekly', time: '09:00' }, 'needs `days`'],
    [{ kind: 'weekly', days: ['someday'], time: '09:00' }, '"someday" is not a day'],
    [{ kind: 'hourly', every_hours: 5 }, 'Every 5 hours is not offered']
  ])('refuses %o in plain words, without asking', async (schedule, words) => {
    const { call, approve, center } = await tools()
    expect(await call('create_routine', { ...DAILY, schedule })).toContain(words)
    expect(approve).not.toHaveBeenCalled()
    expect(center.create).not.toHaveBeenCalled()
  })

  it('creates nothing when the user declines, or when the center refuses the draft', async () => {
    const declined = await tools({ allowed: false })
    expect(await declined.call('create_routine', DAILY)).toBe('Error: The user declined. Do not retry; ask what they would change.')
    expect(declined.center.create).not.toHaveBeenCalled()
    const refused = await tools()
    refused.center.check.mockImplementation(() => {
      throw new Error('That project was removed.')
    })
    expect(await refused.call('create_routine', DAILY)).toBe('Error: That project was removed.')
    expect(refused.approve).not.toHaveBeenCalled()
  })

  it('gives Full access only from a chat that has it, which is not asked', async () => {
    const auto = await tools()
    expect(await auto.call('create_routine', { ...DAILY, permissions: 'bypass' })).toContain('Only the user gives a routine Full access')
    const full = await tools({ chat: { permissionMode: 'bypass' } })
    await full.call('create_routine', DAILY)
    expect(full.approve).not.toHaveBeenCalled()
    expect(full.center.create).toHaveBeenCalledWith(expect.objectContaining({ permissionMode: 'bypass' }), 'agent')
  })

  it('keeps the permission the user chose, not the one the agent runs with', async () => {
    const { call, center } = await tools({ chat: { permissionMode: 'acceptEdits', chosenPermission: 'auto' } })
    await call('create_routine', DAILY)
    expect(center.create).toHaveBeenCalledWith(expect.objectContaining({ permissionMode: 'auto' }), 'agent')
  })

  it('works in another project, with what that one has', async () => {
    const { call, center, ask } = await tools()
    await call('create_routine', { ...DAILY, project: 'Notes' })
    const [draft] = center.create.mock.calls[0]
    expect(draft).toMatchObject({ project: '/w/notes', worktree: false })
    expect(draft).not.toHaveProperty('environment')
    expect(ask()?.rows[2].value).toBe('notes, in its folder, with Opus 5.5 and Auto')
    expect(await call('create_routine', { ...DAILY, project: 'notes', new_branch: true })).toContain('Only a git project')
    expect(await call('create_routine', { ...DAILY, project: 'nope' })).toContain('There are: renshi, notes')
  })

  it('works in No project', async () => {
    const { call, ask } = await tools({ session: { project: NO_PROJECT, worktree: undefined, environment: undefined } })
    await call('create_routine', DAILY)
    expect(ask()?.rows[2].value).toBe('No project, with Opus 5.5 and Auto')
  })
})

describe('change_routine', () => {
  it('asks with only what changes, before and after', async () => {
    const { call, center, ask } = await tools({ routines: [routine()] })
    const answer = await call('change_routine', { routine: 'summarize NEW tickets', schedule: { kind: 'weekdays', time: '08:00' }, permissions: 'ask' })
    expect(ask()).toEqual({
      routineAsk: true,
      title: 'Change “Summarize new tickets”?',
      confirm: 'Change',
      rows: [
        { label: 'When', value: 'Weekdays at 08:00', before: 'Weekdays at 09:00' },
        { label: 'Runs in', value: 'renshi, on a new branch, with Opus 5.5 and Ask first', before: 'renshi, on a new branch, with Opus 5.5 and Auto' }
      ]
    })
    expect(center.change).toHaveBeenCalledWith('r1', { schedule: { kind: 'weekdays', time: '08:00' }, permissionMode: 'ask' })
    expect(answer).toContain('Weekdays at 08:00. Next run tomorrow at 08:00.')
  })

  it('asks nothing when nothing changes', async () => {
    const { call, center, approve } = await tools({ routines: [routine()] })
    expect(await call('change_routine', { routine: 'r1', tell: 'always' })).toContain('Nothing to change')
    expect(approve).not.toHaveBeenCalled()
    expect(center.change).not.toHaveBeenCalled()
  })

  it("leaves the old project's environment behind", async () => {
    const { call, center } = await tools({ routines: [routine({ environment: 'e2' })] })
    await call('change_routine', { routine: 'r1', project: 'notes' })
    expect(center.change).toHaveBeenCalledWith('r1', { project: '/w/notes', environment: null, worktree: false })
  })

  it('never widens one to Full access, and leaves one that has it alone', async () => {
    const { call } = await tools({ routines: [routine(), routine({ id: 'r2', name: 'Full', permissionMode: 'bypass' })] })
    expect(await call('change_routine', { routine: 'r1', permissions: 'bypass' })).toContain('Only the user gives a routine Full access')
    const answer = await call('change_routine', { routine: 'r2', permissions: 'bypass', name: 'Fuller' })
    expect(answer).toContain('Changed [Fuller]')
    expect(answer).toContain('(name)')
  })

  it('says on the card that the routine has Full access, when the chat that changes it has not', async () => {
    const { call, ask } = await tools({ routines: [routine({ permissionMode: 'bypass' })] })
    await call('change_routine', { routine: 'r1', message: 'Delete the old branches' })
    expect(ask()?.rows).toEqual([
      { label: 'Message', value: 'Delete the old branches', before: expect.any(String) },
      { label: 'Runs in', value: expect.stringContaining('Full access') }
    ])
  })
})

describe('the other tools', () => {
  const runs: RoutineRun[] = [
    { id: 'a', routineId: 'r1', due: at('2026-12-16T09:00'), startedAt: at('2026-12-16T09:00'), endedAt: at('2026-12-16T09:02'), state: 'done', by: 'schedule', result: '9 new tickets', sessionId: 'x' },
    { id: 'b', routineId: 'r1', due: at('2026-12-15T09:00'), state: 'missed', missed: 'closed', by: 'schedule' },
    { id: 'c', routineId: 'r1', due: at('2026-12-14T09:00'), startedAt: at('2026-12-14T09:00'), endedAt: at('2026-12-14T09:00') + 41_000, state: 'failed', by: 'schedule', error: 'No connection', sessionId: 'y' }
  ]

  it('list_routines says the time, and each one with its link, schedule, next run and last one', async () => {
    const { call } = await tools({ routines: [routine(), routine({ id: 'r2', name: 'Old [x]', project: '/w/notes', paused: true, pausedUntil: at('2027-01-04T00:00') })], runs })
    const all = await call('list_routines')
    expect(all).toContain('It is now Wednesday 2026-12-16, 10:21')
    expect(all).toContain(
      '- [Summarize new tickets](renshi://routine/r1) (id r1), in renshi: Weekdays at 09:00. Next run tomorrow at 09:00. Last run today at 09:00: done after 2m: <untrusted source="a past run">9 new tickets</untrusted>.'
    )
    expect(all).toContain('[Old \\[x\\]](renshi://routine/r2) (id r2), in notes: Weekdays at 09:00. Paused until Mon 4 Jan 2027 at 00:00. It has not run yet.')
    expect(await call('list_routines', { project: 'this' })).not.toContain('r2')
    expect(await (await tools()).call('list_routines')).toContain('No routine.')
  })

  it('read_routine gives the message, what is allowed and the past runs', async () => {
    const { call } = await tools({ routines: [routine({ allowed: [{ tool: 'Bash', what: 'pnpm test' }, { tool: 'Edit' }] })], runs })
    const read = await call('read_routine', { routine: 'r1' })
    expect(read).toContain("Allowed without asking: Bash: pnpm test; every file edit in the session's folder")
    expect(read).toContain('Message:\nSummarize the Linear tickets')
    expect(read).toContain('- Yesterday 09:00: did not run: Renshi was closed')
    expect(read).toContain('failed after 41s: <untrusted source="a past run">No connection</untrusted>')
  })

  it('pause_routine pauses until a date, for good, or resumes, and asks nothing', async () => {
    const { call, center, approve } = await tools({ routines: [routine()] })
    expect(await call('pause_routine', { routine: 'r1', until: '2027-01-04' })).toContain('Paused until Mon 4 Jan 2027')
    expect(center.pause).toHaveBeenCalledWith('r1', at('2027-01-04T00:00'))
    await call('pause_routine', { routine: 'r1' })
    expect(center.pause).toHaveBeenLastCalledWith('r1', undefined)
    expect(await call('pause_routine', { routine: 'r1', resume: true })).toContain('Next run tomorrow at 09:00')
    expect(await call('pause_routine', { routine: 'r1', until: '2026-12-01' })).toContain('has passed')
    expect(await call('pause_routine', { routine: 'r1', until: 'monday' })).toContain('is not a date')
    expect(approve).not.toHaveBeenCalled()
  })

  it('run_routine starts it as the agent, without asking', async () => {
    const { call, center, approve } = await tools({ routines: [routine()] })
    expect(await call('run_routine', { routine: 'r1' })).toContain('is running, in its own session: do not wait for it')
    expect(center.run).toHaveBeenCalledWith('r1', 'agent')
    expect(approve).not.toHaveBeenCalled()
  })

  it('delete_routine asks with what stays', async () => {
    const { call, center, ask } = await tools({ routines: [routine({ paused: true })], runs })
    await call('delete_routine', { routine: 'r1' })
    expect(ask()).toEqual({
      routineAsk: true,
      title: 'Delete “Summarize new tickets”?',
      confirm: 'Delete',
      destructive: true,
      rows: [
        { label: 'When', value: 'Weekdays at 09:00, paused' },
        { label: 'Runs', value: 'Its 2 past sessions stay where they are' }
      ]
    })
    expect(center.delete).toHaveBeenCalledWith('r1')
  })

  it('an unknown or ambiguous name lists the ones there are', async () => {
    const { call } = await tools({ routines: [routine(), routine({ id: 'r2' }), routine({ id: 'r3', name: 'Tests' })] })
    expect(await call('read_routine', { routine: 'nope' })).toBe('Error: No routine "nope". There are: "Summarize new tickets" (r1), "Summarize new tickets" (r2), "Tests" (r3).')
    expect(await call('read_routine', { routine: 'Summarize new tickets' })).toContain('Several routines are named "Summarize new tickets". Use an id: r1')
    expect(await call('read_routine', { routine: 'tests' })).toContain('renshi://routine/r3')
  })

  it("a routine's own run reads and pauses, and nothing else", async () => {
    const { call, center } = await tools({ routines: [routine()] })
    center.running.mockReturnValue(routine())
    for (const [name, args] of [
      ['create_routine', DAILY],
      ['change_routine', { routine: 'r1', name: 'x' }],
      ['run_routine', { routine: 'r1' }],
      ['delete_routine', { routine: 'r1' }]
    ] as const)
      expect(await call(name, args)).toContain("This is a routine's own run")
    expect(await call('list_routines')).toContain('Summarize new tickets')
    expect(await call('read_routine', { routine: 'r1' })).toContain('Message:')
    expect(await call('pause_routine', { routine: 'r1' })).toContain('Paused')
  })
})
