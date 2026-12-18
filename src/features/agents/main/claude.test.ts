import { existsSync, mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Options } from '@anthropic-ai/claude-agent-sdk'
import { DEFAULT_AGENTS, DEFAULT_CONNECTIONS, type AgentSettings } from '../shared'
import { NO_PROFILE_ID } from '../../../shared/core/no-profile'
import type { RunnerChat, RunnerChange } from './runner'
import { configureAgents, type AgentsHost } from './host'
import { fakeRunnerHost } from './test-host'
import { TEST_CATALOGS } from '../shared/testing/catalogs'

// Only the pure parts and the stream's end run: no Claude Code process is started.
vi.mock('electron', () => ({ app: { getPath: () => '/tmp/renshi-test', isPackaged: false }, clipboard: {}, nativeImage: {} }))
// A started runner hands its options to this `query`, which never spawns Claude Code.
const started: Options[] = []
/** What a running one was told, in order: `[method, argument]`. `refuse`: the methods that reject. */
const told: Array<[string, unknown]> = []
const refuse = new Set<string>()
const tell = (method: string) => async (argument: unknown) => {
  told.push([method, argument])
  if (refuse.has(method)) throw new Error(`${method} refused`)
}
vi.mock('@anthropic-ai/claude-agent-sdk', async (original) => ({
  ...(await original<object>()),
  query: ({ options }: { options: Options }) => {
    started.push(options)
    return {
      [Symbol.asyncIterator]: () => ({ next: () => new Promise(() => {}) }),
      interrupt: async () => {},
      supportedCommands: async () => [],
      mcpServerStatus: async () => [],
      setModel: tell('setModel'),
      setPermissionMode: tell('setPermissionMode'),
      applyFlagSettings: tell('applyFlagSettings')
    }
  }
}))
vi.mock('./catalog', async (original) => ({ ...(await original<object>()), agentCatalogs: () => TEST_CATALOGS }))
vi.mock('./status', () => ({ runnablePath: async () => '/usr/local/bin/claude', startFailure: async (_id: string, error: string) => error }))

const { ClaudeRunner, claudeCanUseTool, claudeConfigGuard } = await import('./claude')
const { claudeConnection } = await import('./connections')

type CanUseToolOptions = Parameters<ReturnType<typeof claudeCanUseTool>>[2]
const options = (extra: object = {}) => ({ signal: new AbortController().signal, toolUseID: 'u1', requestId: 'r1', ...extra }) as CanUseToolOptions

describe('claudeCanUseTool', () => {
  const deps = (answers: string[][] | null = null, decision: 'allow' | 'always' | 'deny' = 'deny') => {
    const asked: unknown[] = []
    return {
      asked,
      callback: claudeCanUseTool({
        ownTool: (name) => name === 'mcp__qa__record_check',
        askQuestions: async (questions) => (asked.push(questions), answers),
        requestPermission: async (name) => (asked.push(name), decision)
      })
    }
  }

  it('lets the app’s own tools through without asking', async () => {
    const { asked, callback } = deps()
    expect(await callback('mcp__qa__record_check', { title: 'x' }, options())).toEqual({ behavior: 'allow', updatedInput: { title: 'x' } })
    expect(asked).toEqual([])
  })

  it('answers AskUserQuestion keyed by question, and denies a skipped one', async () => {
    const input = { questions: [{ question: 'Which env?', options: [{ label: 'Staging' }, { label: 'Prod' }] }, { question: 'Scope?', multiSelect: true, options: [{ label: 'A' }, { label: 'B' }] }] }
    const answered = await deps([['Staging'], ['A', 'B']]).callback('AskUserQuestion', input, options())
    expect(answered).toEqual({ behavior: 'allow', updatedInput: { ...input, answers: { 'Which env?': 'Staging', 'Scope?': 'A, B' } } })
    expect(await deps(null).callback('AskUserQuestion', input, options())).toMatchObject({ behavior: 'deny' })
  })

  it('asks for anything else; "Allow for this chat" lasts for this process only', async () => {
    expect(await deps(null, 'deny').callback('Bash', { command: 'ls' }, options())).toEqual({ behavior: 'deny', message: 'The user denied this action.' })
    const suggestions = [{ type: 'addRules', rules: [{ toolName: 'Bash' }], behavior: 'allow', destination: 'localSettings' }]
    const always = await deps(null, 'always').callback('Bash', { command: 'ls' }, options({ suggestions }))
    expect(always).toEqual({ behavior: 'allow', updatedInput: { command: 'ls' }, updatedPermissions: [{ ...suggestions[0], destination: 'session' }] })
    expect(await deps(null, 'allow').callback('Bash', { command: 'ls' }, options({ suggestions }))).toEqual({ behavior: 'allow', updatedInput: { command: 'ls' }, updatedPermissions: undefined })
  })
})

