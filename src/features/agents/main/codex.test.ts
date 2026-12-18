import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { CodexOptions, ThreadOptions } from '@openai/codex-sdk'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import type { AgentList } from './catalog/lists'
import type { AgentCatalogs } from '../shared'
import { TEST_CATALOGS } from '../shared/testing/catalogs'
import type { RunnerChat } from './runner'

// Only the pure parts run: no Codex process is started. A started runner leaves its options in `started`.
const { started } = vi.hoisted(() => ({ started: [] as Array<{ codex: CodexOptions; thread: ThreadOptions }> }))
vi.mock('@openai/codex-sdk', () => ({
  Codex: class {
    constructor(private codex: CodexOptions) {}
    startThread(thread: ThreadOptions) {
      started.push({ codex: this.codex, thread })
      return { runStreamed: async () => ({ events: [] }) }
    }
  }
}))
vi.mock('./status', () => ({ runnablePath: async () => '/usr/local/bin/codex', onProviderStatuses: () => {} }))

const account: { list: AgentList | undefined; catalogs: AgentCatalogs } = { list: undefined, catalogs: TEST_CATALOGS }
vi.mock('./catalog', async (original) => ({ ...(await original<object>()), completeList: async () => account.list, agentCatalogs: () => account.catalogs }))

const { CodexRunner, accountCatalog, codexConfig, codexModelChoice, codexSandbox } = await import('./codex')
const { configureAgents } = await import('./host')
const { connectionFingerprint } = await import('./connections')
const { noteCodexWorkspace } = await import('./codex-workspaces/account')
const { holdCodexTurns } = await import('./codex-workspaces/turns')
const { DEFAULT_AGENTS, DEFAULT_CONNECTIONS } = await import('../shared')
const { fakeRunnerHost } = await import('./test-host')

describe('codexConfig', () => {
  it('keeps the session’s variables in the shell but never the keys Renshi gives Codex for its own model', () => {
    const config = codexConfig({ env: {} }, {})
    expect(config.shell_environment_policy).toEqual({
      ignore_default_excludes: true,
      exclude: ['CODEX_API_KEY', 'RENSHI_MODEL_PROVIDER_API_KEY', 'RENSHI_MCP_TOKEN']
    })
  })

  it('keeps the connection’s provider and leaves an empty server table out', () => {
    const connection = { config: { model_provider: 'renshi_groq', model_providers: { renshi_groq: { env_key: 'RENSHI_MODEL_PROVIDER_API_KEY' } } }, env: {} }
    const config = codexConfig(connection, {})
    expect(config.model_provider).toBe('renshi_groq')
    expect(config).not.toHaveProperty('mcp_servers')
    expect(codexConfig(connection, { qa: { url: 'http://x', default_tools_approval_mode: 'approve', bearer_token_env_var: 'RENSHI_MCP_TOKEN' } })).toHaveProperty('mcp_servers.qa.url', 'http://x')
  })

  it('turns OpenAI’s own browser and computer-use plugins off, and no other', () => {
    expect(codexConfig({ env: {} }, {}).plugins).toEqual({
      'chrome@openai-bundled': { enabled: false },
      'browser@openai-bundled': { enabled: false },
      'computer-use@openai-bundled': { enabled: false },
      'unified-computer-use@openai-bundled': { enabled: false }
    })
  })

  it('cannot be talked out of the exclusion by the connection’s own config', () => {
    const config = codexConfig({ config: { shell_environment_policy: { ignore_default_excludes: true } }, env: {} }, {})
    expect(config.shell_environment_policy).toHaveProperty('exclude', ['CODEX_API_KEY', 'RENSHI_MODEL_PROVIDER_API_KEY', 'RENSHI_MCP_TOKEN'])
  })
})

