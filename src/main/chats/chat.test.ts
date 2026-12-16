import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Attachable } from '../../shared/attachables'
import type { Settings } from '../../shared/app-settings'
import type { VariableScope } from '../../shared/variables'
import { FIXTURES } from '../../shared/attachables/test-fixtures'
import type { AppsHost } from '../../features/apps/main'
import type { BackgroundTask } from '../../shared/core/agents'
import type { TranscriptItem } from '../../shared/core/transcript'
import { DEFAULT_SETTINGS } from '../../shared/settings'
import type { ChatId } from '../../shared/core/ids'
import { FolderWrites } from './folder-writes'
import { fakeChatHost, type FakeChatHostOptions } from './test-host'

/**
 * The chat on its own: a fake host (session, ledger, app, events) and fake runners, so the queue, Stop, approvals and
 * restarts are driven turn by turn. Timers are fake (item events are throttled). Electron and telemetry come in
 * through feature entries the chat builds (browsers, apps), not through the chat: mocked like mcp.test. A new
 * transitive Electron import fails here loudly and needs a line below.
 */

vi.mock('electron', () => ({ app: { getPath: () => '/tmp/renshi-test', getAppPath: () => '/tmp/renshi-test', isPackaged: false, getVersion: () => '0' } }))
const tracked: Array<[string, Record<string, unknown>]> = []
vi.mock('../telemetry', () => ({ track: (event: string, properties: Record<string, unknown>) => tracked.push([event, properties]), appLog: { error: () => {}, line: () => {} } }))
let settings: Settings = structuredClone(DEFAULT_SETTINGS)
vi.mock('../settings/store', () => ({ getSettings: () => settings }))
// The apps' modules start workers and read Electron at load; the chat only calls them when an app is used. The
// connectors come from the host; the briefing asks the projects for the project (a git one).
vi.mock('../../features/notifications/main', () => ({}))
vi.mock('../projects/projects', () => ({ getProject: () => ({ path: '/work/shop', name: 'shop', addedAt: 0, git: true }) }))
// What an installed app's manifest says of its items (the briefing's line on them).
vi.mock('../../features/apps/main/build/compile', async (original) => ({ ...(await original<object>()), readManifest: () => ({ name: 'Linear', pages: [{ name: 'Issue', path: '/issues/:key' }] }) }))

const { Chat, freezeChatProfile } = await import('./chat')
const { configureApps } = await import('../../features/apps/main')
configureApps({ settings: () => settings } as unknown as AppsHost)

/** Lets the chat's promises run (a queued message goes out from a turn's end without being awaited). */
const flush = async () => {
  for (let i = 0; i < 20; i++) await Promise.resolve()
}

function open(options: FakeChatHostOptions = {}) {
  const fake = fakeChatHost(options)
  const chat = new Chat(fake.meta, fake.data, fake.host)
  /** The words each runner was sent, runner by runner. */
  const sent = () => fake.runners.map((r) => r.sent.map((m) => m.text))
  const runner = () => fake.runners.at(-1)!
  const items = <K extends TranscriptItem['kind']>(kind: K) => chat.items.filter((i): i is Extract<TranscriptItem, { kind: K }> => i.kind === kind)
  return { ...fake, chat, sent, runner, items }
}

const unsentUpload = (id: string): Attachable => ({ ...FIXTURES.find((f) => f.id === 'up-text')!, id, dir: `/nowhere/uploads/${id}` }) as Attachable

beforeEach(() => {
  vi.useFakeTimers()
  settings = structuredClone(DEFAULT_SETTINGS)
})
afterEach(() => {
  vi.useRealTimers()
})

describe("a draft's first message", () => {
  it('shows at once, waits for its session, then goes out as the same item', async () => {
    let made = () => {}
    const t = open({ attachables: [unsentUpload('a'), unsentUpload('b')], place: () => new Promise((resolve) => (made = resolve)) })
    t.chat.attached.push('a', 'b')
    const sending = t.chat.send([{ text: 'Look at ' }, { artifactId: 'a' }])
    await flush()
    expect(t.items('user')).toMatchObject([{ text: expect.stringContaining('Look at'), artifacts: [{ id: 'a' }, { id: 'b' }] }])
    expect(t.meta.status).toBe('running')
    expect(t.chat.attached).toEqual([])
    expect(t.runners).toEqual([])
    // A second Send never makes a second session, nor a queued message.
    await expect(t.chat.send([{ text: 'Again' }])).rejects.toThrow('already being sent')
    expect(t.chat.queue).toEqual([])

    const { id } = t.items('user')[0]
    made()
    await sending
    expect(t.callsOf('session.place')).toEqual([{ words: expect.stringContaining('Look at'), parts: [{ text: 'Look at ' }, { artifactId: 'a' }, { artifactId: 'b' }] }])
    expect(t.items('user').map((i) => i.id)).toEqual([id])
    expect(t.callsOf('ledger.markSent')).toEqual([['a', 'b']])
    expect(t.sent()).toHaveLength(1)
    t.runner().finish()
    await t.chat.send([{ text: 'Next' }])
    expect(t.callsOf('session.place')).toHaveLength(1)
  })

  it('comes back whole when its session could not be made, and can be sent again', async () => {
    const answers = [() => Promise.reject(new Error('fatal: no space')), () => Promise.resolve()]
    const t = open({ attachables: [unsentUpload('a')], place: () => answers.shift()!() })
    t.chat.attached.push('a')
    await expect(t.chat.send([{ text: 'Hello' }])).rejects.toThrow('fatal: no space')
    expect(t.chat.items).toEqual([])
    expect(t.chat.attached).toEqual(['a'])
    expect(t.meta.status).toBe('idle')
    expect(t.callsOf('emit.state')).toMatchObject([{ sessionId: 's1', chatId: 's1-c1', state: { items: [], attached: ['a'] } }])
    expect(t.runners).toEqual([])
    await t.chat.send([{ text: 'Hello' }])
    expect(t.items('user')).toHaveLength(1)
    expect(t.sent()).toHaveLength(1)
  })

  it('is refused when empty, and names the session after its attachments when it has no words', async () => {
    const t = open({ attachables: [unsentUpload('a')], place: async () => {} })
    await expect(t.chat.send([{ text: '  ' }])).rejects.toThrow('Write a message or attach something first.')
    expect(t.callsOf('session.place')).toEqual([])
    t.chat.attached.push('a')
    await t.chat.send([])
    expect(t.callsOf('session.place')).toMatchObject([{ words: expect.stringMatching(/\S/) }])
  })

  it('an error once its session exists is a notice in the turn, never a second copy of the message', async () => {
    const t = open({ place: async () => {}, beforeSend: () => { throw new Error('disk') } })
    await t.chat.send([{ text: 'Hello' }])
    expect(t.items('user')).toHaveLength(1)
    expect(t.meta.status).not.toBe('running')
  })

  it('a Stop while its session is made keeps the message and starts no agent', async () => {
    let made = () => {}
    const t = open({ place: () => new Promise((resolve) => (made = resolve)) })
    const sending = t.chat.send([{ text: 'Hello' }])
    await flush()
    await t.chat.interrupt()
    made()
    await sending
    expect(t.items('user')).toHaveLength(1)
    expect(t.runners).toEqual([])
    expect(t.meta.status).not.toBe('running')
  })
})

