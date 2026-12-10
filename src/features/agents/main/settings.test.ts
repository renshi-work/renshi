import { describe, expect, it } from 'vitest'
import { DEFAULT_AGENTS, DEFAULT_CONNECTIONS, LOADOUT_SIZE, type AgentSettings } from '../shared'
import { agentConnectionPatch, agentModelsPatch, defaultPermissionsPatch, fastModePatch, loadoutPatch, userOnlyField } from './settings'

const settings = (): AgentSettings => ({
  defaultProvider: 'claude',
  agents: structuredClone(DEFAULT_AGENTS),
  loadout: [],
  connections: structuredClone(DEFAULT_CONNECTIONS)
})

describe('the agents’ settings actions', () => {
  it('a loadout sets the default agent and each agent’s defaults from its first model', () => {
    const patch = loadoutPatch(settings(), [
      { provider: 'codex', model: 'gpt-6-sol', effort: 'high' },
      { provider: 'claude', model: 'claude-sonnet-5', effort: 'low' },
      { provider: 'codex', model: 'gpt-6-luna', effort: 'low' }
    ])
    expect(patch.defaultProvider).toBe('codex')
    expect(patch.agents?.codex).toEqual({ model: 'gpt-6-sol', effort: 'high' })
    expect(patch.agents?.claude).toEqual({ model: 'claude-sonnet-5', effort: 'low' })
    expect(patch.agents?.copilot).toEqual(DEFAULT_AGENTS.copilot)
    expect(patch.loadout).toHaveLength(3)
  })

  it('refuses a loadout over its size and keeps the default agent for an empty one', () => {
    const many = Array.from({ length: LOADOUT_SIZE + 1 }, (_, i) => ({ provider: 'claude' as const, model: `m${i}`, effort: 'low' }))
    expect(() => loadoutPatch(settings(), many)).toThrow(`at most ${LOADOUT_SIZE}`)
    expect(loadoutPatch({ ...settings(), defaultProvider: 'copilot' }, []).defaultProvider).toBe('copilot')
  })

  it('fast mode is Claude Code’s', () => {
    expect(fastModePatch(settings(), true).agents?.claude.fast).toBe(true)
  })

  it('switches a connection with its non-secret fields, keeping the other connections’ values', () => {
    const before = settings()
    before.connections.claude.values = { gateway: { baseUrl: 'https://gw' } }
    const patch = agentConnectionPatch(before, 'claude', 'bedrock', { region: 'eu-west-1' })
    expect(patch.connections?.claude).toEqual({ method: 'bedrock', values: { gateway: { baseUrl: 'https://gw' }, bedrock: { region: 'eu-west-1' } }, models: {} })
    expect(patch.connections?.codex).toEqual(before.connections.codex)
  })

  it('refuses unknown connections and fields, secrets, and from the agent the fields only the user fills', () => {
    expect(() => agentConnectionPatch(settings(), 'codex', 'nope')).toThrow('Unknown connection "nope"')
    expect(() => agentConnectionPatch(settings(), 'claude', 'bedrock', { nope: 'x' })).toThrow('has no field "nope"')
    expect(() => agentConnectionPatch(settings(), 'claude', 'bedrock', { apiKey: 'x' })).toThrow('is a secret')
    expect(() => agentConnectionPatch(settings(), 'claude', 'bedrock', { baseUrl: 'https://x' }, true)).toThrow('entered by the user')
    expect(agentConnectionPatch(settings(), 'claude', 'bedrock', { baseUrl: 'https://x' }).connections?.claude.values.bedrock).toEqual({ baseUrl: 'https://x' })
  })

  it('user-only fields: secrets and where the traffic goes', () => {
    expect(userOnlyField({ key: 'apiKey', label: 'Key', secret: true })).toBe(true)
    expect(userOnlyField({ key: 'baseUrl', label: 'Base URL' })).toBe(true)
    expect(userOnlyField({ key: 'resource', label: 'Resource' })).toBe(true)
    expect(userOnlyField({ key: 'region', label: 'Region' })).toBe(false)
  })

  it('lists the models of a connection that takes its own, trimmed and once each', () => {
    const before = settings()
    before.connections.codex.models = { groq: ['old'] }
    const patch = agentModelsPatch(before, 'codex', 'azure', [' my-deployment ', '', 'my-deployment', 'other'])
    expect(patch.connections?.codex.models).toEqual({ groq: ['old'], azure: ['my-deployment', 'other'] })
    expect(patch.connections?.codex.method).toBe(before.connections.codex.method)
  })

  it('refuses models for a connection that runs the agent’s own catalog', () => {
    expect(() => agentModelsPatch(settings(), 'claude', 'account', ['x'])).toThrow('own models')
    expect(() => agentModelsPatch(settings(), 'claude', 'nope', ['x'])).toThrow('Unknown connection')
  })

  it('the default permission mode is one of the four', () => {
    expect(defaultPermissionsPatch('bypass')).toEqual({ defaultPermissionMode: 'bypass' })
    expect(() => defaultPermissionsPatch('everything' as never)).toThrow('Unknown permission mode')
  })
})
