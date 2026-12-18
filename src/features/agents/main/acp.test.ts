import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AgentItem } from '../../../shared/core/agents'
import type { AcpAgent } from './acp-agents'
import type { AcpLaunch } from './acp-launch'
import type { RunnerHost } from './runner'

// The runner only needs to spawn and stop processes (and to judge paths, by their letters here).
vi.mock('../../../main/platform', () => ({
  spawnable: (command: string, args: string[]) => ({ command, args }),
  killTree: (child: { kill: () => void }) => child.kill(),
  realTarget: () => undefined,
  containedPath: () => undefined
}))

const { AcpRunner } = await import('./acp')

const FAKE = join(import.meta.dirname, 'testing', 'fake-acp-agent.mjs')

const AGENT: AcpAgent = {
  id: 'deepseek',
  args: [FAKE],
  runtime: 'native',
  env: (ctx) => ({ FAKE_MODE: ctx.permissionMode === 'bypass' ? 'open' : 'sandboxed' }),
  toolNames: { bash: 'Shell', write: 'Write' },
  errorText: (message) => (/no API key/.test(message) ? 'Not signed in.' : undefined)
}

let root: string
let dir: string
let logFile: string

beforeAll(() => {
  root = mkdtempSync(join(tmpdir(), 'renshi-acp-test-'))
})

beforeEach(() => {
  dir = mkdtempSync(join(root, 'case-'))
  logFile = join(dir, 'log.jsonl')
  writeFileSync(logFile, '')
})

// A disposed runner's process may still log its session/close for a moment: each case's folder stays until the end,
// when those processes are gone.
afterAll(async () => {
  await new Promise((done) => setTimeout(done, 500))
  rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
})

/** What the fake agent received, in order. */
const received = (): Array<{ method: string; params: { sessionId?: string; mcpServers?: unknown; prompt: Array<{ text?: string }> } }> =>
  readFileSync(logFile, 'utf8')
    .split('\n')
    .filter(Boolean)
    .map((line) => JSON.parse(line))

interface Stub extends RunnerHost {
  items: Map<string, AgentItem>
  notices: Array<{ level: string; text: string }>
  ended: Array<string | undefined>
  delivered: number
  servers: Array<Parameters<RunnerHost['setMcpServers']>[0]>
  permission: 'allow' | 'always' | 'deny' | 'hold'
  permissionsAsked: number
  /** Resolves at the next turn's end with its error. */
  nextEnd(): Promise<string | undefined>
}