describe('the frozen profile', () => {
  it('keeps the `tools` older versions read: all on with a profile, all off with "No profile"', () => {
    const meta = (profile: string) => ({ id: 's1-c1', profile }) as unknown as Parameters<typeof freezeChatProfile>[0]
    const general = meta('builtin:general')
    expect(freezeChatProfile(general)).toBe(true)
    expect(general.profileSnapshot).toMatchObject({ id: 'builtin:general', tools: { browser: true, results: true, artifacts: true } })
    const none = meta('none')
    freezeChatProfile(none)
    expect(none.profileSnapshot).toMatchObject({ id: 'none', tools: { browser: false, results: false, artifacts: false } })
  })
})

describe('the queue', () => {
  it('keeps a message sent while the agent works and sends it at the turn end', async () => {
    const t = open()
    await t.chat.send([{ text: 'First' }])
    expect(t.meta.status).toBe('running')
    await t.chat.send([{ text: 'Second' }])
    expect(t.chat.queue.map((m) => m.parts)).toEqual([[{ text: 'Second' }]])
    expect(t.sent()).toEqual([['First']])
    // The queue event goes before the attachables' (the tray, then the pills).
    const order = t.calls.map(([n]) => n).filter((n) => n === 'emit.queue' || n === 'ledger.changed')
    expect(order).toEqual(['emit.queue', 'ledger.changed'])

    t.runner().finish()
    await flush()
    expect(t.sent()).toEqual([['First', 'Second']])
    expect(t.chat.queue).toEqual([])
    expect(t.meta.status).toBe('running')
    // The queue carried on: no "finished" banner between the two turns.
    expect(t.callsOf('app.notify')).toEqual([])
  })

  it('Send now stops the turn, sends that message first, and the queue carries on', async () => {
    const t = open()
    await t.chat.send([{ text: 'First' }])
    await t.chat.send([{ text: 'Later' }])
    await t.chat.send([{ text: 'Urgent' }])
    const urgent = t.chat.queue[1]
    await t.chat.sendQueuedNow(urgent.id)
    await flush()
    expect(t.runner().interrupts).toBe(1)
    expect(t.items('turn-end').at(-1)).toMatchObject({ stopped: true })
    expect(t.sent()).toEqual([['First', 'Urgent']])
    expect(t.data.queuePaused).toBeUndefined()

    t.runner().finish()
    await flush()
    expect(t.sent()).toEqual([['First', 'Urgent', 'Later']])
  })

  it('Stop pauses the queue and Resume sends it', async () => {
    const t = open()
    await t.chat.send([{ text: 'First' }])
    await t.chat.send([{ text: 'Next' }])
    await t.chat.interrupt()
    await flush()
    expect(t.meta.status).toBe('idle')
    expect(t.data.queuePaused).toBe(true)
    expect(t.callsOf('emit.queue').at(-1)).toMatchObject({ paused: true })
    expect(t.sent()).toEqual([['First']])

    t.chat.resumeQueue()
    await flush()
    expect(t.sent()).toEqual([['First', 'Next']])
    expect(t.data.queuePaused).toBeUndefined()
  })

  it('an error pauses the queue too, and the banner says so', async () => {
    const t = open()
    await t.chat.send([{ text: 'First' }])
    await t.chat.send([{ text: 'Next' }])
    t.runner().finish('The model is overloaded')
    await flush()
    expect(t.meta.status).toBe('error')
    expect(t.data.queuePaused).toBe(true)
    expect(t.items('notice').at(-1)).toMatchObject({ level: 'error', text: 'The model is overloaded' })
    expect(t.callsOf('app.notify')).toEqual([{ kind: 'finish', text: 'Stopped with an error: The model is overloaded' }])
    expect(t.sent()).toEqual([['First']])
  })

  it('a turn is counted with the agent’s version, and a failed one with what its error is about, never its words', async () => {
    const t = open()
    const turns = async (error?: string) => {
      await t.chat.send([{ text: 'Go' }])
      t.runner().finish(error)
      await flush()
      return tracked.filter(([event]) => event === 'agent_turn_ended').at(-1)?.[1]
    }
    expect(await turns()).toMatchObject({ outcome: 'done', agent_version: '1.2.3', error_cause: undefined })
    expect(await turns('Too many requests for /Users/me/secret')).toMatchObject({ outcome: 'error', error_cause: 'limit' })
    const failed = await turns('Could not read /Users/me/secret')
    expect(failed).toMatchObject({ outcome: 'error', error_cause: 'unknown' })
    expect(JSON.stringify(failed)).not.toContain('secret')
  })

  it('a failed turn says under its error what the version of its agent may have to do with it', async () => {
    const asked: unknown[][] = []
    let fail = false
    const t = open({
      errorNote: (...args) => {
        asked.push(args)
        return args[2] ? undefined : 'You have a newer version.'
      },
      beforeSend: () => {
        if (fail) throw new Error('Disk full')
      }
    })
    await t.chat.send([{ text: 'First' }])
    t.runner().finish('Unknown event')
    await flush()
    expect(t.items('notice').at(-1)).toMatchObject({ level: 'error', text: 'Unknown event', note: 'You have a newer version.' })
    // Renshi failed before the agent was asked anything.
    await t.chat.send([{ text: 'Second' }])
    await t.chat.send([{ text: 'Third' }])
    fail = true
    t.runner().finish()
    await flush()
    expect(t.items('notice').at(-1)).toMatchObject({ level: 'error', text: 'Disk full' })
    expect(t.items('notice').at(-1)).not.toHaveProperty('note')
    expect(asked).toEqual([
      ['claude', 'Unknown event', undefined],
      ['claude', 'Disk full', 'renshi']
    ])
  })

  it('a queued message that fails before it goes out is kept first in the queue, which pauses', async () => {
    let fail = false
    const t = open({
      beforeSend: () => {
        if (fail) {
          fail = false
          throw new Error('Disk full')
        }
      }
    })
    await t.chat.send([{ text: 'First' }])
    await t.chat.send([{ text: 'Second' }])
    await t.chat.send([{ text: 'Third' }])
    fail = true
    t.runner().finish()
    await flush()
    expect(t.chat.queue.map((m) => m.parts)).toEqual([[{ text: 'Second' }], [{ text: 'Third' }]])
    expect(t.data.queuePaused).toBe(true)
    expect(t.meta.status).toBe('error')
    expect(t.items('notice')).toEqual([expect.objectContaining({ level: 'error', text: 'Disk full' })])
    expect(t.items('user').map((i) => i.text)).toEqual(['First'])
    expect(t.sent()).toEqual([['First']])

    t.chat.resumeQueue()
    await flush()
    expect(t.sent()).toEqual([['First', 'Second']])
  })

  it('a message sent directly that fails before it goes out keeps its attachments and rejects', async () => {
    const t = open({
      attachables: [unsentUpload('u1')],
      beforeSend: () => {
        throw new Error('Disk full')
      }
    })
    t.chat.attached = ['u1']
    await expect(t.chat.send([{ text: 'Look' }])).rejects.toThrow('Disk full')
    expect(t.chat.attached).toEqual(['u1'])
    expect(t.meta.status).toBe('idle')
    expect(t.items('user')).toEqual([])
    expect(t.items('turn-end')).toEqual([])
  })

  it('a deleted attachable leaves the queued messages', async () => {
    const t = open({ attachables: [unsentUpload('u1')] })
    await t.chat.send([{ text: 'First' }])
    await t.chat.send([{ text: 'See ' }, { artifactId: 'u1' }])
    const before = t.callsOf('emit.queue').length
    t.chat.forgetArtifact('u1')
    expect(t.chat.queue[0].parts).toEqual([{ text: 'See ' }])
    expect(t.callsOf('emit.queue')).toHaveLength(before + 1)
    // Nothing of its own: no event.
    t.chat.forgetArtifact('u1')
    expect(t.callsOf('emit.queue')).toHaveLength(before + 1)
  })
})

