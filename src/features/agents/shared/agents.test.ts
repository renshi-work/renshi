import { describe, expect, it } from 'vitest'
import type { ProviderId } from '../../../shared/core/agents'
import {
  DEFAULT_AGENTS,
  DEFAULT_CONNECTIONS,
  LOADOUT_SIZE,
  agentDefaults,
  agentPermission,
  agentSwitch,
  launchOptions,
  agentTabOrder,
  connectionModel,
  connectionModels,
  effortLabel,
  missingFields,
  modelChoices,
  modelLabel,
  noAgentReady,
  normalizeAgents,
  normalizeLoadout,
  resolvedDefaults,
  providerUsable,
  sessionDefaults,
  startingModel,
  type AgentCatalogs,
  type AgentConnections,
  type AgentSettings,
  type ProviderStatus
} from '.'
import { TEST_CATALOGS } from './testing/catalogs'

const connections = (patch: Partial<AgentConnections> = {}): AgentConnections => ({ ...structuredClone(DEFAULT_CONNECTIONS), ...patch })

const settings = (patch: Partial<AgentSettings> = {}): AgentSettings => ({
  defaultProvider: 'claude',
  agents: structuredClone(DEFAULT_AGENTS),
  loadout: [],
  connections: connections(),
  ...patch
})

const status = (id: ProviderId, ready = true): ProviderStatus => ({ id, installed: true, loggedIn: ready, detail: '', connection: 'account', secrets: [] })

describe('agentPermission', () => {
  it('turns Auto into Auto-accept edits for an agent without auto mode', () => {
    expect(agentPermission('claude', 'auto')).toBe('auto')
    expect(agentPermission('codex', 'auto')).toBe('ask')
    expect(agentPermission('copilot', 'auto')).toBe('acceptEdits')
    expect(agentPermission('codex', 'bypass')).toBe('bypass')
    expect(agentPermission('copilot', 'ask')).toBe('ask')
  })
})