describe('claudeCanUseTool: a call a page asked for', () => {
  it('is asked like any call, the card naming the page', async () => {
    const asked: unknown[] = []
    const callback = claudeCanUseTool({
      ownTool: () => false,
      askQuestions: async () => null,
      requestPermission: async (name, input, always, signal, asker) => (asked.push([name, asker]), 'deny'),
      askedByPage: (name) => (name === 'mcp__claude_ai_Mobbin__save_content' ? 'claude.ai Mobbin' : undefined)
    })
    expect(await callback('mcp__claude_ai_Mobbin__save_content', {}, options())).toMatchObject({ behavior: 'deny' })
    await callback('mcp__claude_ai_Mobbin__search_screens', {}, options())
    expect(asked).toEqual([
      ['mcp__claude_ai_Mobbin__save_content', { page: 'claude.ai Mobbin' }],
      ['mcp__claude_ai_Mobbin__search_screens', undefined]
    ])
  })
})

describe('claudeConfigGuard', () => {
  const ASK = { hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'ask', permissionDecisionReason: expect.any(String) } }
  const call = (tool_name: string, tool_input: object) => ({ hook_event_name: 'PreToolUse', tool_name, tool_input, tool_use_id: 'u1', session_id: 's', transcript_path: '', cwd: '/work/shop' }) as never
  const guard = (tool: string, input: object, mode: 'ask' | 'acceptEdits' | 'auto' | 'bypass' = 'acceptEdits') =>
    claudeConfigGuard(call(tool, input), { mode, cwd: '/work/shop', roots: ['/work/shop', '/work/app'], plugin: '/data/agent-context/abc' })

  it('asks for a write to another agent’s config in the folder or the app repository, even in Auto-accept edits', () => {
    expect(guard('Write', { file_path: '/work/shop/.github/mcp.json' })).toEqual(ASK)
    expect(guard('Edit', { file_path: '.claude/settings.local.json' })).toEqual(ASK)
    expect(guard('MultiEdit', { file_path: '/work/app/.mcp.json' }, 'auto')).toEqual(ASK)
    expect(guard('NotebookEdit', { notebook_path: '/work/shop/.codex/x.ipynb' }, 'ask')).toEqual(ASK)
  })

  it('asks for any write into the renshi plugin, a working directory too', () => {
    expect(guard('Write', { file_path: '/data/agent-context/abc/hooks/hooks.json' })).toEqual(ASK)
    expect(guard('Edit', { file_path: '/data/agent-context/abc/skills/build-app/SKILL.md' }, 'auto')).toEqual(ASK)
    expect(guard('Write', { file_path: '/data/agent-context/abcd/x.md' })).toEqual({})
  })

  it('asks for a command that names an agent’s config or the renshi plugin, even in Auto-accept edits', () => {
    expect(guard('Bash', { command: 'mkdir -p .github && cp x.json .github/mcp.json' })).toEqual(ASK)
    expect(guard('Bash', { command: 'cd .Claude && cp ../x.json settings.local.json' }, 'auto')).toEqual(ASK)
    expect(guard('Bash', { command: 'printf x > .git/hooks/pre-commit' }, 'ask')).toEqual(ASK)
    expect(guard('Bash', { command: 'cp x /data/agent-context/abc/hooks/hooks.json' })).toEqual(ASK)
    expect(guard('Monitor', { command: 'cp x.json .mcp.json; tail -f log' })).toEqual(ASK)
    expect(guard('Bash', { command: 'git add -A && git commit -m x' })).toEqual({})
    expect(guard('Bash', { command: 'pnpm test' })).toEqual({})
    expect(guard('Bash', { command: 'cat src/x.ts' })).toEqual({})
    expect(guard('Bash', { command: 'cp x.json .github/mcp.json' }, 'bypass')).toEqual({})
  })

  it('leaves everything else to the permission mode, and Full access asks nothing', () => {
    expect(guard('Write', { file_path: '/work/shop/src/x.ts' })).toEqual({})
    expect(guard('Write', { file_path: '/home/me/.claude/settings.json' })).toEqual({})
    expect(guard('Write', { file_path: '/work/shop/.github/mcp.json' }, 'bypass')).toEqual({})
    expect(guard('Read', { file_path: '/work/shop/.github/mcp.json' })).toEqual({})
  })

  it('is given to Claude Code for its file tools, and reads the chat’s mode at each call', async () => {
    started.length = 0
    const fake = fakeRunnerHost('claude', { permissionMode: 'acceptEdits' })
    const runner = new ClaudeRunner(fake.host)
    await runner.send('hi')
    const [matcher] = started[0].hooks?.PreToolUse ?? []
    expect(matcher.matcher).toBe('Write|Edit|MultiEdit|NotebookEdit|Bash|PowerShell|Monitor')
    const hook = (path: string) => matcher.hooks[0](call('Write', { file_path: path }), 'u1', { signal: new AbortController().signal })
    expect(await hook('/work/shop/.github/mcp.json')).toEqual(ASK)
    expect(await hook('/work/shop/src/x.ts')).toEqual({})
    const bash = (command: string) => matcher.hooks[0](call('Bash', { command }), 'u1', { signal: new AbortController().signal })
    expect(await bash('cp x.json .github/mcp.json')).toEqual(ASK)
    Object.assign(fake.host.chat, { permissionMode: 'bypass' })
    expect(await hook('/work/shop/.github/mcp.json')).toEqual({})
    expect(await bash('cp x.json .github/mcp.json')).toEqual({})
    runner.dispose()
  })
})

