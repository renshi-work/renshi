import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { describe, expect, it, vi } from 'vitest'
import { DEFAULT_AGENTS, DEFAULT_CONNECTIONS, type AgentSettings, type LoadoutModel } from '../shared'
import { TEST_CATALOGS } from '../shared/testing/catalogs'
import { configureAgents, type AgentsHost } from './host'
import { agentModelsPatch } from './settings'
import { agentSettingsLines, registerAgentTools, type AgentChange, type AgentToolName } from './tools'

vi.mock('./catalog', async (original) => ({ ...(await original<object>()), agentCatalogs: () => TEST_CATALOGS }))

/** The agents' tools of the `settings` server, called as an agent calls them, on a fake host that checks each action as core's writer does. */
async function harness(settings: AgentSettings) {
  const writes: AgentChange[] = []
  const write = vi.fn(async (change: AgentChange) => {
    if (change.action.type === 'agent-models') agentModelsPatch(settings as Parameters<typeof agentModelsPatch>[0], change.action.provider, change.action.method, change.action.models)
    writes.push(change)
  })
  const server = new McpServer({ name: 'settings', version: '0' })
  registerAgentTools(server, { settings: () => settings, write })
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair()
  await server.connect(serverSide)
  const client = new Client({ name: 'agent', version: '0' })
  await client.connect(clientSide)
  const run = async (name: AgentToolName, args: Record<string, unknown>) => {
    const result = (await client.callTool({ name, arguments: args })) as { content: Array<{ text?: string }>; isError?: boolean }
    return { text: result.content.map((c) => c.text ?? '').join('\n'), isError: !!result.isError }
  }
  return { call: (args: Record<string, unknown>) => run('set_agent_models', args), setDefaults: (...models: Array<Record<string, unknown>>) => run('set_default_models', { models }), writes }
}

const withCodex = (method: string) => ({ connections: { ...DEFAULT_CONNECTIONS, codex: { ...DEFAULT_CONNECTIONS.codex, method } } }) as unknown as AgentSettings

describe('set_agent_models', () => {
  it("writes the list for the agent's current connection by default, as an app-wide change", async () => {
    const h = await harness(withCodex('azure'))
    const { text, isError } = await h.call({ agent: 'codex', models: [' gpt-5.2 ', 'o4-mini', 'gpt-5.2'] })
    expect(isError).toBe(false)
    expect(h.writes).toEqual([
      expect.objectContaining({ tool: 'set_agent_models', scope: 'app', action: { type: 'agent-models', provider: 'codex', method: 'azure', models: ['gpt-5.2', 'o4-mini'] } })
    ])
    expect(h.writes[0].change).toContain('gpt-5.2, o4-mini')
    expect(text).toContain('renshi://settings/')
  })

  it('uses the connection named', async () => {
    const h = await harness(withCodex('azure'))
    await h.call({ agent: 'codex', models: ['llama3'], method: 'ollama' })
    expect(h.writes[0].action).toMatchObject({ method: 'ollama', models: ['llama3'] })
  })

  it('says an empty list clears it', async () => {
    const h = await harness(withCodex('openrouter'))
    await h.call({ agent: 'codex', models: [] })
    expect(h.writes[0].change).toContain('cleared (any model id goes)')
  })

  it("gives back the action's error for a connection that takes no list of its own", async () => {
    const h = await harness(withCodex('account'))
    const { text, isError } = await h.call({ agent: 'codex', models: ['gpt-5.2'] })
    expect(isError).toBe(true)
    expect(text).toContain('takes no list of its own models')
    expect(h.writes).toEqual([])
  })
})

/** Every agent with its own sign-in and Renshi's defaults. */
const withLoadout = (...loadout: LoadoutModel[]): AgentSettings => ({ defaultProvider: 'claude', agents: DEFAULT_AGENTS, loadout, connections: DEFAULT_CONNECTIONS })
const opus = (over: Partial<LoadoutModel> = {}): LoadoutModel => ({ provider: 'claude', model: 'claude-opus-5-5', effort: 'high', fast: true, ...over })