describe('a message going out', () => {
  it('keeps its side effects in order, and a sent upload survives the sweep while a detached one goes', async () => {
    const t = open({ attachables: [unsentUpload('u1'), unsentUpload('u2')] })
    t.chat.attached = ['u1']
    await t.chat.send([{ text: 'Here is the log' }])

    const effects = [
      'session.beforeSend',
      'emit.item',
      'ledger.markSent',
      'ledger.changed',
      'ledger.sweepDetached',
      'session.adoptTitle',
      'session.beforeFirstSend',
      'agent.createRunner'
    ]
    const seen = t.calls.map(([n]) => n).filter((n) => effects.includes(n))
    expect([...new Set(seen)]).toEqual(effects)
    expect(t.callsOf('session.beforeSend')).toEqual([['u1']])
    expect(t.items('user')[0]).toMatchObject({ text: 'Here is the log', artifacts: [{ id: 'u1' }] })
    expect(t.ledger.list.map((a) => a.id)).toEqual(['u1'])
    expect(t.ledger.find('u1')).toMatchObject({ sent: true })
    expect(t.chat.attached).toEqual([])
    expect(t.runner().sent[0].text).toContain('# Attachment 1 · ')
  })

  it("carries the session slices' Catch-up notes before the words, each time they have one", async () => {
    const note = 'The user renamed .renshi/sessions/s1/artifacts/suite/a.md to .renshi/sessions/s1/artifacts/suite/b.md.'
    const notes = [note, '']
    const t = open({ sliceNotes: () => notes.shift() ?? '' })
    await t.chat.send([{ text: 'Go on' }])
    t.runner().finish()
    await flush()
    await t.chat.send([{ text: 'Again' }])
    expect(t.sent()).toEqual([[`${note}\n\nGo on`, 'Again']])
  })

  it('Stop while the setup script runs ends the turn without sending', async () => {
    let setupDone!: () => void
    const t = open({ beforeFirstSend: () => new Promise<void>((resolve) => (setupDone = resolve)) })
    const sending = t.chat.send([{ text: 'Start' }])
    await flush()
    await t.chat.interrupt()
    setupDone()
    await sending
    expect(t.runners).toEqual([])
    expect(t.items('user')).toHaveLength(1)
    expect(t.items('turn-end')).toEqual([expect.objectContaining({ stopped: true })])
    expect(t.meta.status).toBe('idle')
  })
})

describe('a turn ending', () => {
  it('marks the tool calls still running as stopped after Stop', async () => {
    const t = open()
    await t.chat.send([{ text: 'Go' }])
    t.chat.upsert({ id: 't1', kind: 'tool', name: 'Bash', input: { command: 'sleep 60' }, status: 'running', ts: 0 })
    await t.chat.interrupt()
    expect(t.items('tool')).toEqual([expect.objectContaining({ id: 't1', status: 'error', output: 'Did not finish.', stopped: true })])
    expect(t.items('turn-end')).toEqual([expect.objectContaining({ stopped: true })])
  })

  it('a running call ends as a failure, not stopped, when the turn ends by itself', async () => {
    const t = open()
    await t.chat.send([{ text: 'Go' }])
    t.chat.upsert({ id: 't1', kind: 'tool', name: 'Bash', input: {}, status: 'running', ts: 0 })
    t.runner().finish()
    expect(t.items('tool')[0]).toMatchObject({ status: 'error', output: 'Did not finish.' })
    expect(t.items('tool')[0]).not.toHaveProperty('stopped')
  })

  it('is unread when the chat is not on screen, and tells the user it finished', async () => {
    const t = open()
    await t.chat.send([{ text: 'Go' }])
    t.runner().finish()
    expect(t.meta.unread).toBe(true)
    expect(t.meta.status).toBe('idle')
    expect(t.callsOf('app.notify')).toEqual([{ kind: 'finish', text: 'Finished.' }])
    expect(t.callsOf('session.turnEnded')).toHaveLength(1)
  })

  it('stays read on screen', async () => {
    const t = open({ onScreen: true })
    await t.chat.send([{ text: 'Go' }])
    t.runner().finish()
    expect(t.meta.unread).toBeUndefined()
  })

  it('throttles streamed items to one event per 60 ms, then sends the latest', async () => {
    const t = open()
    await t.chat.send([{ text: 'Go' }])
    const before = t.callsOf('emit.item').length
    t.chat.upsert({ id: 'a1', kind: 'assistant', text: 'Hel', ts: 0, streaming: true }, { throttle: true })
    t.chat.upsert({ id: 'a1', kind: 'assistant', text: 'Hello', ts: 0, streaming: true }, { throttle: true })
    expect(t.callsOf('emit.item')).toHaveLength(before)
    vi.advanceTimersByTime(60)
    expect(t.callsOf('emit.item').slice(before)).toEqual([expect.objectContaining({ item: expect.objectContaining({ text: 'Hello' }) })])
  })
})

describe('tool results', () => {
  // How a runner ends a call or says it went on in the background (RunnerHost).
  const end = (t: ReturnType<typeof open>, id: string, status: 'done' | 'error', output?: string, parent?: string) =>
    t.chat.toolEnded(id, { status, ...(output !== undefined && { output }), ...(parent && { parent }) })
  const inBackground = (t: ReturnType<typeof open>, id: string) => t.chat.toolInBackground(id)
  const bash = { id: 't1', kind: 'tool' as const, name: 'Bash', input: { command: 'ls' }, status: 'running' as const, ts: 1 }

  it('a result keeps the row’s name, input and time, and goes out as one item event', async () => {
    const t = open()
    await t.chat.send([{ text: 'Go' }])
    t.chat.upsert(bash)
    const mark = t.calls.length
    end(t, 't1', 'done', 'a\nb')
    const row = { ...bash, status: 'done', output: 'a\nb' }
    expect(t.items('tool')).toEqual([row])
    expect(t.calls.slice(mark)).toEqual([['session.saveChat'], ['emit.item', { sessionId: 's1', chatId: 's1-c1', item: row }]])
  })

  it('a result without output keeps the output the row had', async () => {
    const t = open()
    await t.chat.send([{ text: 'Go' }])
    t.chat.upsert({ ...bash, output: 'partial' })
    end(t, 't1', 'error')
    expect(t.items('tool')).toEqual([{ ...bash, status: 'error', output: 'partial' }])
  })

  it('a call in the background only gets the flag', async () => {
    const t = open()
    await t.chat.send([{ text: 'Go' }])
    t.chat.upsert({ ...bash, output: 'started' })
    const mark = t.calls.length
    inBackground(t, 't1')
    const row = { ...bash, output: 'started', background: true }
    expect(t.items('tool')).toEqual([row])
    expect(t.calls.slice(mark)).toEqual([['session.saveChat'], ['emit.item', { sessionId: 's1', chatId: 's1-c1', item: row }]])
  })

  it('a call the chat never saw is a nameless row', async () => {
    const t = open()
    await t.chat.send([{ text: 'Go' }])
    end(t, 'x1', 'done', 'late', 'task9')
    inBackground(t, 'x2')
    expect(t.items('tool')).toEqual([
      { id: 'x1', kind: 'tool', name: '', input: undefined, status: 'done', output: 'late', ts: expect.any(Number), parent: 'task9' },
      { id: 'x2', kind: 'tool', name: '', input: undefined, status: 'running', ts: expect.any(Number), background: true }
    ])
  })

  it('a call cut off by Stop reads as stopped, one that finished does not', async () => {
    const t = open({ runner: { endOnInterrupt: false } })
    await t.chat.send([{ text: 'Go' }])
    t.chat.upsert(bash)
    t.chat.upsert({ ...bash, id: 't2' })
    await t.chat.interrupt()
    end(t, 't1', 'error', 'Interrupted')
    end(t, 't2', 'done', 'ok')
    expect(t.items('tool')).toEqual([
      { ...bash, status: 'error', output: 'Interrupted', stopped: true },
      { ...bash, id: 't2', status: 'done', output: 'ok' }
    ])
  })

  it('a subagent the user stopped reads as stopped, not failed', async () => {
    const t = open()
    await t.chat.send([{ text: 'Go' }])
    t.chat.upsert({ ...bash, id: 'task1', name: 'Agent' })
    await t.chat.stopSubagent('task1')
    end(t, 'task1', 'error', 'stopped by the user')
    expect(t.items('tool')[0]).toMatchObject({ status: 'error', stopped: true })
  })
})