describe('codexSandbox', () => {
  // The keys folder holds Claude's key files and DeepSeek's launch patch (the chat's tool token): not for Codex's shell.
  it('runs every mode short of Full access in the renshi profile, which keeps the agents’ config and the plugin read-only and the keys folder out', () => {
    for (const mode of ['ask', 'acceptEdits', 'auto'] as const) {
      const sandbox = codexSandbox(mode, '/data/agent-context/shop', '/data/agent-keys')
      // An explicit --sandbox would outrank the profile.
      expect(sandbox.sandboxMode).toBeUndefined()
      expect(sandbox.config).toEqual({ default_permissions: 'renshi' })
      expect(sandbox.configOverrides).toEqual([
        'permissions.renshi={extends=":workspace", filesystem={":workspace_roots"={".agents"="read", ".claude"="read", ".codex"="read", ".dsh"="read", ".git"="read", ".github"="read", ".mcp.json"="read", ".vscode"="read", "AGENTS.md"="read", "AGENTS.local.md"="read", "AGENTS.override.md"="read", "CLAUDE.md"="read", "CLAUDE.local.md"="read"}, "/data/agent-context/shop"="read", "/data/agent-keys"="deny"}, network={enabled=true}}'
      ])
    }
  })

  it('writes a Windows plugin path as a TOML string', () => {
    expect(codexSandbox('ask', 'C:\\Users\\a b\\Renshi\\agent-context\\x', 'C:\\k').configOverrides?.[0]).toContain('"C:\\\\Users\\\\a b\\\\Renshi\\\\agent-context\\\\x"="read"')
  })

  it('leaves Full access unsandboxed', () => {
    expect(codexSandbox('bypass', '/data/agent-context/shop', '/data/agent-keys')).toEqual({ sandboxMode: 'danger-full-access' })
  })
})

describe('a Codex chat whose model the account lacks', () => {
  it('runs another one without Fast, at the chat’s effort fitted to it', async () => {
    configureAgents({
      settings: () => ({ agents: DEFAULT_AGENTS, connections: DEFAULT_CONNECTIONS }),
      agentEnv: () => ({}),
      secrets: { get: () => undefined, set: () => {}, ids: () => [], unreadable: () => [] },
      keysFolder: '/data/agent-keys'
    } as unknown as Parameters<typeof configureAgents>[0])
    account.list = { complete: true, models: [{ id: 'gpt-6-sol', label: 'GPT-6-Sol', efforts: ['low', 'medium', 'high', 'max'], fast: true, auto: false }] }
    started.length = 0
    await new CodexRunner(fakeRunnerHost('codex', { model: 'gpt-gone', effort: 'max', fast: true }).host).send('hi')
    expect(started[0].thread).toMatchObject({ model: 'gpt-6-sol', modelReasoningEffort: 'max' })
    expect(started[0].codex.config).not.toHaveProperty('service_tier')
  })
})

describe('a Codex chat while Codex changes workspace', () => {
  beforeAll(() =>
    configureAgents({
      settings: () => ({ agents: DEFAULT_AGENTS, connections: DEFAULT_CONNECTIONS }),
      // No sign-in there: the workspace is the one Codex told.
      agentEnv: () => ({ CODEX_HOME: '/nowhere' }),
      secrets: { get: () => undefined, set: () => {}, ids: () => [], unreadable: () => [] },
      keysFolder: '/data/agent-keys'
    } as unknown as Parameters<typeof configureAgents>[0])
  )
  const only = (id: string): AgentList => ({ complete: true, models: [{ id, label: id, efforts: [], fast: false, auto: false }] })
  const tick = () => new Promise((resolve) => setImmediate(resolve))

  it('starts its turn once that is done, on a model of the new one', async () => {
    noteCodexWorkspace('ws-1')
    account.list = only('old')
    started.length = 0
    const runner = new CodexRunner({ ...fakeRunnerHost('codex', { model: 'old' }).host, env: () => ({ CODEX_HOME: '/nowhere' }) })
    await runner.send('hi')
    await tick()
    const release = holdCodexTurns()
    const sent = runner.send('and now?')
    await tick()
    expect(started.map((s) => s.thread.model)).toEqual(['old'])
    noteCodexWorkspace('ws-2')
    account.list = only('new')
    release()
    await sent
    expect(started.map((s) => s.thread.model)).toEqual(['old', 'new'])
    noteCodexWorkspace(undefined)
  })

  it('ends its turn unsent when the user stops it meanwhile', async () => {
    started.length = 0
    const { host, calls } = fakeRunnerHost('codex', { model: 'old' })
    const runner = new CodexRunner(host)
    const release = holdCodexTurns()
    const sent = runner.send('hi')
    await runner.interrupt()
    await sent
    expect(started).toEqual([])
    expect(calls).toEqual([['turnEnded']])
    release()
  })
})