describe('set_default_models', () => {
  it('writes each model with its own effort and Fast, and says so in the approval', async () => {
    const h = await harness(withLoadout())
    const { isError } = await h.setDefaults(
      { provider: 'claude', model: 'claude-opus-5-5', effort: 'xhigh', fast: true },
      { provider: 'claude', model: 'claude-haiku-4-5' },
      { provider: 'codex', model: 'gpt-6-sol', effort: 'low' }
    )
    expect(isError).toBe(false)
    expect(h.writes).toHaveLength(1)
    expect(h.writes[0]).toMatchObject({ tool: 'set_default_models', scope: 'app' })
    expect(h.writes[0].change).toBe('Default models: 1. Claude Code claude-opus-5-5 (Extra high, Fast), 2. Claude Code claude-haiku-4-5-20251001, 3. Codex gpt-6-sol (Low); the first is the default')
    expect(h.writes[0].action).toMatchObject({
      type: 'loadout',
      loadout: [
        { provider: 'claude', model: 'claude-opus-5-5', effort: 'xhigh', fast: true },
        { provider: 'claude', model: 'claude-haiku-4-5-20251001', fast: false },
        { provider: 'codex', model: 'gpt-6-sol', effort: 'low', fast: false }
      ]
    })
  })

  it('what is left out stays as the loadout has it, else the model’s default effort with Fast off', async () => {
    const h = await harness(withLoadout(opus()))
    await h.setDefaults({ provider: 'claude', model: 'claude-opus-5-5' }, { provider: 'claude', model: 'claude-sonnet-5' })
    expect(h.writes[0].action).toMatchObject({ loadout: [opus(), { model: 'claude-sonnet-5', effort: 'high', fast: false }] })
    await h.setDefaults({ provider: 'claude', model: 'claude-opus-5-5', fast: false })
    expect(h.writes[1].action).toMatchObject({ loadout: [opus({ fast: false })] })
  })

  it('takes a model’s other name for the model it stands for', async () => {
    const h = await harness(withLoadout())
    await h.setDefaults({ provider: 'claude', model: 'claude-haiku-4-5' })
    expect(h.writes[0].action).toMatchObject({ loadout: [{ model: 'claude-haiku-4-5-20251001' }] })
  })

  it.each([
    ['a model the agent does not offer', [{ provider: 'codex', model: 'gpt-2' }], 'Codex does not offer "gpt-2"'],
    ['an effort the model does not have', [{ provider: 'claude', model: 'claude-opus-4-6', effort: 'xhigh' }], '"claude-opus-4-6" has no effort "xhigh". Levels: low'],
    ['an effort for a model without levels', [{ provider: 'claude', model: 'claude-haiku-4-5', effort: 'low' }], 'has no effort levels'],
    ['Fast for a model without it', [{ provider: 'claude', model: 'claude-sonnet-5', fast: true }], 'has no fast mode'],
    ['the same model twice', [{ provider: 'claude', model: 'claude-haiku-4-5' }, { provider: 'claude', model: 'claude-haiku-4-5-20251001' }], 'is in the list twice']
  ])('refuses %s, and writes nothing', async (_, models, says) => {
    const h = await harness(withLoadout())
    const { text, isError } = await h.setDefaults(...models)
    expect(isError).toBe(true)
    expect(text).toContain(says)
    expect(h.writes).toEqual([])
  })

  it('any id goes on a connection whose own list is empty, without effort or Fast: nothing says it has them', async () => {
    const h = await harness({ ...withLoadout(), connections: { ...DEFAULT_CONNECTIONS, codex: { ...DEFAULT_CONNECTIONS.codex, method: 'azure' } } })
    expect((await h.setDefaults({ provider: 'codex', model: 'my-deployment', effort: 'xhigh' })).text).toContain('has no effort levels')
    expect((await h.setDefaults({ provider: 'codex', model: 'my-deployment', fast: true })).text).toContain('has no fast mode')
    expect(h.writes).toEqual([])
    await h.setDefaults({ provider: 'codex', model: 'my-deployment' })
    expect(h.writes[0].action).toMatchObject({ loadout: [{ model: 'my-deployment', fast: false }] })
    // The approval names no effort or Fast it would not run with.
    expect(h.writes[0].change).toContain('Codex my-deployment;')
  })
})

describe('agentSettingsLines', () => {
  it('gives the values set_default_models takes, fitted to each model', () => {
    const settings = withLoadout(opus({ effort: 'xhigh' }), opus({ model: 'claude-haiku-4-5-20251001' }), { provider: 'codex', model: 'gpt-5.5', effort: 'ultra', fast: false })
    configureAgents({ settings: () => settings, onSettingsChange: () => {}, secrets: { get: () => undefined, set: () => {}, ids: () => [], unreadable: () => [] } } as unknown as AgentsHost)
    const { models, agents } = agentSettingsLines(settings)
    expect(models.slice(1)).toEqual([
      '  1. Claude Code claude-opus-5-5 [effort xhigh; fast on]',
      '  2. Claude Code claude-haiku-4-5-20251001 [no effort levels]',
      '  3. Codex gpt-5.5 [effort medium]'
    ])
    const offered = agents.filter((line) => line.startsWith('- Models'))
    expect(offered[0]).toContain('claude-opus-5-5 [low, medium, high, xhigh, max; fast]')
    expect(offered[0]).toContain('claude-haiku-4-5-20251001 [no effort levels]')
  })
})