describe('approvals', () => {
  it('shows a request, then resolves it before the chat stops waiting', async () => {
    const t = open()
    const answer = t.chat.requestPermission('Bash', { command: 'rm -rf build' }, true, new AbortController().signal)
    const [request] = t.callsOf('emit.permission') as Array<{ request: { id: string; toolName: string } }>
    expect(request.request.toolName).toBe('Bash')
    expect(t.meta.waiting).toBe(true)
    expect(t.callsOf('app.notify')).toEqual([{ kind: 'approval', text: 'Needs your approval to use Bash.' }])
    expect(t.chat.state().permissions).toHaveLength(1)

    const mark = t.calls.length
    t.chat.permissions.get(request.request.id)!.resolve('always')
    expect(await answer).toBe('always')
    expect(t.calls.slice(mark).map(([n]) => n)).toEqual(['emit.permissionResolved', 'session.touch'])
    expect(t.meta.waiting).toBe(false)
  })

  it('an aborted request is a denial', async () => {
    const t = open()
    const abort = new AbortController()
    const answer = t.chat.requestPermission('Edit', {}, false, abort.signal)
    abort.abort()
    expect(await answer).toBe('deny')
    expect(t.chat.permissions.size).toBe(0)
  })

  it('a turn ending denies every request still open', async () => {
    const t = open()
    await t.chat.send([{ text: 'Go' }])
    const signal = new AbortController().signal
    const answers = [t.chat.requestPermission('Bash', {}, true, signal), t.chat.requestPermission('Edit', {}, true, signal)]
    t.runner().finish()
    expect(await Promise.all(answers)).toEqual(['deny', 'deny'])
    expect(t.meta.waiting).toBe(false)
  })
})

describe("running the project's code (Renshi's test and setup tools)", () => {
  const RUN = 'mcp__qa__run_tests'
  const ask = (t: ReturnType<typeof open>) => t.chat.approveProjectCode(RUN, { change: 'Run 2 test cases' }, new AbortController().signal)
  /** An edit, shell or read call of the agent that ended. */
  const called = (t: ReturnType<typeof open>, name: string) => {
    const id = `${name}-${t.chat.items.length}`
    t.chat.upsert({ id, kind: 'tool', name, input: {}, status: 'running', ts: 1 })
    t.chat.toolEnded(id, { status: 'done' })
  }
  /** The questions asked so far, and an answer to the last one. */
  const asked = (t: ReturnType<typeof open>) => t.callsOf('emit.permission') as Array<{ request: { id: string; toolName: string; canAlwaysAllow: boolean } }>
  const answer = async (t: ReturnType<typeof open>, response: 'allow' | 'always' | 'deny') => {
    await flush()
    t.chat.permissions.get(asked(t).at(-1)!.request.id)!.resolve(response)
  }

  it.each(['ask', 'acceptEdits'] as const)('in %s, asks once after the agent changed files, with Allow for this chat', async (permissionMode) => {
    const t = open({ chat: { permissionMode } })
    expect(await ask(t)).toBe(true)
    called(t, 'Read')
    expect(await ask(t)).toBe(true)
    expect(asked(t)).toHaveLength(0)

    called(t, 'Edit')
    const first = ask(t)
    await answer(t, 'allow')
    expect(await first).toBe(true)
    expect(asked(t)).toEqual([{ sessionId: 's1', chatId: 's1-c1', request: expect.objectContaining({ toolName: RUN, canAlwaysAllow: true }) }])
    // Nothing changed since the Allow: the next run does not ask.
    expect(await ask(t)).toBe(true)
    expect(asked(t)).toHaveLength(1)

    called(t, 'Bash')
    const second = ask(t)
    await answer(t, 'always')
    expect(await second).toBe(true)
    called(t, 'Write')
    called(t, 'Shell')
    expect(await ask(t)).toBe(true)
    expect(asked(t)).toHaveLength(2)
  })

  it('a denial runs nothing and asks again next time', async () => {
    const t = open({ chat: { permissionMode: 'acceptEdits' } })
    called(t, 'Edit files')
    const first = ask(t)
    await answer(t, 'deny')
    expect(await first).toBe(false)
    const second = ask(t)
    await answer(t, 'allow')
    expect(await second).toBe(true)
    expect(asked(t)).toHaveLength(2)
  })

  it('a file the agent saved with its browser tools counts as a change', async () => {
    const t = open({ chat: { permissionMode: 'acceptEdits' } })
    await t.chat.browsers.createServer().catch(() => {})
    const [target] = t.callsOf('agent.browserServer') as Array<{ wrote(): void }>
    target.wrote()
    const run = ask(t)
    await answer(t, 'allow')
    expect(await run).toBe(true)
    expect(asked(t)).toHaveLength(1)
  })

  it.each(['auto', 'bypass'] as const)('never asks in %s', async (permissionMode) => {
    const t = open({ chat: { permissionMode } })
    called(t, 'Edit')
    called(t, 'Bash')
    expect(await ask(t)).toBe(true)
    expect(asked(t)).toHaveLength(0)
  })

  /** Two chats working in one folder (two sessions in the project folder, or two chats of one session). */
  const twoChats = (a: 'ask' | 'acceptEdits' | 'bypass', b: 'ask' | 'acceptEdits' | 'bypass') => {
    const writes = new FolderWrites()
    return [
      open({ writes, chat: { permissionMode: a } }),
      open({ writes, chat: { id: 's2-c1' as ChatId, sessionId: 's2', permissionMode: b }, session: { id: 's2' } })
    ]
  }

  it("another chat's change in the folder makes the next run ask, whatever that chat's mode", async () => {
    const [a, b] = twoChats('bypass', 'acceptEdits')
    called(a, 'Write')
    const run = ask(b)
    await answer(b, 'allow')
    expect(await run).toBe(true)
    expect(asked(b)).toHaveLength(1)
    // The Allow covered the folder's changes so far, in every chat.
    const [c, d] = twoChats('ask', 'ask')
    called(c, 'Edit')
    const first = ask(d)
    await answer(d, 'allow')
    await first
    expect(await ask(c)).toBe(true)
    expect(asked(c)).toHaveLength(0)
  })

  it("Allow for this chat covers its own agent's changes, not another chat's", async () => {
    const [a, b] = twoChats('ask', 'ask')
    called(a, 'Edit')
    const first = ask(a)
    await answer(a, 'always')
    await first
    called(a, 'Bash')
    expect(await ask(a)).toBe(true)
    expect(asked(a)).toHaveLength(1)

    called(b, 'Write')
    const second = ask(a)
    await answer(a, 'allow')
    expect(await second).toBe(true)
    expect(asked(a)).toHaveLength(2)
    expect(asked(b)).toHaveLength(0)
  })

  it('a change made while the user is asked is not covered by that answer', async () => {
    const [a, b] = twoChats('ask', 'ask')
    called(a, 'Edit')
    const run = ask(a)
    await flush()
    called(b, 'Bash')
    await answer(a, 'allow')
    await run
    const again = ask(a)
    await answer(a, 'allow')
    expect(await again).toBe(true)
    expect(asked(a)).toHaveLength(2)
  })
})