describe('what a Codex chat starts with', () => {
  beforeAll(() =>
    configureAgents({
      // An API key: the account's model list is not asked.
      settings: () => ({ agents: DEFAULT_AGENTS, connections: { ...DEFAULT_CONNECTIONS, codex: { method: 'api-key', values: {}, models: {} } } }),
      secrets: { get: () => 'sk-test', set: () => {}, ids: () => [], unreadable: () => [] },
      keysFolder: '/data/agent-keys'
    } as unknown as Parameters<typeof configureAgents>[0])
  )
  const start = async (chat: Partial<RunnerChat>) => {
    started.length = 0
    await new CodexRunner(fakeRunnerHost('codex', chat).host).send('hi')
    return started[0]
  }

  it('Fast asks for the fast tier; off turns it off whatever the user’s config.toml says, and leaves the tier alone', async () => {
    const on = await start({ model: 'gpt-6-sol', effort: 'medium', fast: true })
    expect(on.codex.config).toMatchObject({ service_tier: 'fast', features: { fast_mode: true } })
    const off = await start({ model: 'gpt-6-sol', effort: 'medium' })
    expect(off.codex.config).toMatchObject({ features: { fast_mode: false } })
    expect(off.codex.config).not.toHaveProperty('service_tier')
    // A model nobody describes: no Fast to turn on.
    expect((await start({ model: 'my-deployment', effort: 'medium', fast: true })).codex.config).not.toHaveProperty('service_tier')
  })

  it('an effort the model does not take becomes its default', async () => {
    expect((await start({ model: 'gpt-5.5', effort: 'max' })).thread).toMatchObject({ model: 'gpt-5.5', modelReasoningEffort: 'medium' })
    // A model Codex does not list runs on its own default: no level it may refuse.
    expect((await start({ model: 'my-deployment', effort: 'max' })).thread.modelReasoningEffort).toBeUndefined()
  })

  it('every mode but Full access is the sandbox', async () => {
    for (const permissionMode of ['ask', 'acceptEdits', 'auto'] as const) {
      const { codex, thread } = await start({ model: 'gpt-6-sol', permissionMode })
      expect(thread.sandboxMode).toBeUndefined()
      expect(codex.config).toHaveProperty('default_permissions', 'renshi')
    }
    expect((await start({ model: 'gpt-6-sol', permissionMode: 'bypass' })).thread.sandboxMode).toBe('danger-full-access')
  })

  it('a Full access the organization turned off runs in the sandbox', async () => {
    account.catalogs = { ...TEST_CATALOGS, codex: { ...TEST_CATALOGS.codex, policy: { fullAccess: false } } }
    try {
      const { codex, thread } = await start({ model: 'gpt-6-sol', permissionMode: 'bypass' })
      expect(thread.sandboxMode).toBeUndefined()
      expect(codex.config).toHaveProperty('default_permissions', 'renshi')
    } finally {
      account.catalogs = TEST_CATALOGS
    }
  })
})

describe('a Codex chat on Azure OpenAI', () => {
  it('runs a deployment no list describes on its own default: no effort, no Fast, whatever the chat saved', async () => {
    configureAgents({
      settings: () => ({
        agents: DEFAULT_AGENTS,
        connections: { ...DEFAULT_CONNECTIONS, codex: { method: 'azure', values: { baseUrl: 'https://res.openai.azure.com/openai/v1' }, models: { azure: ['my-deployment'] } } }
      }),
      agentEnv: () => ({}),
      secrets: { get: () => 'azure-key', set: () => {}, ids: () => [], unreadable: () => [] },
      keysFolder: '/data/agent-keys'
    } as unknown as Parameters<typeof configureAgents>[0])
    // Codex is not asked for its models on Azure: its list is read and empty.
    account.catalogs = { ...TEST_CATALOGS, codex: { state: 'live', models: [], complete: false, remembered: [] } }
    try {
      started.length = 0
      await new CodexRunner(fakeRunnerHost('codex', { model: 'my-deployment', effort: 'xhigh', fast: true }).host).send('hi')
      expect(started[0].thread.model).toBe('my-deployment')
      expect(started[0].thread.modelReasoningEffort).toBeUndefined()
      expect(started[0].codex.config).not.toHaveProperty('service_tier')
    } finally {
      account.catalogs = TEST_CATALOGS
    }
  })
})