describe('agent defaults', () => {
  it('leaves a model never picked empty: the CLI’s default, once read', () => {
    expect(agentDefaults({ codex: { model: ' ', effort: 'high' } }, 'codex')).toEqual({ model: '', effort: 'high' })
    expect(normalizeAgents(undefined)).toEqual(DEFAULT_AGENTS)
  })

  it('resolves a model never picked to the CLI’s default once its list is read, at its default effort, else Medium', () => {
    const s = settings()
    expect(resolvedDefaults(s, 'codex', TEST_CATALOGS)).toEqual({ model: 'gpt-6.3-astra', effort: 'medium' })
    expect(resolvedDefaults(s, 'claude', { ...TEST_CATALOGS, claude: { ...TEST_CATALOGS.claude, defaultModel: 'claude-opus-4-7' } })).toEqual({ model: 'claude-opus-4-7', effort: 'xhigh' })
    const noDefault = { ...TEST_CATALOGS, claude: { ...TEST_CATALOGS.claude, models: [{ id: 'm', label: 'M', efforts: ['low', 'medium', 'high'], fast: false, auto: true }], defaultModel: 'm' } }
    expect(resolvedDefaults(s, 'claude', noDefault)).toEqual({ model: 'm', effort: 'medium' })
    const loading = { ...TEST_CATALOGS, codex: { state: 'loading' as const, models: [], complete: false, remembered: [] } }
    expect(resolvedDefaults(s, 'codex', loading)).toEqual({ model: '', effort: '' })
    // Picked: kept, whatever the list.
    expect(resolvedDefaults(settings({ agents: { ...DEFAULT_AGENTS, codex: { model: 'gpt-6-sol', effort: 'low' } } }), 'codex', loading)).toEqual({ model: 'gpt-6-sol', effort: 'low' })
    // A connection with its own list: its first model.
    expect(resolvedDefaults(settings({ connections: connections({ claude: { method: 'bedrock', values: {}, models: {} } }) }), 'claude', loading).model).toBe('fable')
  })

  it('cleans the loadout: known agents, no duplicates, at most LOADOUT_SIZE, effort filled', () => {
    const agents = normalizeAgents(undefined)
    const many = Array.from({ length: 8 }, (_, i) => ({ provider: 'claude' as const, model: `m${i}`, effort: 'low' }))
    expect(normalizeLoadout(many, agents, 'claude')).toHaveLength(LOADOUT_SIZE)
    expect(
      normalizeLoadout(
        [
          { provider: 'codex', model: 'gpt-6-sol' },
          { provider: 'codex', model: 'gpt-6-sol', effort: 'high' },
          { provider: 'nope' as ProviderId, model: 'x' },
          { provider: 'claude', model: '' }
        ],
        agents,
        'claude'
      )
    ).toEqual([{ provider: 'codex', model: 'gpt-6-sol', effort: agents.codex.effort, fast: false }])
    // A loadout saved before Fast was set per model: it takes the agent's own setting, once.
    const fast = { ...agents, claude: { ...agents.claude, fast: true } }
    const saved = [{ provider: 'claude' as const, model: 'claude-opus-5-5', effort: 'high' }, { provider: 'claude' as const, model: 'claude-opus-5', effort: 'high', fast: false }]
    expect(normalizeLoadout(saved, fast, 'claude').map((m) => m.fast)).toEqual([true, false])
  })

  it('gives settings from before the loadout one from the default agent, then Claude Code and Codex, those with a model', () => {
    const agents = normalizeAgents({ claude: { model: 'claude-opus-5-5', effort: 'high' }, codex: { model: 'gpt-6-sol', effort: 'low' }, copilot: { model: 'gpt-9', effort: 'low' } })
    expect(normalizeLoadout(undefined, agents, 'copilot').map((m) => m.provider)).toEqual(['copilot', 'claude', 'codex'])
    expect(normalizeLoadout(undefined, agents, 'codex').map((m) => m.provider)).toEqual(['codex', 'claude'])
    // Never picked: nothing to put in it.
    expect(normalizeLoadout(undefined, normalizeAgents(undefined), 'claude')).toEqual([])
    // An emptied loadout stays empty.
    expect(normalizeLoadout([], agents, 'claude')).toEqual([])
  })
})

describe('connections', () => {
  it('offers the agent’s catalog, the aliases of a cloud, or the user’s list', () => {
    expect(connectionModels(connections(), 'claude')).toEqual({ catalog: true, models: [] })
    expect(connectionModels(connections({ claude: { method: 'bedrock', values: {}, models: {} } }), 'claude')).toEqual({
      catalog: false,
      models: ['fable', 'opus', 'sonnet', 'haiku']
    })
    expect(connectionModels(connections({ codex: { method: 'groq', values: {}, models: {} } }), 'codex').models).toEqual(['openai/gpt-oss-120b', 'openai/gpt-oss-20b'])
    expect(connectionModels(connections({ codex: { method: 'azure', values: {}, models: { azure: ['my-gpt'] } } }), 'codex')).toEqual({
      catalog: false,
      models: ['my-gpt']
    })
  })

  it('fits a model to the connection: kept, its alias on a cloud, else the first', () => {
    const bedrock = connections({ claude: { method: 'bedrock', values: {}, models: {} } })
    expect(connectionModel(bedrock, 'claude', 'claude-opus-5-5')).toBe('opus')
    expect(connectionModel(bedrock, 'claude', 'something-else')).toBe('fable')
    expect(connectionModel(connections(), 'claude', 'claude-opus-5-5')).toBe('claude-opus-5-5')
  })

  it('starts sessions and agent switches on the agent’s defaults, Fast only on a model that has it', () => {
    const s = settings({ agents: { ...DEFAULT_AGENTS, claude: { model: 'claude-sonnet-5', effort: 'high', fast: true }, codex: { model: 'gpt-6-sol', effort: 'low', fast: true } } })
    expect(sessionDefaults(s, 'claude')).toEqual({ model: 'claude-sonnet-5', effort: 'high', fast: true })
    expect(agentSwitch(s, 'claude', TEST_CATALOGS)).toEqual({ provider: 'claude', model: 'claude-sonnet-5', effort: 'high', fast: false })
    expect(agentSwitch(s, 'codex', TEST_CATALOGS)).toEqual({ provider: 'codex', model: 'gpt-6-sol', effort: 'low', fast: true })
    const cloud = settings({ connections: connections({ claude: { method: 'vertex', values: {}, models: {} } }) })
    // The CLI's default, as the cloud's alias.
    expect(agentSwitch(cloud, 'claude', TEST_CATALOGS).model).toBe('fable')
  })

  it('lists what a connection still needs', () => {
    const azure = connections({ codex: { method: 'azure', values: {}, models: {} } })
    expect(missingFields(azure, 'codex', () => false)).toEqual(['Endpoint', 'Azure OpenAI API key', 'a model'])
    const filled = connections({ codex: { method: 'azure', values: { azure: { baseUrl: 'https://r.openai.azure.com' } }, models: { azure: ['gpt'] } } })
    expect(missingFields(filled, 'codex', (field) => field === 'apiKey')).toEqual([])
    expect(missingFields(connections(), 'claude', () => false)).toEqual([])
  })
})

