import { chmodSync, existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_CONNECTIONS, type AgentSettings } from '../../shared'
import { configureAgents, type AgentsHost } from '../host'

// Copilot's client, and Claude Code's process, replaced: nothing is started.
const client = { start: vi.fn(async () => {}), listModels: vi.fn(async (): Promise<unknown> => []) }
const stopCopilotClient = vi.fn(async () => {})
vi.mock('../copilot-cli', () => ({ copilotClient: () => client, stopCopilotClient }))
const query = vi.fn()
vi.mock('@anthropic-ai/claude-agent-sdk', () => ({ query }))

const { CATALOG_PROBES } = await import('./probes')

const keysFolder = join(mkdtempSync(join(tmpdir(), 'renshi-probes-test-')), 'keys')
afterAll(() => rmSync(join(keysFolder, '..'), { recursive: true, force: true }))

// A Codex that answers as FAKE_CODEX says (../testing/fake-codex.mjs), its CODEX_HOME beside the keys.
const codexHome = join(keysFolder, '..')
const codex = join(codexHome, 'codex')
writeFileSync(codex, `#!/bin/sh\nexec '${process.execPath}' '${join(__dirname, '..', 'testing', 'fake-codex.mjs')}' "$@"\n`)
chmodSync(codex, 0o755)
let fake: object = {}

const settings = { connections: structuredClone(DEFAULT_CONNECTIONS) } as AgentSettings
configureAgents({
  settings: () => settings,
  onSettingsChange: () => {},
  agentEnv: () => ({ PATH: process.env.PATH ?? '/bin', CODEX_HOME: codexHome, FAKE_CODEX: JSON.stringify(fake) }),
  appVersion: '1.0.0',
  secrets: { get: () => 'sk-test', set: () => {}, ids: () => [], unreadable: () => [] },
  keysFolder
} as unknown as AgentsHost)

const agent = { path: '/bin/agent', version: '1' }
const never = new AbortController().signal

beforeEach(() => {
  settings.connections = structuredClone(DEFAULT_CONNECTIONS)
  stopCopilotClient.mockClear()
})

describe('Copilot’s probe', () => {
  it('lists the seat’s models and stops its process', async () => {
    client.listModels.mockResolvedValueOnce([{ id: 'auto' }, { id: 'gpt-9', name: 'GPT-9', supportedReasoningEfforts: ['low'] }])
    expect((await CATALOG_PROBES.copilot!.read(agent, never))?.models.map((m) => m.id)).toEqual(['gpt-9'])
    expect(stopCopilotClient).toHaveBeenCalledTimes(1)
  })

  it('stops its process when it fails, and when it is given up on', async () => {
    client.start.mockRejectedValueOnce(new Error('no'))
    await expect(CATALOG_PROBES.copilot!.read(agent, never)).rejects.toThrow('no')
    expect(stopCopilotClient).toHaveBeenCalledTimes(1)
    client.listModels.mockReturnValueOnce(new Promise(() => {}))
    const stop = new AbortController()
    void CATALOG_PROBES.copilot!.read(agent, stop.signal)
    await Promise.resolve()
    stop.abort()
    expect(stopCopilotClient).toHaveBeenCalledTimes(2)
  })
})