describe('what the sidebar reads off the chat', () => {
  it('says what the agent waits for: an approval, or an answer to its questions', async () => {
    const t = open()
    await t.chat.send([{ text: 'Go' }])
    const signal = new AbortController().signal
    const question = t.chat.askQuestions([{ question: 'Which browser?', options: [] }], signal)
    expect(t.meta).toMatchObject({ waiting: true, waitingFor: 'question' })
    const approval = t.chat.requestPermission('Bash', {}, true, signal)
    // The first request is the composer's card.
    expect(t.meta.waitingFor).toBe('question')
    const [ask] = t.chat.permissions.keys()
    t.chat.permissions.get(ask)!.resolve({ answers: [['Chrome']] })
    await question
    expect(t.meta).toMatchObject({ waiting: true, waitingFor: 'approval' })
    t.chat.permissions.values().next().value!.resolve('allow')
    await approval
    expect(t.meta.waiting).toBe(false)
    expect(t.meta.waitingFor).toBeUndefined()
  })

  it('times the turn: set when it starts, kept while it runs, cleared when it stops', async () => {
    const t = open()
    vi.setSystemTime(1_000)
    await t.chat.send([{ text: 'Go' }])
    expect(t.meta.turnStartedAt).toBe(1_000)
    vi.setSystemTime(5_000)
    t.chat.turnStarted()
    expect(t.meta.turnStartedAt).toBe(1_000)
    t.runner().finish()
    expect(t.meta.turnStartedAt).toBeUndefined()
  })

  it('copies the queue into the meta, and shows it without bumping the session', async () => {
    const t = open()
    await t.chat.send([{ text: 'First' }])
    await t.chat.send([{ text: 'Second' }])
    expect(t.meta).toMatchObject({ queued: 1 })
    expect(t.callsOf('session.metaChanged')).toHaveLength(1)
    await t.chat.interrupt()
    expect(t.meta).toMatchObject({ queued: 1, queuePaused: true })
    t.chat.removeQueued(t.chat.queue[0].id)
    expect(t.meta.queued).toBeUndefined()
    expect(t.meta.queuePaused).toBeUndefined()
  })

  it("moves the session's activity when a message is sent, the agent asks or stops, not while it streams", async () => {
    const t = open()
    await t.chat.send([{ text: 'Go' }])
    expect(t.callsOf('session.activity')).toEqual(['sent'])
    t.chat.upsert({ id: 'a1', kind: 'assistant', text: 'Working on it', ts: 0, streaming: true }, { throttle: true })
    t.chat.upsert({ id: 't1', kind: 'tool', name: 'Bash', input: {}, status: 'running', ts: 0 })
    expect(t.callsOf('session.activity')).toEqual(['sent'])
    const signal = new AbortController().signal
    void t.chat.requestPermission('Bash', {}, true, signal)
    void t.chat.requestPermission('Edit', {}, true, signal)
    // A second request while one waits is not a new ask.
    expect(t.callsOf('session.activity')).toEqual(['sent', 'asked'])
    await t.chat.send([{ text: 'Then this' }])
    t.runner().finish('Rate limited')
    expect(t.callsOf('session.activity')).toEqual(['sent', 'asked', 'sent', 'stopped'])
  })

  it('a failure between turns moves the activity too', () => {
    const t = open()
    t.chat.turnEnded('The agent process exited.')
    expect(t.meta.status).toBe('error')
    expect(t.callsOf('session.activity')).toEqual(['stopped'])
  })

  it('a message that never went out moves nothing', async () => {
    const t = open({ beforeSend: () => { throw new Error('That file is gone.') } })
    await expect(t.chat.send([{ text: 'Go' }])).rejects.toThrow('That file is gone.')
    expect(t.callsOf('session.activity')).toEqual([])
  })
})

describe('a new agent process', () => {
  it('a model change mid-turn the agent cannot take live starts a new process at the next message', async () => {
    const t = open()
    await t.chat.send([{ text: 'First' }])
    t.chat.configure({ effort: 'high' })
    await flush()
    expect(t.runners).toHaveLength(1)
    expect(t.runner().disposed).toBe(false)
    t.runner().finish()
    await t.chat.send([{ text: 'Second' }])
    expect(t.runners).toHaveLength(2)
    expect(t.runners[0].disposed).toBe(true)
    expect(t.sent()).toEqual([['First'], ['Second']])
  })

  it('a model change the agent takes live keeps the process', async () => {
    const t = open({ runner: { live: true } })
    await t.chat.send([{ text: 'First' }])
    t.chat.configure({ model: 'claude-sonnet-5' })
    await flush()
    t.runner().finish()
    await t.chat.send([{ text: 'Second' }])
    expect(t.runners).toHaveLength(1)
  })

  it('a message waits for what was just picked', async () => {
    let answer = () => {}
    const t = open({ runner: { live: true, takesChange: () => new Promise((resolve) => (answer = resolve)) } })
    await t.chat.send([{ text: 'First' }])
    t.runner().finish()
    await flush()
    t.chat.configure({ model: 'claude-sonnet-5' })
    const sent = t.chat.send([{ text: 'Second' }])
    await flush()
    expect(t.sent()).toEqual([['First']])
    answer()
    await sent
    expect(t.runner().changes).toHaveLength(1)
    expect(t.sent()).toEqual([['First', 'Second']])
  })

  it('a stale briefing that changed restarts Claude Code', async () => {
    const t = open()
    await t.chat.send([{ text: 'First' }])
    t.chat.briefingDelivered()
    t.runner().finish()
    settings.projects['/work/shop'] = { instructions: 'Use the staging API.' }
    t.chat.markBriefingStale()
    await t.chat.send([{ text: 'Second' }])
    expect(t.runners).toHaveLength(2)
    expect(t.runners[0].disposed).toBe(true)
    // The new process reports the briefing delivered when it starts (a real runner; the fake does not).
    expect(t.meta.briefingStale).toBe(true)
  })

  it('a stale mark that changed nothing is cleared, with no new process', async () => {
    const t = open()
    await t.chat.send([{ text: 'First' }])
    t.chat.briefingDelivered()
    t.runner().finish()
    t.chat.markBriefingStale()
    await t.chat.send([{ text: 'Second' }])
    expect(t.runners).toHaveLength(1)
    expect(t.meta.briefingStale).toBe(false)
  })

  it('Codex keeps its process for a stale briefing (its runner sends an update note)', async () => {
    const t = open({ chat: { provider: 'codex', model: 'gpt-6.1-sol' } })
    await t.chat.send([{ text: 'First' }])
    t.chat.briefingDelivered()
    t.runner().finish()
    settings.projects['/work/shop'] = { instructions: 'Use the staging API.' }
    t.chat.markBriefingStale()
    await t.chat.send([{ text: 'Second' }])
    expect(t.runners).toHaveLength(1)
    // The chat leaves the stale mark for Codex's runner to read.
    expect(t.meta.briefingStale).toBe(true)
  })

  it('Codex: the chat never compares the briefing itself, so a mark that changed nothing stays for its runner', async () => {
    const t = open({ chat: { provider: 'codex', model: 'gpt-6.1-sol' } })
    await t.chat.send([{ text: 'First' }])
    t.chat.briefingDelivered()
    t.runner().finish()
    t.chat.markBriefingStale()
    await t.chat.send([{ text: 'Second' }])
    expect(t.runners).toHaveLength(1)
    expect(t.meta.briefingStale).toBe(true)
  })

  it('variables set since the agent started: a new process, and the message says which', async () => {
    const t = open()
    await t.chat.send([{ text: 'First' }])
    t.runner().finish()
    settings.env = [{ key: 'API_TOKEN', value: 'secret-value' }]
    await t.chat.send([{ text: 'Second' }])
    expect(t.runners).toHaveLength(2)
    expect(t.runner().sent[0].text).toContain('Set since your last message: API_TOKEN')
    expect(t.runner().sent[0].text).not.toContain('secret-value')
  })

  it('another connection or key in Settings → Agents since the agent started: a new process', async () => {
    let connection = 'account'
    const t = open({ connection: () => connection })
    await t.chat.send([{ text: 'First' }])
    t.runner().finish()
    connection = 'api-key'
    await t.chat.send([{ text: 'Second' }])
    expect(t.runners).toHaveLength(2)
    expect(t.runners[0].disposed).toBe(true)
  })
})