describe('codexModelChoice', () => {
  const catalog = [
    { slug: 'gpt-reserve', visibility: 'hide', priority: 1 },
    { slug: 'gpt-6-luna', display_name: 'GPT-6-Luna', visibility: 'list', priority: 4 },
    { slug: 'gpt-6-sol', display_name: 'GPT-6-Sol', visibility: 'list', priority: 2 }
  ]

  it('keeps a model the account is offered, hidden ones too', () => {
    expect(codexModelChoice('gpt-6-luna', catalog)).toEqual({ model: 'gpt-6-luna' })
    expect(codexModelChoice('gpt-reserve', catalog)).toEqual({ model: 'gpt-reserve' })
  })

  it('runs a model the account is not offered on the first listed one, and says so', () => {
    const choice = codexModelChoice('gpt-6.1-sol', catalog)
    expect(choice.model).toBe('gpt-6-sol')
    expect(choice.notice).toContain('"gpt-6.1-sol"')
    expect(choice.notice).toContain('GPT-6-Sol')
  })

  it('leaves the model alone when the catalog cannot be read', () => {
    expect(codexModelChoice('gpt-6.1-sol', undefined)).toEqual({ model: 'gpt-6.1-sol' })
    expect(codexModelChoice('gpt-6.1-sol', [{ slug: 'x', visibility: 'hide' }])).toEqual({ model: 'gpt-6.1-sol' })
  })
})

describe('accountCatalog', () => {
  const bundled = [{ slug: 'gpt-6-sol', visibility: 'list' }]

  it('does not take the catalog bundled with Codex (printed offline) for the account’s', () => {
    expect(accountCatalog([{ slug: 'gpt-6-sol', visibility: 'list' }], bundled)).toBeUndefined()
    expect(accountCatalog([{ slug: 'gpt-6-luna', visibility: 'list' }], bundled)).toEqual([{ slug: 'gpt-6-luna', visibility: 'list' }])
  })

  it('keeps what Codex printed when it has no bundled catalog to show', () => {
    expect(accountCatalog(bundled, undefined)).toEqual(bundled)
    expect(accountCatalog(undefined, undefined)).toBeUndefined()
  })
})

describe('a Codex turn whose connection dropped', () => {
  it('ends without an error once a retry got through', async () => {
    const fake = fakeRunnerHost('codex', { model: 'gpt-6-sol' })
    const runner = new CodexRunner(fake.host)
    const thread = {
      runStreamed: async () => ({
        events: (async function* () {
          yield { type: 'thread.started', thread_id: 't1' }
          yield { type: 'turn.started' }
          yield { type: 'error', message: 'Reconnecting... 2/5' }
          yield { type: 'item.completed', item: { id: 'item_0', type: 'agent_message', text: 'Done.' } }
          yield { type: 'turn.completed', usage: { input_tokens: 1, cached_input_tokens: 0, output_tokens: 1 } }
        })()
      })
    }
    await (runner as unknown as { runTurn(t: unknown, i: string, s: AbortSignal): Promise<void> }).runTurn(thread, 'hi', new AbortController().signal)
    expect(fake.calls.find(([name]) => name === 'turnEnded')).toEqual(['turnEnded', undefined])
  })
})

describe('a failed Codex turn', () => {
  it('ends with the reason Codex gave, not the exit code that follows it', async () => {
    const fake = fakeRunnerHost('codex', { model: 'gpt-6.1-sol' })
    const runner = new CodexRunner(fake.host)
    const refused = "The 'gpt-6.1-sol' model is not supported when using Codex with a ChatGPT account."
    // What `codex exec` printed for a model the account is not offered, before exiting with code 1.
    const thread = {
      runStreamed: async () => ({
        events: (async function* () {
          yield { type: 'thread.started', thread_id: 't1' }
          yield { type: 'item.completed', item: { id: 'item_0', type: 'error', message: 'Model metadata for `gpt-6.1-sol` not found.' } }
          yield { type: 'turn.started' }
          yield { type: 'error', message: refused }
          yield { type: 'turn.failed', error: { message: refused } }
          throw new Error('Codex Exec exited with code 1: Reading prompt from stdin...')
        })()
      })
    }
    await (runner as unknown as { runTurn(t: unknown, i: string, s: AbortSignal): Promise<void> }).runTurn(thread, 'hi', new AbortController().signal)
    expect(fake.calls.find(([name]) => name === 'turnEnded')).toEqual(['turnEnded', refused])
  })
})