function host(chat: Partial<RunnerHost['chat']> = {}): Stub {
  let waiting: ((error: string | undefined) => void) | undefined
  const stub: Stub = {
    session: { id: 'session-1', cwd: dir } as RunnerHost['session'],
    chat: { provider: 'deepseek', model: 'm2', effort: 'medium', permissionMode: 'ask', status: 'running', ...chat } as RunnerHost['chat'],
    mcpUrls: { browser: '', report: '', settings: '', apps: '', token: '' },
    profile: { id: 'builtin:qa' } as RunnerHost['profile'],
    env: () => ({}),
    appRepository: () => undefined,
    skillsPluginDir: () => join(dir, 'agent-context'),
    connectors: () => ({ servers: [], exclude: [] }),
    items: new Map(),
    notices: [],
    ended: [],
    delivered: 0,
    servers: [],
    setMcpServers: (servers) => void stub.servers.push(servers),
    permission: 'allow',
    permissionsAsked: 0,
    briefing: () => 'BRIEF',
    briefingDelivered: () => void stub.delivered++,
    compacted: () => {},
    prepareContext: () => ({}),
    upsert: (item) => {
      const existing = stub.items.get(item.id)
      // As Chat.upsert: a row keeps the call's name and input when they are not given again.
      if (existing?.kind === 'tool' && item.kind === 'tool') stub.items.set(item.id, { ...existing, ...item, name: item.name || existing.name, input: item.input ?? existing.input })
      else stub.items.set(item.id, item)
    },
    toolEnded: (id, { status, output, call }) => {
      const existing = stub.items.get(id)
      // As Chat.toolEnded: the end keeps the row's name and input unless the call gives them.
      if (existing?.kind === 'tool') stub.items.set(id, { ...existing, status, output: output ?? existing.output, name: call?.name || existing.name, input: call?.input ?? existing.input })
      else stub.items.set(id, { id, kind: 'tool', name: call?.name ?? '', input: call?.input, status, output, ts: Date.now() })
    },
    toolInBackground: (id) => {
      const existing = stub.items.get(id)
      if (existing?.kind === 'tool') stub.items.set(id, { ...existing, background: true })
    },
    notice: (level, text) => void stub.notices.push({ level, text }),
    setProviderSessionId: (id) => void ((stub.chat as { providerSessionId?: string }).providerSessionId = id),
    adoptModel: (model) => void ((stub.chat as { model?: string }).model = model),
    conversationAt: () => {},
    setContextUsage: vi.fn(),
    addUsage: vi.fn(),
    setCommands: vi.fn(),
    reportCommands: vi.fn(),
    turnEnded: (error) => {
      stub.ended.push(error)
      waiting?.(error)
      waiting = undefined
    },
    requestPermission: async (_name, _input, _always, signal) => {
      stub.permissionsAsked++
      if (stub.permission !== 'hold') return stub.permission
      return new Promise((resolve) => signal.addEventListener('abort', () => resolve('deny')))
    },
    askQuestions: async () => null,
    setBackground: vi.fn(),
    turnStarted: vi.fn(),
    nextEnd: () => new Promise((resolve) => (waiting = resolve))
  }
  return stub
}

function launcher(stub: Stub, caps: Record<string, unknown> = {}, dispose: () => void = () => {}): () => Promise<AcpLaunch> {
  return async () => {
    const ctx = {
      cwd: dir,
      model: stub.chat.model ?? 'm1',
      effort: stub.chat.effort ?? 'high',
      permissionMode: stub.chat.permissionMode,
      servers: [{ name: 'qa', url: 'http://127.0.0.1:1/qa' }],
      scratch: dir,
      env: {}
    }
    return {
      ...ctx,
      command: process.execPath,
      args: AGENT.args,
      env: { ...process.env, FAKE_ACP_CAPS: JSON.stringify(caps), FAKE_ACP_LOG: logFile } as Record<string, string>,
      readRoots: [dir],
      roots: [dir],
      mcp: 'session',
      version: '1.0.0',
      agentVariables: AGENT.env(ctx),
      dispose
    }
  }
}

async function turn(runner: InstanceType<typeof AcpRunner>, stub: Stub, text: string, images?: string[]) {
  const end = stub.nextEnd()
  await runner.send(text, images)
  return end
}

const texts = (stub: Stub) => [...stub.items.values()].filter((i) => i.kind === 'assistant').map((i) => (i as { text: string }).text)