describe('a chat’s model, options and permissions', () => {
  const modes = (t: ReturnType<typeof open>) => [t.meta.permissionMode, t.meta.chosenPermission]

  it('an old Codex chat saved with a mode Codex lacks opens Sandboxed, its choice kept for another agent', () => {
    const t = open({ chat: { provider: 'codex', model: 'gpt-6-sol', permissionMode: 'acceptEdits' } })
    expect(modes(t)).toEqual(['ask', 'acceptEdits'])
    t.chat.configure({ provider: 'claude' })
    expect(modes(t)).toEqual(['acceptEdits', undefined])
    expect(modes(open({ chat: { provider: 'deepseek', model: 'deepseek-flash', permissionMode: 'auto' } }))).toEqual(['ask', 'auto'])
    expect(modes(open({ chat: { provider: 'codex', model: 'gpt-6-sol', permissionMode: 'bypass' } }))).toEqual(['bypass', undefined])
  })

  it('a Codex chat whose choice was Auto runs Auto once it is Claude Code’s', () => {
    const t = open({ chat: { provider: 'codex', model: 'gpt-6-sol', permissionMode: 'ask', chosenPermission: 'auto' } })
    expect(modes(t)).toEqual(['ask', 'auto'])
    t.chat.configure({ provider: 'claude' })
    expect(modes(t)).toEqual(['auto', undefined])
  })

  it('a model without Auto runs Auto-accept edits, and the next one with it Auto again', async () => {
    const t = open({ chat: { permissionMode: 'auto' }, runner: { live: true } })
    await t.chat.send([{ text: 'First' }])
    t.chat.configure({ model: 'claude-haiku-4-5' })
    expect(modes(t)).toEqual(['acceptEdits', 'auto'])
    t.chat.configure({ model: 'claude-opus-5-5' })
    expect(modes(t)).toEqual(['auto', undefined])
    await flush()
    // The agent hears of the mode with the model.
    expect(t.runner().changes).toEqual([expect.objectContaining({ model: true, permissionMode: true }), expect.objectContaining({ model: true, permissionMode: true })])
    // A mode picked since replaces the choice.
    t.chat.configure({ model: 'claude-haiku-4-5' })
    t.chat.configure({ permissionMode: 'ask' })
    t.chat.configure({ model: 'claude-opus-5-5' })
    expect(modes(t)).toEqual(['ask', undefined])
  })

  it('fits the effort and Fast to a picked model, and tells the agent once', async () => {
    const t = open({ chat: { effort: 'xhigh', fast: true }, runner: { live: true } })
    await t.chat.send([{ text: 'First' }])
    t.chat.configure({ model: 'claude-opus-4-6' })
    await flush()
    expect([t.meta.effort, t.meta.fast]).toEqual(['high', undefined])
    expect(t.runner().changes).toEqual([expect.objectContaining({ model: true, options: true, permissionMode: false })])
  })

  it('a Fast saved as false is no change', async () => {
    const t = open({ chat: { fast: false } })
    await t.chat.send([{ text: 'First' }])
    t.chat.configure({ fast: false })
    t.runner().finish()
    await t.chat.send([{ text: 'Second' }])
    expect(t.runners).toHaveLength(1)
  })

  it('opening a chat changes nothing else that is saved', () => {
    const t = open({ chat: { model: 'claude-haiku-4-5', effort: 'xhigh', fast: true } })
    expect([t.meta.model, t.meta.effort, t.meta.fast]).toEqual(['claude-haiku-4-5', 'xhigh', true])
  })
})

describe('what the host gives the chat', () => {
  const linear = { installationId: 'i1', label: 'Linear · Acme', name: 'linear_acme', url: 'http://mcp/app/i1/linear_acme' }

  it("the session's connectors reach the runner and the briefing's Other tools", () => {
    const t = open({ connectors: [linear] })
    expect(t.chat.connectors().servers).toEqual([linear])
    const otherTools = t.chat.briefing().split('# Other tools')[1]
    expect(otherTools).toContain('The "linear_acme" server is the connector of Linear · Acme')
  })

  it('a project folder whose branch changed between two messages: the second says so', async () => {
    let branch = 'main'
    const t = open({ session: { worktree: undefined, cwd: '/work/shop' }, folder: () => ({ branch, peers: [] }) })
    await t.chat.send([{ text: 'First' }])
    t.runner().finish()
    branch = 'feature/cart'
    await t.chat.send([{ text: 'Second' }])
    expect(t.runner().sent.at(-1)?.text).toMatch(/^Since your last message: the folder is now on "feature\/cart"\./)
  })

  it('a separate copy whose branch changed between two messages: the second says so, and the agent is not restarted', async () => {
    let branch = 'renshi/pay'
    const t = open({ session: { worktree: { branch: 'renshi/pay', base: 'origin/main' } }, folder: () => ({ branch, peers: [] }) })
    await t.chat.send([{ text: 'First' }])
    t.chat.briefingDelivered()
    t.runner().finish()
    const runner = t.runner()
    branch = 'fix-login'
    t.chat.markBriefingStale()
    expect(t.chat.briefingChanged()).toBe(false)
    await t.chat.send([{ text: 'Second' }])
    expect(t.runner()).toBe(runner)
    expect(t.runner().sent.at(-1)?.text).toMatch(/^Since your last message: the worktree is now on "fix-login"\./)
  })
})