describe('launchOptions', () => {
  const launch = (chat: Omit<Parameters<typeof launchOptions>[2], 'provider'>, provider: ProviderId = 'claude', s = settings()) => launchOptions(s, TEST_CATALOGS, { provider, ...chat })

  it('fits what a chat saved to its model', () => {
    expect(launch({ model: 'claude-opus-4-6', effort: 'xhigh', fast: true })).toEqual({ model: 'claude-opus-4-6', effort: 'high', fast: false })
    expect(launch({ model: 'claude-opus-5-5', effort: 'max', fast: true })).toEqual({ model: 'claude-opus-5-5', effort: 'max', fast: true })
    expect(launch({ model: 'gpt-5.5', effort: 'ultra' }, 'codex')).toEqual({ model: 'gpt-5.5', effort: 'medium', fast: false })
  })
  it('asks no effort of a model without levels', () => {
    expect(launch({ model: 'claude-haiku-4-5', effort: 'high', fast: true })).toEqual({ model: 'claude-haiku-4-5', effort: undefined, fast: false })
  })
  it('sends a model no list describes what the chat saved while its agent is read, and no level or Fast once the agent left it out', () => {
    const loading: AgentCatalogs = { ...TEST_CATALOGS, codex: { state: 'loading', models: [], complete: false, remembered: [] } }
    expect(launchOptions(settings(), loading, { provider: 'codex', model: 'my-deployment', effort: 'xhigh', fast: true })).toEqual({ model: 'my-deployment', effort: 'xhigh', fast: true })
    expect(launch({ model: 'my-deployment', effort: 'xhigh', fast: true }, 'codex')).toEqual({ model: 'my-deployment', fast: false })
  })
  it("gives a chat saved without a model or effort its agent's defaults", () => {
    expect(launch({}, 'codex')).toEqual({ model: 'gpt-6.3-astra', effort: 'medium', fast: false })
  })
  it('fits them to the model its connection runs for it', () => {
    const cloud = settings({ connections: connections({ claude: { method: 'bedrock', values: {}, models: {} } }) })
    // The shipped list gives the `opus` alias no Fast, and `haiku` no effort.
    expect(launch({ model: 'claude-opus-5-5', effort: 'max', fast: true }, 'claude', cloud)).toEqual({ model: 'opus', effort: 'max', fast: false })
    expect(launch({ model: 'claude-haiku-5-5', effort: 'max' }, 'claude', cloud)).toEqual({ model: 'haiku', effort: undefined, fast: false })
  })
})