describe('AcpRunner', () => {
  it('sends the briefing with the first message only', async () => {
    const stub = host()
    const runner = new AcpRunner(stub, AGENT, launcher(stub))
    await turn(runner, stub, 'echo one')
    await turn(runner, stub, 'echo two')
    runner.dispose()
    const prompts = received().filter((r) => r.method === 'session/prompt').map((r) => r.params.prompt[0].text)
    expect(prompts).toEqual(['BRIEF\n\n# Request\necho one', 'echo two'])
    expect(stub.delivered).toBe(1)
    // The servers go in session/new; the chat's model is selected and its effort stepped down to one offered.
    const created = received().find((r) => r.method === 'session/new')!
    expect(created.params.mcpServers).toEqual([{ type: 'http', name: 'qa', url: 'http://127.0.0.1:1/qa', headers: [] }])
    expect(texts(stub)[0]).toContain('model:m2|effort:low')
    expect(stub.notices.some((n) => n.text.includes('does not take the "medium" reasoning effort'))).toBe(true)
  })

  it('a chat on the CLI’s default keeps the model and effort the agent started on, and records the model', async () => {
    const stub = host({ model: '', effort: '' })
    const runner = new AcpRunner(stub, AGENT, launcher(stub))
    await turn(runner, stub, 'echo one')
    runner.dispose()
    expect(stub.chat.model).toBe('m1')
    expect(received().filter((r) => r.method === 'session/set_config_option')).toEqual([])
    expect(texts(stub)[0]).toContain('model:m1|effort:high')
  })

  it("cannot tell the agent's MCP servers while its process runs, and has none after", async () => {
    const stub = host()
    const runner = new AcpRunner(stub, AGENT, launcher(stub))
    await turn(runner, stub, 'echo one')
    expect(stub.servers).toEqual(['unknown'])
    runner.dispose()
    expect(stub.servers.at(-1)).toBeNull()
  })

  // The launch files (DeepSeek's patch holds the tool server's URLs with the chat's token) last only until the agent
  // has read them: it answers `initialize` after its start-up.
  it('removes the launch files once the agent answered initialize, while it keeps running', async () => {
    const stub = host()
    const dispose = vi.fn()
    const runner = new AcpRunner(stub, AGENT, launcher(stub, {}, dispose))
    await turn(runner, stub, 'echo one')
    expect(dispose).toHaveBeenCalledTimes(1)
    await turn(runner, stub, 'echo two')
    expect(texts(stub)).toHaveLength(2)
    runner.dispose()
  })

  it('makes one assistant item per message and rows for tool calls', async () => {
    const stub = host()
    const runner = new AcpRunner(stub, AGENT, launcher(stub))
    expect(await turn(runner, stub, 'chunks tool usage')).toBeUndefined()
    runner.dispose()
    expect(texts(stub)).toEqual(['Hello world', 'Second'])
    expect([...stub.items.values()].every((i) => i.kind !== 'assistant' || !i.streaming)).toBe(true)
    expect(stub.items.get('call-1')).toMatchObject({ kind: 'tool', name: 'Shell', input: { command: 'ls' }, status: 'done', output: 'a.txt' })
    expect(stub.items.get('call-2')).toMatchObject({ name: 'record_check', status: 'error', output: 'nope' })
    expect(stub.setContextUsage).toHaveBeenCalledWith({ used: 10, window: 100 })
  })

  it('a call ends with the image of an earlier update, which its last one left out; the next call has none', async () => {
    const stub = host()
    const ended = vi.spyOn(stub, 'toolEnded')
    const runner = new AcpRunner(stub, AGENT, launcher(stub))
    await turn(runner, stub, 'picture')
    runner.dispose()
    expect(ended.mock.calls.map(([id, { output, images }]) => [id, output, images])).toEqual([
      ['call-3', '1 screen', ['aW1n']],
      ['call-4', undefined, undefined]
    ])
    expect(JSON.stringify([...stub.items.values()])).not.toContain('aW1n')
  })

  it('asks before a write outside the folder, remembers "Allow for this chat", and cancels with Stop', async () => {
    const stub = host()
    const runner = new AcpRunner(stub, AGENT, launcher(stub))
    stub.permission = 'always'
    await turn(runner, stub, 'permission')
    await turn(runner, stub, 'permission')
    expect(stub.permissionsAsked).toBe(1)
    expect(texts(stub).filter((t) => t === 'outcome:allow-once')).toHaveLength(2)

    stub.permission = 'hold'
    const end = stub.nextEnd()
    await runner.send('permission wait')
    await vi.waitFor(() => expect(stub.permissionsAsked).toBe(2))
    await runner.interrupt()
    await end
    runner.dispose()
    expect(texts(stub)).toContain('outcome:cancelled')
    expect(received().some((r) => r.method === 'session/cancel')).toBe(true)
  })

  it('denies when the user does, and lets Full access through without asking', async () => {
    const stub = host()
    const runner = new AcpRunner(stub, AGENT, launcher(stub))
    stub.permission = 'deny'
    await turn(runner, stub, 'permission')
    expect(texts(stub)).toContain('outcome:reject-once')
    ;(stub.chat as { permissionMode: string }).permissionMode = 'bypass'
    stub.items.clear()
    await turn(runner, stub, 'permission')
    runner.dispose()
    expect(stub.permissionsAsked).toBe(1)
    expect(texts(stub)).toContain('outcome:allow-once')
  })

  it('resumes the conversation in a new process, or starts over with the briefing when refused', async () => {
    const first = host()
    const a = new AcpRunner(first, AGENT, launcher(first))
    await turn(a, first, 'echo hi')
    a.dispose()
    const id = first.chat.providerSessionId!

    const second = host({ providerSessionId: id })
    const b = new AcpRunner(second, AGENT, launcher(second, { resumable: [id] }))
    await turn(b, second, 'echo again')
    b.dispose()
    expect(received().filter((r) => r.method === 'session/resume')).toHaveLength(1)
    expect(received().at(-1)?.method).not.toBe('session/new')
    const resumedPrompt = received().filter((r) => r.method === 'session/prompt').at(-1)!.params
    expect(resumedPrompt.sessionId).toBe(id)
    expect(resumedPrompt.prompt[0].text).toBe('echo again')
    expect(second.delivered).toBe(0)

    const third = host({ providerSessionId: 'gone' })
    const c = new AcpRunner(third, AGENT, launcher(third))
    await turn(c, third, 'echo after')
    c.dispose()
    expect(third.notices.some((n) => n.text.includes('could not reopen this conversation'))).toBe(true)
    expect(third.chat.providerSessionId).not.toBe('gone')
    expect(third.delivered).toBe(1)
    expect(received().filter((r) => r.method === 'session/prompt').at(-1)!.params.prompt[0].text).toBe('BRIEF\n\n# Request\necho after')
  })

  it('saves no conversation that was opened and never got its first message', async () => {
    const stub = host()
    const runner = new AcpRunner(stub, AGENT, launcher(stub))
    // A change that needs a new process drops this one while it starts: here at the notice on its effort, after session/new.
    stub.notice = () => runner.dispose()
    await runner.send('echo hi')
    expect(received().some((r) => r.method === 'session/new')).toBe(true)
    expect(received().some((r) => r.method === 'session/prompt')).toBe(false)
    expect(stub.chat.providerSessionId).toBeUndefined()
    expect(stub.delivered).toBe(0)
  })

  it('reports a process that dies mid-turn, then starts a new one that resumes', async () => {
    const stub = host()
    const runner = new AcpRunner(stub, AGENT, launcher(stub))
    await turn(runner, stub, 'echo hi')
    const id = stub.chat.providerSessionId!
    const error = await turn(runner, stub, 'die')
    expect(error).toMatch(/stopped unexpectedly[\s\S]*boom/)
    // The fake keeps no state between processes: let it accept the conversation it gave.
    const next = new AcpRunner(stub, AGENT, launcher(stub, { resumable: [id] }))
    runner.dispose()
    await turn(next, stub, 'echo back')
    next.dispose()
    expect(received().filter((r) => r.method === 'session/resume').at(-1)?.params.sessionId).toBe(id)
  })

  it('words a failed turn through the descriptor', async () => {
    const stub = host()
    const runner = new AcpRunner(stub, AGENT, launcher(stub))
    expect(await turn(runner, stub, 'fail')).toBe('Not signed in.')
    runner.dispose()
  })

  it('says when the agent cannot take the servers, pointing to Settings', async () => {
    const stub = host()
    const runner = new AcpRunner(stub, AGENT, launcher(stub, { http: false }))
    await turn(runner, stub, 'echo hi')
    runner.dispose()
    expect(stub.notices.filter((n) => n.text.includes('too old for Renshi') && n.text.includes('Settings → Agents'))).toHaveLength(1)
  })

  it('reopens with session/load when the agent has no session/resume', async () => {
    const stub = host({ providerSessionId: 'kept' })
    const runner = new AcpRunner(stub, AGENT, launcher(stub, { resume: false, load: true, resumable: ['kept'] }))
    await turn(runner, stub, 'echo hi')
    runner.dispose()
    expect(received().filter((r) => r.method === 'session/load').at(-1)?.params.sessionId).toBe('kept')
    expect(received().some((r) => r.method === 'session/new')).toBe(false)
    expect(stub.notices.some((n) => n.text.includes('could not reopen'))).toBe(false)
  })

  it('starts over when the agent can neither resume nor load, or refuses with any error code', async () => {
    for (const caps of [{ resume: false }, { refuseWith: 'internal' }]) {
      const stub = host({ providerSessionId: 'gone' })
      const runner = new AcpRunner(stub, AGENT, launcher(stub, caps))
      expect(await turn(runner, stub, 'echo hi')).toBeUndefined()
      runner.dispose()
      expect(stub.notices.some((n) => n.text.includes('could not reopen this conversation'))).toBe(true)
      expect(stub.chat.providerSessionId).not.toBe('gone')
    }
  })

  it("approves its own servers' tools by the name the agent gives them", async () => {
    const renamed: AcpAgent = { ...AGENT, serverName: (name) => `renshi_${name}` }
    const stub = host()
    const runner = new AcpRunner(stub, renamed, launcher(stub, { ownServer: 'renshi_qa' }))
    await turn(runner, stub, 'ownperm')
    runner.dispose()
    expect(stub.permissionsAsked).toBe(0)
    expect(texts(stub)).toContain('outcome:allow-once')
  })

  it('sends images only when the agent takes them', async () => {
    const image = join(dir, 'shot.png')
    writeFileSync(image, Buffer.from([0x89, 0x50, 0x4e, 0x47]))
    const stub = host()
    const runner = new AcpRunner(stub, AGENT, launcher(stub))
    await turn(runner, stub, 'echo pic', [image])
    runner.dispose()
    expect(texts(stub).at(-1)).toContain('images:0')
    expect(stub.notices.some((n) => n.text.includes('does not take images'))).toBe(true)

    const other = host()
    const seeing = new AcpRunner(other, AGENT, launcher(other, { image: true }))
    await turn(seeing, other, 'echo pic', [image])
    seeing.dispose()
    expect(texts(other).at(-1)).toContain('images:1')
  })

  it('applies an effort live, fitted to the levels the agent offers', async () => {
    const stub = host({ effort: 'high' })
    const runner = new AcpRunner(stub, AGENT, launcher(stub))
    // Nothing runs yet: the process starts with it.
    expect(await runner.update({ options: true })).toBe(true)
    await turn(runner, stub, 'echo one')
    ;(stub.chat as { effort: string }).effort = 'low'
    expect(await runner.update({ options: true })).toBe(true)
    await turn(runner, stub, 'echo two')
    runner.dispose()
    expect(texts(stub).map((t) => t.split('|').at(-1))).toEqual(['effort:high', 'effort:low'])
    // The model was not asked again.
    const set = received().filter((r) => r.method === 'session/set_config_option') as unknown as Array<{ params: { configId: string } }>
    expect(set.map((r) => r.params.configId)).toEqual(['model', 'effort'])
  })

  it('a change made while the agent starts waits for a new process', async () => {
    const stub = host()
    let ready!: () => void
    const launch = launcher(stub)
    const runner = new AcpRunner(stub, AGENT, () => new Promise<void>((resolve) => (ready = resolve)).then(launch))
    const end = turn(runner, stub, 'echo one')
    await vi.waitFor(() => expect(ready).toBeTypeOf('function'))
    expect(await runner.update({ options: true })).toBe(false)
    ready()
    await end
    runner.dispose()
  })

  it('applies a permission mode live only when its variables stay the same', async () => {
    const stub = host()
    const runner = new AcpRunner(stub, AGENT, launcher(stub))
    await turn(runner, stub, 'echo hi')
    ;(stub.chat as { permissionMode: string }).permissionMode = 'acceptEdits'
    expect(await runner.update({ permissionMode: true })).toBe(true)
    ;(stub.chat as { permissionMode: string }).permissionMode = 'bypass'
    expect(await runner.update({ permissionMode: true })).toBe(false)
    runner.dispose()
  })
})