describe('what a Codex thread was told', () => {
  beforeAll(() =>
    configureAgents({
      settings: () => ({ agents: DEFAULT_AGENTS, connections: { ...DEFAULT_CONNECTIONS, codex: { method: 'api-key', values: {}, models: {} } } }),
      secrets: { get: () => 'sk-test', set: () => {}, ids: () => [], unreadable: () => [] },
      keysFolder: '/data/agent-keys'
    } as unknown as Parameters<typeof configureAgents>[0])
  )

  /** A runner whose thread answers each turn with `turns`' next events, and what it was sent. */
  function chat(turns: Array<() => object[]>, saved?: string, env: Record<string, string> = { CODEX_HOME: '/nowhere' }) {
    const fake = fakeRunnerHost('codex', { model: 'gpt-6-sol', providerSessionId: saved })
    const ended: Array<() => void> = []
    const host = {
      ...fake.host,
      env: () => env,
      briefing: () => 'BRIEF',
      setProviderSessionId: (id: string) => void Object.assign(fake.host.chat, { providerSessionId: id }),
      turnEnded: (error?: string) => {
        fake.calls.push(['turnEnded', error])
        ended.shift()?.()
      }
    }
    const runner = new CodexRunner(host)
    const sent: unknown[] = []
    const thread = { runStreamed: async (input: unknown) => (sent.push(input), { events: turns.shift()?.() ?? [] }) }
    Object.assign(runner, { ensureThread: async () => thread })
    const say = async (text: string) => {
      const end = new Promise<void>((resolve) => ended.push(resolve))
      await runner.send(text)
      await end
    }
    const told = (name: string) => fake.calls.filter(([call]) => call === name).length
    return { say, sent, told, calls: fake.calls }
  }
  const on = (id: string) => () => [{ type: 'thread.started', thread_id: id }]

  it('is the briefing, in the first message only, once the thread started', async () => {
    // The first start fails: nothing was told, so the next message tells it.
    const { say, sent, told } = chat([() => [], on('t1'), on('t1')])
    await say('one')
    expect(told('briefingDelivered')).toBe(0)
    await say('one again')
    await say('two')
    expect(sent).toEqual(['BRIEF\n\n# Request\none', 'BRIEF\n\n# Request\none again', 'two'])
    expect(told('briefingDelivered')).toBe(1)
  })

  it('is not told again when it resumes', async () => {
    const { say, sent, told } = chat([on('t1')], 't1')
    await say('two')
    expect(sent).toEqual(['two'])
    expect(told('briefingDelivered')).toBe(0)
  })

  it('is told with the next message when Codex began another thread than the one to resume', async () => {
    const { say, sent, told } = chat([on('t2'), on('t2'), on('t2')], 't1')
    await say('one')
    expect(told('briefingDelivered')).toBe(0)
    await say('two')
    await say('three')
    expect(sent).toEqual(['one', 'BRIEF\n\n# Request\ntwo', 'three'])
    expect(told('briefingDelivered')).toBe(1)
  })

  it('may be gone once its rollout says it was compacted, said before the turn ends', async () => {
    const home = mkdtempSync(join(tmpdir(), 'renshi-codex-compact-'))
    const day = join(home, 'sessions', '2026', '12', '05')
    mkdirSync(day, { recursive: true })
    const rollout = (time: number) => writeFileSync(join(day, 'rollout-t1.jsonl'), JSON.stringify({ timestamp: new Date(time).toISOString(), type: 'compacted', payload: {} }))
    const compacting = () => {
      rollout(Date.now())
      return on('t1')()
    }
    rollout(Date.now() - 60_000)
    const { say, told, calls } = chat([on('t1'), compacting], 't1', { CODEX_HOME: home })
    await say('one')
    expect(told('compacted')).toBe(0)
    await say('two')
    expect(calls.map(([name]) => name).slice(-2)).toEqual(['compacted', 'turnEnded'])
    rmSync(home, { recursive: true, force: true })
  })
})