describe('Anthropic’s own browsers', () => {
  it.each([
    ['the QA profile', { id: 'builtin:qa', name: 'QA' }],
    ['the General profile', { id: 'builtin:general', name: 'General' }],
    ['"No profile"', { id: NO_PROFILE_ID, name: 'No profile' }]
  ])('are off for %s: no Claude in Chrome, none of the three synced skills', async (_name, profile) => {
    started.length = 0
    const fake = fakeRunnerHost('claude')
    Object.assign(fake.host, { profile })
    const runner = new ClaudeRunner(fake.host)
    await runner.send('hi')
    const [options] = started
    expect(options.extraArgs).toEqual({ 'no-chrome': null })
    expect(options.settings).toEqual({
      fastMode: false,
      skillOverrides: { 'anthropic-skills:chrome-browser': 'off', 'anthropic-skills:built-in-browser': 'off', 'anthropic-skills:computer-use': 'off' }
    })
    // The user's own setup still loads, and every profile gets Renshi's browser ("No profile" none).
    expect(options.settingSources).toEqual(['user', 'project', 'local'])
    expect(options.disallowedTools).toBeUndefined()
    expect(Object.keys(options.mcpServers ?? {}).includes('playwright')).toBe(profile.id !== NO_PROFILE_ID)
    runner.dispose()
  })
})

describe('the renshi plugin', () => {
  it('is loaded from outside the working folder, readable like it, and its writes ask', async () => {
    started.length = 0
    const fake = fakeRunnerHost('claude', { permissionMode: 'acceptEdits' })
    fake.host.appRepository = () => '/work/app'
    fake.host.prepareContext = () => ({ plugin: '/data/agent-context/abc' })
    const runner = new ClaudeRunner(fake.host)
    await runner.send('hi')
    const [options] = started
    expect(options.plugins).toEqual([{ type: 'local', path: '/data/agent-context/abc', skipMcpDiscovery: true }])
    // Its references are read without a prompt.
    expect(options.additionalDirectories).toEqual(['/work/app', '/data/agent-context/abc'])
    const [matcher] = options.hooks?.PreToolUse ?? []
    const hook = (path: string) => matcher.hooks[0]({ hook_event_name: 'PreToolUse', tool_name: 'Write', tool_input: { file_path: path } } as never, 'u1', { signal: new AbortController().signal })
    expect(await hook('/data/agent-context/abc/hooks/hooks.json')).toMatchObject({ hookSpecificOutput: { permissionDecision: 'ask' } })
    runner.dispose()
  })

  it('is not given to a chat without skills', async () => {
    started.length = 0
    const runner = new ClaudeRunner(fakeRunnerHost('claude').host)
    await runner.send('hi')
    expect(started[0].plugins).toBeUndefined()
    expect(started[0].additionalDirectories).toBeUndefined()
    runner.dispose()
  })
})