describe('Codex’s probe', () => {
  it('does not ask about another service’s models', () => {
    const asks = (method: string, values = {}) => {
      settings.connections.codex = { method, values: { [method]: values }, models: {} }
      return CATALOG_PROBES.codex!.asks()
    }
    expect(asks('account')).toBe(true)
    expect(asks('api-key')).toBe(true)
    expect(asks('api-key', { baseUrl: 'https://llm.example.com' })).toBe(false)
    for (const method of ['azure', 'openrouter', 'groq', 'ollama', 'gateway']) expect(asks(method)).toBe(false)
  })

  const level = (reasoningEffort: string) => ({ reasoningEffort, description: `${reasoningEffort}…` })
  const model = (id: string, has: object = {}) => ({
    id,
    model: id,
    displayName: id.toUpperCase(),
    description: `About ${id}`,
    hidden: false,
    supportedReasoningEfforts: [level('low'), level('ultra')],
    defaultReasoningEffort: 'low',
    serviceTiers: [{ id: 'priority', name: 'Fast', description: '2x speed, increased usage' }],
    isDefault: false,
    ...has
  })
  const log = () => (existsSync(join(codexHome, 'log')) ? readFileSync(join(codexHome, 'log'), 'utf8').split('\n').filter(Boolean) : [])
  const read = () => CATALOG_PROBES.codex!.read({ path: codex, version: '0.175.0' }, never)
  beforeEach(() => rmSync(join(codexHome, 'log'), { force: true }))

  it('reads every page of Codex’s own picker list, in its words', async () => {
    fake = { pages: [[model('gpt-a'), model('gpt-b', { isDefault: true })], [model('gpt-old', { hidden: true }), model('gpt-c')]] }
    const list = await read()
    expect(list?.models.map((m) => m.id)).toEqual(['gpt-a', 'gpt-b', 'gpt-c'])
    expect(list).toMatchObject({ complete: true, hidden: ['gpt-old'], defaultModel: 'gpt-b' })
    expect(list?.models[0]).toEqual({
      id: 'gpt-a',
      label: 'GPT-A',
      description: 'About gpt-a',
      efforts: ['low', 'ultra'],
      effortOptions: [{ id: 'low', description: 'low…' }, { id: 'ultra', description: 'ultra…' }],
      defaultEffort: 'low',
      fast: true,
      fastOption: { name: 'Fast', description: '2x speed, increased usage' },
      auto: false
    })
    expect(list?.policy).toBeUndefined()
    expect(log().filter((line) => line.startsWith('{'))).toEqual(['{"includeHidden":true}', '{"includeHidden":true,"cursor":"1"}'])
  })

  it('says when the organization turned Full access off', async () => {
    fake = { pages: [[model('gpt-a')]], requirements: { allowedSandboxModes: ['read-only', 'workspace-write'] } }
    expect((await read())?.policy).toEqual({ fullAccess: false })
    fake = { pages: [[model('gpt-a')]], requirements: { allowedSandboxModes: ['danger-full-access'] } }
    expect((await read())?.policy).toBeUndefined()
  })

  it('fails in Codex’s words', async () => {
    fake = { modelListError: 'failed to refresh token: 401 Unauthorized' }
    await expect(read()).rejects.toThrow('failed to refresh token: 401 Unauthorized')
  })

  it('falls back on `codex debug models` for a Codex without `model/list`', async () => {
    fake = { old: true, printed: [{ slug: 'gpt-x', display_name: 'GPT-X', visibility: 'list', priority: 1 }], bundled: [] }
    const list = await read()
    expect(list?.models.map((m) => m.label)).toEqual(['GPT-X'])
    expect(log()).toContain('debug models --bundled')
  })
})

describe('Claude Code’s probe', () => {
  it('runs without the user’s hooks or servers, the key through a file that goes with the process', async () => {
    settings.connections.claude = { method: 'api-key', values: {}, models: {} }
    const close = vi.fn()
    let options: { env: object; abortController: AbortController } | undefined
    query.mockImplementationOnce((params: { prompt: AsyncIterable<unknown>; options: typeof options }) => {
      options = params.options
      return {
        close,
        initializationResult: async () => ({ models: [{ value: 'opus', resolvedModel: 'claude-opus-5-5' }], account: {} }),
        async *[Symbol.asyncIterator]() {
          yield* params.prompt
        }
      }
    })
    const list = await CATALOG_PROBES.claude!.read(agent, never)
    expect(list?.models[0].id).toBe('claude-opus-5-5')
    expect(options).toMatchObject({ settingSources: ['user'], strictMcpConfig: true, persistSession: false, settings: { disableAllHooks: true, apiKeyHelper: expect.any(String) }, pathToClaudeCodeExecutable: '/bin/agent' })
    expect(JSON.stringify(options!.env)).not.toContain('sk-test')
    expect(options!.abortController.signal.aborted).toBe(true)
    expect(close).toHaveBeenCalled()
    expect(readdirSync(keysFolder)).toEqual([])
  })
})
