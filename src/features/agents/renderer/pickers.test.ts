import { describe, expect, it } from 'vitest'
import type { PermissionMode } from '../../../shared/core/agents'
import { DEFAULT_AGENTS, DEFAULT_CONNECTIONS, PROVIDER_IDS, fastOption, permissionModes, type AgentSettings } from '../shared'
import { PERMISSION_HINTS, defaultPermissionLine, effortOptions, newSlot, optionsLabel, permissionNote } from './pickers'
import { LOADING_CATALOGS, TEST_CATALOGS } from '../shared/testing/catalogs'
import type { AgentCatalogs, CatalogModel } from '../shared'

const settings: AgentSettings = { defaultProvider: 'claude', agents: structuredClone(DEFAULT_AGENTS), loadout: [], connections: structuredClone(DEFAULT_CONNECTIONS) }

describe('permissions', () => {
  it('says what each mode an agent offers means, and nothing about the others', () => {
    for (const id of PROVIDER_IDS) expect(Object.keys(PERMISSION_HINTS[id]).sort()).toEqual([...permissionModes(id, { auto: true })].sort())
  })

  const note = (provider: 'claude' | 'codex' | 'copilot', mode: PermissionMode, more: { model?: string; chosen?: PermissionMode; fixed?: boolean } = {}, connected = PROVIDER_IDS) =>
    permissionNote(TEST_CATALOGS, { provider, model: 'gpt-6-sol', mode, ...more }, connected)

  it('says the model has no Auto', () => {
    expect(note('claude', 'acceptEdits', { model: 'claude-haiku-4-5', chosen: 'auto' })).toBe('Auto is not available with Haiku 4.5. It comes back with a model that has it.')
    // The user settled on another mode.
    expect(note('claude', 'acceptEdits', { model: 'claude-haiku-4-5' })).toBe('Auto is not available with Haiku 4.5.')
    expect(note('claude', 'auto', { model: 'claude-opus-5-5' })).toBeUndefined()
  })

  it('says the organization turned Full access off', () => {
    const policed = { ...TEST_CATALOGS, codex: { ...TEST_CATALOGS.codex, policy: { fullAccess: false } } }
    expect(permissionNote(policed, { provider: 'codex', model: 'gpt-6-sol', mode: 'ask', chosen: 'bypass' }, ['codex'])).toBe('Your organization turned off Full access for Codex.')
    expect(permissionNote(policed, { provider: 'claude', model: 'claude-opus-5-5', mode: 'bypass' }, ['claude', 'codex'])).toBeUndefined()
  })

  it('says which choice comes back with another connected agent', () => {
    expect(note('codex', 'ask', {}, ['claude', 'codex'])).toBe('Codex has no Ask first. Back on Claude Code, this chat asks first again.')
    expect(note('codex', 'ask', { chosen: 'acceptEdits' })).toBe('Codex has no Auto-accept edits. Back on Claude Code or Copilot, this chat accepts edits again.')
    expect(note('copilot', 'acceptEdits', { chosen: 'auto' })).toBe('Copilot has no Auto. Back on Claude Code, this chat runs on Auto again.')
  })

  it('promises nothing that cannot happen', () => {
    // A started chat keeps its agent; DeepSeek has no Ask first either; Full access is the same everywhere.
    expect(note('codex', 'ask', { chosen: 'auto', fixed: true })).toBeUndefined()
    expect(note('codex', 'ask', {}, ['codex', 'deepseek'])).toBeUndefined()
    expect(note('codex', 'bypass')).toBeUndefined()
  })

  it('says what each connected agent runs with the default mode, on its default model', () => {
    const line = (mode: PermissionMode, s = settings) => defaultPermissionLine(TEST_CATALOGS, s, mode, ['claude', 'codex', 'deepseek'])
    expect(line('auto')).toBe('Claude Code: Auto · Codex: Sandboxed · DeepSeek: Sandboxed')
    expect(line('bypass')).toBe('Claude Code: Full access · Codex: Full access · DeepSeek: Full access')
    const haiku = { ...settings, agents: { ...settings.agents, claude: { model: 'claude-haiku-4-5', effort: 'medium' } } }
    expect(line('auto', haiku)).toMatch(/^Claude Code: Auto-accept edits · /)
  })
})

describe('options', () => {
  it('names only those the model has', () => {
    const label = (model: string, effort: string) => optionsLabel(TEST_CATALOGS, { provider: 'claude', model, effort, fast: true })
    expect(label('claude-opus-5-5', 'high')).toBe('High · Fast')
    expect(label('claude-opus-4-6', 'xhigh')).toBe('High')
    expect(label('claude-haiku-4-5', 'high')).toBe('')
    // A deployment no list describes (Azure): no effort or Fast shown, as none is sent.
    const azure: AgentCatalogs = { ...TEST_CATALOGS, codex: { state: 'live', models: [], complete: false, remembered: [] } }
    expect(optionsLabel(azure, { provider: 'codex', model: 'my-deployment', effort: 'xhigh', fast: true })).toBe('')
    expect(effortOptions(azure, 'codex', 'my-deployment')).toEqual([])
  })

  it('adds a loadout slot fitted to its model, without Fast', () => {
    const own = { ...settings, agents: { ...settings.agents, claude: { model: 'claude-opus-5-5', effort: 'xhigh', fast: true } } }
    expect(newSlot(TEST_CATALOGS, own, 'claude', 'claude-opus-4-6')).toEqual({ provider: 'claude', model: 'claude-opus-4-6', effort: 'high', fast: false })
  })

  it('names the levels and Fast as the agent does, describing them where it does', () => {
    const gpt: CatalogModel = {
      id: 'gpt-9',
      label: 'GPT-9',
      efforts: ['low', 'xhigh'],
      effortOptions: [{ id: 'low', description: 'Fast responses' }, { id: 'xhigh', name: 'Deep', description: 'Thinks long' }],
      fast: true,
      fastOption: { name: 'Priority', description: '2x speed, increased usage' },
      auto: false
    }
    const catalogs: AgentCatalogs = { ...TEST_CATALOGS, codex: { state: 'live', models: [gpt], complete: true, remembered: [] } }
    expect(effortOptions(catalogs, 'codex', 'gpt-9')).toEqual([
      { id: 'low', name: 'Low', description: 'Fast responses' },
      { id: 'xhigh', name: 'Deep', description: 'Thinks long' }
    ])
    expect(fastOption(catalogs, 'codex', 'gpt-9')).toEqual({ name: 'Priority', description: '2x speed, increased usage' })
    expect(optionsLabel(catalogs, { provider: 'codex', model: 'gpt-9', effort: 'xhigh', fast: true })).toBe('Deep · Priority')
    // Claude Code names no Fast and describes none.
    expect(fastOption(TEST_CATALOGS, 'claude', 'claude-opus-5-5')).toEqual({ name: 'Fast' })
  })

  it('adds a loadout slot at the model’s own default effort when none was picked, and as asked on an unread list', () => {
    expect(newSlot(TEST_CATALOGS, settings, 'claude', 'claude-opus-4-7')).toEqual({ provider: 'claude', model: 'claude-opus-4-7', effort: 'xhigh', fast: false })
    expect(newSlot(LOADING_CATALOGS, settings, 'claude', 'claude-opus-4-7')).toEqual({ provider: 'claude', model: 'claude-opus-4-7', effort: 'medium', fast: false })
  })
})