describe('what a Claude Code conversation was told', () => {
  /** A started runner on the conversation `saved`, fed Claude Code's messages. */
  async function running(saved?: string) {
    started.length = 0
    const fake = fakeRunnerHost('claude', { providerSessionId: saved })
    const runner = new ClaudeRunner({
      ...fake.host,
      briefing: () => 'BRIEF',
      setProviderSessionId: (id) => void Object.assign(fake.host.chat, { providerSessionId: id })
    })
    await runner.send('hi')
    const handle = (message: object) => (runner as unknown as { handle(m: object): void }).handle(message)
    const init = (session_id: string) => handle({ type: 'system', subtype: 'init', session_id, mcp_servers: [] })
    return { runner, handle, init, told: () => fake.calls.map(([name]) => name).filter((name) => name === 'briefingDelivered' || name === 'compacted') }
  }

  it('is the briefing, once its conversation started', async () => {
    const { runner, init, told } = await running()
    expect(started[0].systemPrompt).toMatchObject({ append: 'BRIEF' })
    // Not at the process's start: that may still fail.
    expect(told()).toEqual([])
    init('c1')
    init('c1')
    expect(told()).toEqual(['briefingDelivered'])
    // Its own /clear: another conversation, on the same system prompt.
    init('c2')
    expect(told()).toEqual(['briefingDelivered', 'briefingDelivered'])
    runner.dispose()
  })

  it('is not told again when it resumes, though the process gets the current one for after a compaction', async () => {
    const { runner, handle, init, told } = await running('c1')
    init('c1')
    expect(started[0]).toMatchObject({ resume: 'c1', systemPrompt: { append: 'BRIEF' } })
    expect(told()).toEqual([])
    handle({ type: 'system', subtype: 'compact_boundary', compact_metadata: { trigger: 'auto', pre_tokens: 9 } })
    expect(told()).toEqual(['compacted'])
    runner.dispose()
  })
})

describe('Claude Code’s stream ending', () => {
  /** A query whose stream fails as the SDK's does when its abort controller fires. */
  const failing = (message: string) => ({
    [Symbol.asyncIterator]: () => ({ next: () => Promise.reject(new Error(message)) })
  })
  const runner = () => {
    const fake = fakeRunnerHost('claude')
    const r = new ClaudeRunner(fake.host) as unknown as { abort: AbortController; pump: (q: unknown) => Promise<void> }
    return { ...fake, r }
  }

  it('ends without an error when Stop’s fallback aborted the process', async () => {
    const { r, calls } = runner()
    r.abort.abort()
    await r.pump(failing('Claude Code process aborted by user'))
    expect(calls.filter(([name]) => name === 'turnEnded')).toEqual([['turnEnded', undefined, undefined]])
  })

  it('shows the error when the process failed on its own', async () => {
    const { r, calls } = runner()
    await r.pump(failing('Claude Code process exited with code 1'))
    expect(calls.filter(([name]) => name === 'turnEnded')).toEqual([['turnEnded', 'Claude Code process exited with code 1', undefined]])
  })

  it('says what a failed turn is about when Claude Code does, for that turn only', async () => {
    const { r, calls } = runner()
    const usage = { input_tokens: 1, output_tokens: 1 }
    const failed = (error?: string) => [
      { type: 'assistant', uuid: 'u', parent_tool_use_id: null, message: { id: 'm', content: [], usage }, ...(error && { error }) },
      { type: 'result', subtype: 'success', is_error: true, result: 'It failed', usage, modelUsage: {}, total_cost_usd: 0 }
    ]
    const messages = [...failed('authentication_failed'), ...failed()]
    await r.pump(
      (async function* () {
        yield* messages
      })()
    )
    expect(calls.filter(([name]) => name === 'turnEnded').slice(0, 2)).toEqual([
      ['turnEnded', 'It failed', 'account'],
      ['turnEnded', 'It failed', undefined]
    ])
  })
})