describe('model choices', () => {
  it('lists each agent’s catalog and the connection’s models, then extras, without duplicates', () => {
    const codexCustom = connections({ codex: { method: 'ollama', values: {}, models: {} } })
    const choices = modelChoices(TEST_CATALOGS, codexCustom, [{ provider: 'codex', id: 'gpt-oss:20b' }, { provider: 'codex', id: 'mine' }], 'codex')
    expect(choices).toEqual([
      { provider: 'codex', id: 'gpt-oss:20b', label: 'gpt-oss:20b' },
      { provider: 'codex', id: 'mine', label: 'mine' }
    ])
    const all = modelChoices(TEST_CATALOGS, connections())
    expect(all.find((c) => c.id === 'claude-opus-5-5')).toEqual({ provider: 'claude', id: 'claude-opus-5-5', label: 'Opus 5.5' })
    expect(new Set(all.map((c) => c.provider))).toEqual(new Set(['claude', 'codex', 'copilot', 'deepseek']))
  })

  it('names models and efforts', () => {
    expect(modelLabel(TEST_CATALOGS, 'claude', 'claude-opus-5-5')).toBe('Opus 5.5')
    expect(modelLabel(TEST_CATALOGS, 'claude', 'opus')).toBe('Opus')
    expect(modelLabel(TEST_CATALOGS, 'claude', 'unknown-1')).toBe('unknown-1')
    // The same id on two agents: each one's own name for it.
    expect(modelLabel(TEST_CATALOGS, 'codex', 'gpt-6.2-sol')).toBe('GPT-6.2-Sol')
    expect(modelLabel(TEST_CATALOGS, 'copilot', 'gpt-6.2-sol')).toBe('GPT-6.2 Sol')
    expect(effortLabel('xhigh')).toBe('Extra high')
    expect(effortLabel('medium')).toBe('Medium')
  })
})

describe('startingModel', () => {
  const loadout = [
    { provider: 'codex' as const, model: 'gpt-6-sol', effort: 'high', fast: false },
    { provider: 'claude' as const, model: 'claude-sonnet-5', effort: 'low', fast: true }
  ]

  it('starts on the first loadout model whose agent is ready', () => {
    expect(startingModel(settings({ loadout }), [status('claude'), status('codex', false)], TEST_CATALOGS)).toEqual({ provider: 'claude', model: 'claude-sonnet-5', effort: 'low', fast: false })
    // Before the statuses arrive, the first one.
    expect(startingModel(settings({ loadout }), [], TEST_CATALOGS).provider).toBe('codex')
  })

  it('without a ready loadout model, the default agent’s defaults (or a ready agent’s)', () => {
    expect(startingModel(settings({ defaultProvider: 'codex' }), [status('codex')], TEST_CATALOGS)).toEqual({ provider: 'codex', model: 'gpt-6.3-astra', effort: 'medium', fast: false })
    expect(startingModel(settings({ defaultProvider: 'codex' }), [status('codex', false), status('copilot')], TEST_CATALOGS).provider).toBe('copilot')
  })

  it('knows when no agent can run', () => {
    expect(noAgentReady([])).toBe(false)
    expect(noAgentReady([status('claude', false), { ...status('codex'), installed: false }])).toBe(true)
    expect(providerUsable([{ ...status('codex'), loggedIn: undefined }], 'codex')).toBe(true)
  })
})

describe('agentTabOrder', () => {
  it('starts in the order given', () => {
    expect(agentTabOrder([], ['claude', 'copilot'])).toEqual(['claude', 'copilot'])
  })

  it('appends added tabs at the end and never moves the others', () => {
    expect(agentTabOrder(['copilot'], ['claude', 'copilot'])).toEqual(['copilot', 'claude'])
    const withDeepseek = agentTabOrder(['copilot'], ['copilot', 'deepseek'])
    expect(agentTabOrder(withDeepseek, ['codex', 'copilot', 'deepseek'])).toEqual(['copilot', 'deepseek', 'codex'])
  })

  it('drops tabs no longer visible and keeps the rest in place', () => {
    expect(agentTabOrder(['copilot', 'claude', 'codex'], ['claude', 'codex'])).toEqual(['claude', 'codex'])
    expect(agentTabOrder(['copilot', 'claude'], ['copilot', 'claude'])).toEqual(['copilot', 'claude'])
  })
})