describe("the chat's MCP servers", () => {
  const started = (t: ReturnType<typeof open>) => t.chat.mcp.list().started

  it('are known from its agent, kept between turns, and forgotten with its process', async () => {
    const t = open()
    expect(started(t)).toBe(false)
    await t.chat.send([{ text: 'First' }])
    t.chat.setMcpServers([{ name: 'github', status: 'connected', tools: 4, from: 'user' }])
    t.chat.mcp.toolsListed('qa', 18)
    t.runner().finish()
    expect(t.chat.mcp.list().servers).toMatchObject([
      { name: 'Browser', status: 'unknown' },
      { name: 'Renshi tools', status: 'connected', tools: 18 },
      { name: 'Settings', status: 'unknown' },
      { name: 'github', status: 'connected', tools: 4 }
    ])
    const before = t.callsOf('mcpServersChanged').length
    t.chat.restartAgent()
    expect(started(t)).toBe(false)
    expect(t.chat.mcp.list().servers.map((s) => s.status)).toEqual(['unknown', 'unknown', 'unknown'])
    expect(t.callsOf('mcpServersChanged')).toHaveLength(before + 1)
  })

  it('are forgotten when the process ends by itself, and known again from the one its runner starts next', async () => {
    const t = open()
    await t.chat.send([{ text: 'First' }])
    t.chat.setMcpServers('unknown')
    t.chat.mcp.toolsListed('qa', 18)
    t.chat.setMcpServers(null)
    expect(t.chat.mcp.list()).toMatchObject({ started: false, canCheck: false })
    t.chat.setMcpServers('unknown')
    expect(t.chat.mcp.list()).toMatchObject({ started: true, canCheck: true })
    expect(t.chat.mcp.list().servers[1].status).toBe('unknown')
  })

  it('start the agent again at the next message when a check gave it other connectors, not without one', async () => {
    const linear = { installationId: 'i1', label: 'Linear', name: 'linear', url: 'http://mcp/app/i1/linear' }
    let connectors = [linear]
    const t = open({ connectors: () => connectors })
    const turn = async () => {
      await t.chat.send([{ text: 'Go' }])
      t.chat.setMcpServers('unknown')
      t.runner().finish()
    }
    await turn()
    // Another chat's sign-in: this one's agent keeps what it was given.
    connectors = []
    await turn()
    expect(t.runners).toHaveLength(1)
    await t.chat.mcp.check(true)
    await turn()
    expect(t.runners).toHaveLength(2)
    await turn()
    expect(t.runners).toHaveLength(2)
  })

  it('start the agent again after claude.ai was opened, unless work runs in the background', async () => {
    const t = open()
    await t.chat.send([{ text: 'First' }])
    t.chat.setMcpServers([{ name: 'claude.ai Sentry', status: 'needs-sign-in', from: 'claude.ai' }])
    t.runner().finish()
    t.chat.setBackground([{ id: 'b1', kind: 'shell', title: 'dev server', startedAt: 0 } as unknown as BackgroundTask])
    const url = vi.fn(async () => {})
    await t.chat.mcp.open('own:claude.ai Sentry', { url, file: async () => {} })
    expect(url).toHaveBeenCalledWith('https://claude.ai/customize/connectors')
    await t.chat.send([{ text: 'Second' }])
    t.runner().finish()
    expect(t.runners).toHaveLength(1)
    t.chat.setBackground([])
    await t.chat.send([{ text: 'Third' }])
    expect(t.runners).toHaveLength(2)
  })

  /** A chat whose agent left a dev server running, and how many processes it had after one more message. */
  async function withDevServer(over: Parameters<typeof open>[0] = {}) {
    const t = open(over)
    await t.chat.send([{ text: 'First' }])
    t.chat.setMcpServers('unknown')
    t.chat.briefingDelivered()
    t.runner().finish()
    t.chat.setBackground([{ id: 'b1', kind: 'shell', title: 'dev server', startedAt: 0 } as unknown as BackgroundTask])
    const processes = async () => {
      await t.chat.send([{ text: 'Next' }])
      t.runner().finish()
      return t.runners.length
    }
    return { t, processes }
  }

  it('a connector a check changed waits for the background work, though the briefing names it', async () => {
    let connectors = [{ installationId: 'i1', label: 'Linear', name: 'linear', url: 'http://mcp/app/i1/linear' }]
    const { t, processes } = await withDevServer({ connectors: () => connectors })
    t.runner().checkMcpServers = async () => void (connectors = [])
    await t.chat.mcp.check(true)
    t.chat.markBriefingStale()
    expect(t.chat.briefingChanged()).toBe(true)
    expect(await processes()).toBe(1)
    t.chat.setBackground([])
    expect(await processes()).toBe(2)
  })

  it('an app installed, changed or removed starts the agent again at the next message, background work or not, the list opened or checked', async () => {
    const linear = { installationId: 'i1', label: 'Linear', name: 'linear', url: 'http://mcp/app/i1/linear' }
    const other = { ...linear, installationId: 'i2', label: 'Jira', name: 'jira' }
    const app = { id: 'i1', app: 'you/linear', name: 'Linear', createdAt: 0, views: [] }
    const changes: [string, typeof linear[], (typeof app)[]][] = [
      ['its items', [linear], [app]],
      ['its name', [{ ...linear, label: 'Linear · Globex' }], []],
      ['one more', [linear, other], []],
      ['removed', [], []]
    ]
    for (const [what, next, apps] of changes) {
      for (const opened of [undefined, false, true]) {
        settings.apps = []
        let connectors = [linear]
        const { t, processes } = await withDevServer({ connectors: () => connectors })
        connectors = next
        settings.apps = apps
        t.chat.markBriefingStale()
        if (opened !== undefined) await t.chat.mcp.check(opened)
        expect(await processes(), `${what}, ${opened}`).toBe(2)
      }
    }
  })

  it('opening the list starts no new process, though a connector changed', async () => {
    let connectors = [{ installationId: 'i1', label: 'Linear', name: 'linear', url: 'http://mcp/app/i1/linear' }]
    const { t, processes } = await withDevServer({ connectors: () => connectors })
    t.chat.setBackground([])
    connectors = []
    await t.chat.mcp.check(false)
    expect(await processes()).toBe(1)
  })

  it('change with the agent and the profile', () => {
    const t = open()
    t.chat.configure({ permissionMode: 'bypass' })
    expect(t.callsOf('mcpServersChanged')).toEqual([])
    t.chat.configure({ provider: 'deepseek' })
    expect(t.callsOf('mcpServersChanged')).toHaveLength(1)
    expect(t.chat.mcp.list()).toMatchObject({ unseen: true })
  })
})

describe('retry', () => {
  it('sends a message of the transcript again as a new turn, with its attachments in place', async () => {
    const t = open({ attachables: [unsentUpload('u1')] })
    await t.chat.send([{ text: 'Check ' }, { artifactId: 'u1' }, { text: ' again' }])
    await t.chat.interrupt()
    await flush()
    const [first] = t.items('user')
    await t.chat.retry(first.id)
    expect(t.items('user')).toHaveLength(2)
    expect(t.items('user')[1]).toMatchObject({ text: first.text, parts: first.parts, artifacts: [{ id: 'u1' }] })
    expect(t.meta.status).toBe('running')
  })

  it('leaves the draft’s attachments in the draft', async () => {
    const t = open({ attachables: [unsentUpload('u1'), unsentUpload('u2')] })
    await t.chat.send([{ text: 'First' }])
    t.runner().finish('Overloaded')
    await flush()
    t.chat.attached = ['u2']
    await t.chat.retry(t.items('user')[0].id)
    expect(t.items('user')[1]).toMatchObject({ text: 'First' })
    expect(t.items('user')[1].artifacts).toBeUndefined()
    expect(t.chat.attached).toEqual(['u2'])
  })

  it('queues it while the agent works', async () => {
    const t = open()
    await t.chat.send([{ text: 'First' }])
    await t.chat.retry(t.items('user')[0].id)
    expect(t.chat.queue.map((m) => m.parts)).toEqual([[{ text: 'First' }]])
  })

  it('refuses an item that is not a message of the chat', async () => {
    const t = open()
    await expect(t.chat.retry('nope')).rejects.toThrow('no longer in this chat')
  })
})