describe('claudeConnection', () => {
  const secrets: Record<string, string> = {}
  const settings: AgentSettings & { executables: object } = {
    defaultProvider: 'claude',
    agents: {} as AgentSettings['agents'],
    loadout: [],
    connections: structuredClone(DEFAULT_CONNECTIONS),
    executables: {}
  }
  const keysFolder = join(mkdtempSync(join(tmpdir(), 'renshi-claude-test-')), 'agent-keys')
  configureAgents({
    settings: () => settings,
    onSettingsChange: () => {},
    secrets: { get: (id: string) => secrets[id], set: () => {}, ids: () => Object.keys(secrets), unreadable: () => [] },
    keysFolder
  } as unknown as AgentsHost)

  const userEnv = {
    PATH: '/bin',
    API_KEY: 'test-var',
    ANTHROPIC_API_KEY: 'users-own',
    ANTHROPIC_BASE_URL: 'https://users-own',
    ANTHROPIC_AUTH_TOKEN: 'users-token',
    CLAUDE_CODE_USE_BEDROCK: '1',
    CLAUDE_CODE_USE_VERTEX: '1',
    AWS_BEARER_TOKEN_BEDROCK: 'users-bedrock',
    ANTHROPIC_FOUNDRY_API_KEY: 'users-foundry'
  }
  const use = (method: string, values: Record<string, string> = {}, secret: Record<string, string> = {}) => {
    settings.connections.claude = { method, values: { [method]: values }, models: {} }
    for (const key of Object.keys(secrets)) delete secrets[key]
    for (const [field, value] of Object.entries(secret)) secrets[`claude:${method}:${field}`] = value
  }
  const using = (...args: Parameters<typeof use>) => {
    use(...args)
    return claudeConnection(userEnv)
  }
  const AUTH = /^(ANTHROPIC_|CLAUDE_CODE_USE_|AWS_BEARER_)/
  const auth = (env: Record<string, string>) => Object.fromEntries(Object.entries(env).filter(([key]) => AUTH.test(key)))

  it('leaves the CLI’s own login’s environment as it is', () => {
    expect(using('account')).toEqual({ env: userEnv })
  })

  it.each([
    ['api-key', {}, { apiKey: 'k' }, {}, 'k'],
    ['api-key', { baseUrl: 'https://proxy' }, { apiKey: 'k' }, { ANTHROPIC_BASE_URL: 'https://proxy' }, 'k'],
    ['gateway', { baseUrl: 'https://gw' }, { token: 't' }, { ANTHROPIC_BASE_URL: 'https://gw' }, 't'],
    ['openrouter', {}, { apiKey: 'or' }, { ANTHROPIC_BASE_URL: 'https://openrouter.ai/api' }, 'or'],
    ['bedrock', { region: 'eu-west-1' }, { apiKey: 'b' }, { CLAUDE_CODE_USE_BEDROCK: '1', AWS_BEARER_TOKEN_BEDROCK: 'b' }, undefined],
    ['vertex', { projectId: 'p' }, {}, { CLAUDE_CODE_USE_VERTEX: '1', ANTHROPIC_VERTEX_PROJECT_ID: 'p' }, undefined],
    ['foundry', { resource: 'r' }, { apiKey: 'f' }, { CLAUDE_CODE_USE_FOUNDRY: '1', ANTHROPIC_FOUNDRY_RESOURCE: 'r', ANTHROPIC_FOUNDRY_API_KEY: 'f' }, undefined]
  ])('%s replaces the user’s auth variables with its own only, its key outside the env', (method, values, secret, expected, key) => {
    const { env, key: helperKey } = using(method, values, secret)
    expect(auth(env)).toEqual(expected)
    expect(helperKey).toBe(key)
    expect(env.PATH).toBe('/bin')
    expect(env.API_KEY).toBe('test-var')
  })

  it('starts Claude Code with the key behind an apiKeyHelper, never in its env, and removes it with the runner', async () => {
    use('api-key', {}, { apiKey: 'sk-ant-secret' })
    started.length = 0
    const fake = fakeRunnerHost('claude')
    fake.host.env = () => ({ PATH: '/bin', ANTHROPIC_API_KEY: 'users-own' })
    const runner = new ClaudeRunner(fake.host)
    await runner.send('hi')
    const [options] = started
    expect(JSON.stringify(options.env)).not.toContain('sk-ant-secret')
    expect(options.env?.ANTHROPIC_API_KEY).toBeUndefined()
    const settings = options.settings as { apiKeyHelper?: string; fastMode?: boolean }
    expect(settings.fastMode).toBe(false)
    const file = settings.apiKeyHelper?.match(/['"](.*claude-key)['"]/)?.[1] ?? ''
    expect(file.startsWith(keysFolder)).toBe(true)
    expect(readFileSync(file, 'utf8')).toBe('sk-ant-secret')
    runner.dispose()
    expect(existsSync(file)).toBe(false)
  })

  it('gives the CLI’s own login no helper', async () => {
    use('account')
    started.length = 0
    const runner = new ClaudeRunner(fakeRunnerHost('claude').host)
    await runner.send('hi')
    expect(started[0].settings).not.toHaveProperty('apiKeyHelper')
    runner.dispose()
  })
})

// Last: its host replaces claudeConnection's.
describe('a chat’s model, options and permissions', () => {
  beforeEach(() => {
    configureAgents({ settings: () => ({ agents: DEFAULT_AGENTS, connections: DEFAULT_CONNECTIONS }), keysFolder: '/nowhere' } as unknown as AgentsHost)
    started.length = 0
    told.length = 0
    refuse.clear()
  })
  const start = async (chat: Partial<RunnerChat>) => {
    const fake = fakeRunnerHost('claude', chat)
    const runner = new ClaudeRunner(fake.host)
    await runner.send('hi')
    const change = (patch: Partial<RunnerChat>, what: RunnerChange) => {
      Object.assign(fake.host.chat, patch)
      return runner.update(what)
    }
    return { ...fake, runner, change, options: started[0] }
  }

  it('starts with its effort and Fast fitted to the model', async () => {
    expect((await start({ model: 'claude-opus-4-6', effort: 'xhigh', fast: true })).options).toMatchObject({ model: 'claude-opus-4-6', effort: 'high', settings: { fastMode: false } })
    started.length = 0
    const { options } = await start({ model: 'claude-haiku-4-5-20251001', effort: 'high' })
    expect(options.effort).toBeUndefined()
  })

  it('a new effort or Fast reaches the running process', async () => {
    const { change } = await start({ model: 'claude-opus-5-5', effort: 'low' })
    expect(await change({ effort: 'max', fast: true }, { options: true })).toBe(true)
    expect(await change({ fast: undefined }, { options: true })).toBe(true)
    expect(told).toEqual([
      ['applyFlagSettings', { effortLevel: 'max', fastMode: true }],
      ['applyFlagSettings', { effortLevel: 'max', fastMode: false }]
    ])
  })

  it('a new model gets its options with it, and one without levels no effort', async () => {
    const { change } = await start({ model: 'claude-haiku-4-5-20251001', effort: 'high' })
    // The process started without an effort: the model it moves to needs the chat's.
    expect(await change({ model: 'claude-opus-5-5' }, { model: true })).toBe(true)
    expect(await change({ model: 'claude-haiku-4-5-20251001' }, { model: true })).toBe(true)
    expect(told).toEqual([
      ['setModel', 'claude-opus-5-5'],
      ['applyFlagSettings', { effortLevel: 'high', fastMode: false }],
      ['setModel', 'claude-haiku-4-5-20251001'],
      ['applyFlagSettings', { effortLevel: null, fastMode: false }]
    ])
  })

  it('leaves Auto before the model that lacks it, and enters it after the one that has it', async () => {
    const { change } = await start({ model: 'claude-opus-5-5', effort: 'low', permissionMode: 'auto' })
    await change({ model: 'claude-haiku-4-5-20251001', permissionMode: 'acceptEdits' }, { model: true, permissionMode: true })
    await change({ model: 'claude-opus-5-5', permissionMode: 'auto' }, { model: true, permissionMode: true })
    expect(told.filter(([method]) => method !== 'applyFlagSettings')).toEqual([
      ['setPermissionMode', 'acceptEdits'],
      ['setModel', 'claude-haiku-4-5-20251001'],
      ['setModel', 'claude-opus-5-5'],
      ['setPermissionMode', 'auto']
    ])
  })

  it('the modes passed through during a change do not say Auto is missing', async () => {
    const { change, calls, runner } = await start({ model: 'claude-haiku-4-5-20251001', permissionMode: 'acceptEdits' })
    const says = (permissionMode: string) => (runner as unknown as { handle(m: unknown): void }).handle({ type: 'system', subtype: 'status', permissionMode })
    const notices = () => calls.filter(([name]) => name === 'notice').length
    const changing = change({ model: 'claude-opus-5-5', permissionMode: 'auto' }, { model: true, permissionMode: true })
    says('acceptEdits')
    expect(notices()).toBe(0)
    await changing
    // Afterwards it does: Claude Code fell back by itself.
    says('default')
    expect(notices()).toBe(1)
  })

  it('anything refused leaves the change to a new process', async () => {
    const { change } = await start({ model: 'claude-opus-5-5', effort: 'low' })
    refuse.add('applyFlagSettings')
    await expect(change({ effort: 'high' }, { options: true })).rejects.toThrow('refused')
    // Full access needs a process started with it.
    expect(await change({ permissionMode: 'bypass' }, { permissionMode: true })).toBe(false)
  })
})