describe("a Codex chat's MCP servers", () => {
  it('read as used or failed after the last call, an error of the tool itself counting as used', () => {
    const fake = fakeRunnerHost('codex')
    const runner = new CodexRunner(fake.host) as unknown as { listed: unknown; handleItem(item: unknown, done: boolean): void }
    const last = () => fake.calls.findLast(([name]) => name === 'setMcpServers')?.[1]
    const call = (extra: object, done = true) => runner.handleItem({ id: 'i', type: 'mcp_tool_call', server: 'pg', tool: 'query', arguments: {}, ...extra }, done)
    // The list could not be read: what one call says is not the whole list.
    call({ status: 'completed' })
    expect(last()).toBe('unknown')
    const pg = { name: 'pg', status: 'unknown', from: 'user' }
    runner.listed = [pg, { name: 'other', status: 'unknown', from: 'user' }]
    call({ status: 'in_progress' }, false)
    expect(last()).toBe('unknown')
    call({ status: 'failed', error: { message: 'connection refused' } })
    expect(last()).toEqual([{ ...pg, status: 'failed', error: 'connection refused' }, { name: 'other', status: 'unknown', from: 'user' }])
    call({ status: 'failed', result: { content: [], isError: true } })
    expect(last()).toMatchObject([{ status: 'used' }, { status: 'unknown' }])
    // A call Codex refused: the server is as it was.
    call({ status: 'failed', error: { message: 'MCP tool call requires approval, but approval policy is never' } })
    expect(last()).toMatchObject([{ status: 'used' }, { status: 'unknown' }])
    // Turned off since, or still not signed in: the list says more than an old call.
    runner.listed = [{ ...pg, status: 'off' }]
    call({ status: 'completed' })
    expect(last()).toMatchObject([{ status: 'off' }])
    runner.listed = [{ ...pg, status: 'needs-sign-in' }]
    call({ status: 'failed', error: { message: '401' } })
    expect(last()).toEqual([{ ...pg, status: 'needs-sign-in' }])
  })
})

// A shebang script stands in for Codex.
describe.skipIf(process.platform === 'win32')("Codex's list of its servers", () => {
  beforeAll(() =>
    configureAgents({
      settings: () => ({ connections: DEFAULT_CONNECTIONS }),
      agentEnv: () => ({ CODEX_HOME: '/nowhere' }),
      secrets: { get: () => undefined, set: () => {}, ids: () => [], unreadable: () => [] }
    } as unknown as Parameters<typeof configureAgents>[0])
  )

  it('is read again at each turn and once a sign-in is done', async () => {
    const root = mkdtempSync(join(tmpdir(), 'renshi-codex-'))
    const signedIn = join(root, 'signed-in')
    const executable = join(root, 'codex')
    writeFileSync(
      executable,
      `#!${process.execPath}
const fs = require('fs')
const done = fs.existsSync(${JSON.stringify(signedIn)})
if (process.argv[3] === 'list') console.log(JSON.stringify([{ name: 'gh', auth_status: done ? 'o_auth' : 'not_logged_in', transport: {} }]))
else { console.log('https://sign.in/x\\n'); fs.writeFileSync(${JSON.stringify(signedIn)}, ''); setTimeout(() => process.exit(0), 100) }
`,
      { mode: 0o755 }
    )
    try {
      const fake = fakeRunnerHost('codex')
      const runner = new CodexRunner(fake.host)
      const thread = { runStreamed: async () => ({ events: (async function* () {})() }) }
      Object.assign(runner, { thread, threadOn: connectionFingerprint('codex'), cli: { executable, env: { PATH: process.env.PATH }, cwd: root, overrides: [] } })
      const said = () => fake.calls.filter(([name]) => name === 'setMcpServers').map(([, servers]) => (servers === 'unknown' ? servers : (servers as { status: string }[])[0].status))
      await runner.send('one')
      await vi.waitFor(() => expect(said()).toEqual(['unknown', 'needs-sign-in']), 5_000)
      await runner.send('two')
      await vi.waitFor(() => expect(said()).toEqual(['unknown', 'needs-sign-in', 'needs-sign-in']), 5_000)
      expect(await runner.signInMcpServer('gh')).toBe('https://sign.in/x')
      await vi.waitFor(() => expect(said().at(-1)).toBe('unknown'), 5_000)
      expect(said()).toHaveLength(4)
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })
})