describe('branches', () => {
  it('a turn’s end keeps where the agent’s conversation was (Claude Code), for a branch to copy up to', async () => {
    const t = open()
    await t.chat.send([{ text: 'First' }])
    t.chat.conversationAt('uuid-1')
    t.chat.conversationAt('uuid-2')
    t.runner().finish()
    await flush()
    expect(t.items('turn-end')[0]).toMatchObject({ agentRef: 'uuid-2' })
  })

  it('a branched chat’s first message says where it comes from, once', async () => {
    const t = open()
    t.meta.branch = { from: 'c0' as never, fromName: 'Login checks', items: 4, note: { kind: 'handover', file: 'chat-2-earlier.md' } }
    await t.chat.send([{ text: 'Go on' }])
    expect(t.runner().sent[0].text).toMatch(/^This chat was branched from the chat "Login checks", which you do not remember\. Read .*chat-2-earlier\.md first/)
    expect(t.meta.branch).toEqual({ from: 'c0', fromName: 'Login checks', items: 4 })
    t.runner().finish()
    await flush()
    await t.chat.send([{ text: 'And then' }])
    expect(t.runner().sent.at(-1)?.text).toBe('And then')
  })
})

describe('carrying on with the variables the user entered', () => {
  const SECRET = 'Fake-pass-1234'
  const password = (value: string) => ({ key: 'TEST_PASSWORD', value, secret: true })
  const entered = (key: string, scope: VariableScope = 'global') => ({ key, scope })
  const ended = async (options: FakeChatHostOptions = {}) => {
    const t = open(options)
    settings.env = [password('')]
    await t.chat.send([{ text: 'Sign in' }])
    t.runner().finish()
    await flush()
    return t
  }

  it.each(['claude', 'codex'] as const)('%s: a new process with the values, the names in its prompt, a notice and no message', async (provider) => {
    const t = await ended({ chat: { provider } })
    const users = t.items('user').length
    settings.env = [password(SECRET)]
    await t.chat.continueWithVariables([entered('TEST_PASSWORD'), entered('TEST_PASSWORD'), entered('not a name')])
    expect(t.runners).toHaveLength(2)
    expect(t.runners[0].disposed).toBe(true)
    expect(t.runner().sent[0].text).toBe('Set since your last message: TEST_PASSWORD (All projects). The user entered the values you asked for: continue.')
    expect(t.items('notice').at(-1)).toMatchObject({ level: 'info', resumed: true, text: 'Set: TEST_PASSWORD' })
    expect(t.items('user')).toHaveLength(users)
    expect(t.meta.status).toBe('running')
    expect(JSON.stringify([t.chat.items, t.calls.filter(([n]) => n.startsWith('emit.'))])).not.toContain(SECRET)

    // The next message does not say it again.
    t.runner().finish()
    await flush()
    await t.chat.send([{ text: 'And now?' }])
    expect(t.runner().sent.at(-1)?.text).toBe('And now?')
  })

  it('names them after a launch too, when nothing is known of the values before', async () => {
    const t = open({ chat: { providerSessionId: 'conversation', name: 'Sign-in' } })
    t.data.items.push({ id: 'u1', kind: 'user', text: 'Sign in', ts: 1 }, { id: 'a1', kind: 'assistant', text: 'I need a value', ts: 2 }, { id: 'e1', kind: 'turn-end', ts: 3 })
    settings.env = [password(SECRET)]
    await t.chat.continueWithVariables([entered('TEST_PASSWORD')])
    expect(t.runner().sent[0].text).toContain('Set since your last message: TEST_PASSWORD (All projects).')
    expect(t.callsOf('session.adoptTitle')).toEqual([])
    expect(t.meta.name).toBe('Sign-in')
  })

  it('does nothing while the agent works', async () => {
    const t = open()
    await t.chat.send([{ text: 'First' }])
    const items = t.chat.items.length
    await t.chat.continueWithVariables([entered('TEST_PASSWORD')])
    expect(t.sent()).toEqual([['First']])
    expect(t.chat.queue).toEqual([])
    expect(t.chat.items).toHaveLength(items)
  })

  it('carries on after a stopped turn, leaving a paused queue and the draft’s attachments alone', async () => {
    const t = open({ attachables: [unsentUpload('draft')] })
    t.chat.attached.push('draft')
    t.data.items.push({ id: 'u1', kind: 'user', text: 'First', ts: 1 }, { id: 'e1', kind: 'turn-end', stopped: true, ts: 2 })
    t.data.queue = [{ id: 'q1', parts: [{ text: 'Later' }], createdAt: 2 }]
    t.data.queuePaused = true
    settings.env = [password(SECRET)]
    await t.chat.continueWithVariables([entered('TEST_PASSWORD')])
    expect(t.meta.status).toBe('running')
    expect(t.chat.queue.map((m) => m.parts)).toEqual([[{ text: 'Later' }]])
    expect(t.data.queuePaused).toBe(true)
    expect(t.chat.attached).toEqual(['draft'])
    expect(t.ledger.find('draft')).toBeDefined()
  })

  it('an agent that fails to start leaves the notice, the error and the chat ready for a message', async () => {
    const t = await ended()
    settings.env = [password(SECRET)]
    t.host.agent.createRunner = () => {
      throw new Error('Claude Code is not installed')
    }
    await t.chat.continueWithVariables([entered('TEST_PASSWORD')])
    expect(t.items('notice').map((n) => n.text)).toEqual(['Set: TEST_PASSWORD', 'Claude Code is not installed'])
    expect(t.meta.status).toBe('error')
  })

  describe('a value saved where this session does not read it', () => {
    const url = (value: string) => [{ key: 'BASE_URL', value, secret: false }]
    const environments = (production: string, staging: string) => [
      { id: 'default', name: 'Production', env: url(production) },
      { id: 'staging', name: 'Staging', env: url(staging) }
    ]
    const elsewhere = 'Saved but not used in this session, which works in the Production environment: BASE_URL'

    it('Staging’s BASE_URL is not announced as set in a Production session that has its own', async () => {
      const t = await ended()
      settings.projects['/work/shop'] = { environments: environments('https://example.test', 'https://staging.example.test') }
      await t.chat.send([{ text: 'Compare with staging' }])
      t.runner().finish()
      await flush()
      await t.chat.continueWithVariables([entered('BASE_URL', 'env:staging')])
      const prompt = t.runner().sent.at(-1)?.text
      expect(prompt).toContain(`${elsewhere} (Staging environment). A value this session has under such a name is another one.`)
      expect(prompt).not.toContain('Set since your last message')
      expect(prompt).not.toContain('example.test')
    })

    it('nor one for all environments that the session’s environment overrides', async () => {
      const t = await ended()
      settings.projects['/work/shop'] = { env: url('https://shared.example.test'), environments: environments('https://example.test', '') }
      await t.chat.continueWithVariables([entered('BASE_URL', 'project')])
      expect(t.runner().sent.at(-1)?.text).toContain(`${elsewhere} (All environments).`)
    })

    it('entered for both, each is told apart, and the notice names it once', async () => {
      const t = await ended()
      settings.projects['/work/shop'] = { environments: environments('https://example.test', 'https://staging.example.test') }
      await t.chat.continueWithVariables([entered('BASE_URL', 'env:default'), entered('BASE_URL', 'env:staging')])
      const prompt = t.runner().sent.at(-1)?.text
      expect(prompt).toContain('Set since your last message: BASE_URL (Production environment).')
      expect(prompt).toContain(`${elsewhere} (Staging environment).`)
      expect(t.items('notice').at(-1)?.text).toBe('Set: BASE_URL')
    })
  })

  it('refuses names that are none', async () => {
    const t = await ended()
    await expect(t.chat.continueWithVariables([entered('a b'), entered('$X'), entered('X', 'env:')])).rejects.toThrow('No variable to continue with.')
    expect(t.items('notice')).toEqual([])
  })
})
