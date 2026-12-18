import { describe, expect, it } from 'vitest'
import { agentPermission, chatPermission, droppedOptions, effortLabel, fitEffort, fitOptions, modelCapabilities, modelIsNew, modelLabel, modelUnlisted, NEW_MODEL_MS, permissionLabel, permissionModes, type ChosenOptions } from './capabilities'
import { TEST_CATALOGS } from './testing/catalogs'
import type { AgentCatalogs, CatalogModel, ModelCapabilities } from './types'

const can = (efforts: string[], more: Partial<ModelCapabilities> = {}): ModelCapabilities => ({ efforts, fast: false, auto: false, ...more })
const model = (id: string, more: Partial<CatalogModel> = {}): CatalogModel => ({ id, label: id, ...can(['low', 'medium', 'high']), ...more })
const claudeLists = (models: CatalogModel[], complete = true, remembered: CatalogModel[] = []): AgentCatalogs => ({ ...TEST_CATALOGS, claude: { state: 'live', models, complete, remembered } })

describe('fitEffort', () => {
  it('keeps a level the model takes', () => expect(fitEffort(can(['low', 'high']), 'high')).toBe('high'))
  it('takes the model’s own default when it does not take the level asked', () => {
    expect(fitEffort(can(['low', 'medium', 'high', 'max'], { defaultEffort: 'medium' }), 'xhigh')).toBe('medium')
    expect(fitEffort(can(['medium', 'high'], { defaultEffort: 'high' }), 'low')).toBe('high')
  })
  it('else lowers to the closest level under the one asked, else the lowest', () => {
    expect(fitEffort(can(['low', 'medium', 'high', 'max']), 'xhigh')).toBe('high')
    expect(fitEffort(can(['low', 'medium']), 'ultra')).toBe('medium')
    expect(fitEffort(can(['medium', 'high']), 'low')).toBe('medium')
    expect(fitEffort(can(['medium', 'high'], { defaultEffort: 'gone' }), 'a-level-nobody-knows')).toBe('medium')
  })
  it('keeps the choice on a model without levels, for the next model', () => expect(fitEffort(can([]), 'xhigh')).toBe('xhigh'))
})

describe('capabilities', () => {
  it('finds a model by its other names, and makes up no level or Fast for an unknown one', () => {
    const catalogs = claudeLists([model('claude-opus-9', { aliases: ['opus'], label: 'Opus 9', fast: true, auto: true })])
    expect(modelCapabilities(catalogs, 'claude', 'opus')).toMatchObject({ fast: true, auto: true })
    expect(modelCapabilities(catalogs, 'codex', 'typed-by-hand')).toEqual({ efforts: [], fast: false, auto: false })
  })
  it('a context size in the id is the same model', () => {
    expect(modelCapabilities(TEST_CATALOGS, 'claude', 'claude-opus-4-6[1m]')).toEqual(modelCapabilities(TEST_CATALOGS, 'claude', 'claude-opus-4-6'))
    expect(modelLabel(claudeLists([model('claude-opus-9', { aliases: ['opus'], label: 'Opus 9' })]), 'claude', 'opus[1m]')).toBe('Opus 9')
    expect(modelUnlisted(claudeLists([model('claude-opus-9')]), 'claude', 'claude-opus-9[1m]')).toBe(false)
  })
  it('names a model the agent no longer lists from its last list, never from one shipped with the app', () => {
    const catalogs = claudeLists([model('claude-opus-9')], true, [model('claude-opus-5-5', { label: 'Opus 5.5' })])
    expect(modelLabel(catalogs, 'claude', 'claude-opus-5-5')).toBe('Opus 5.5')
    expect(modelUnlisted(catalogs, 'claude', 'claude-opus-5-5')).toBe(true)
    expect(modelLabel(claudeLists([]), 'claude', 'claude-opus-5-5')).toBe('claude-opus-5-5')
    // An agent that gives only part of its models says nothing about the others.
    expect(modelUnlisted(claudeLists([model('claude-opus-9')], false), 'claude', 'claude-opus-5-5')).toBe(false)
  })
  it('a model is new for a week', () => {
    expect(modelIsNew(model('m', { newSince: 1000 }), 1000 + NEW_MODEL_MS - 1)).toBe(true)
    expect(modelIsNew(model('m', { newSince: 1000 }), 1000 + NEW_MODEL_MS)).toBe(false)
    expect(modelIsNew(model('m'))).toBe(false)
  })
  it('fits Fast and effort to the model', () => {
    const catalogs = claudeLists([model('a', { efforts: ['low'] })])
    expect(fitOptions(catalogs, { provider: 'claude', model: 'a', effort: 'max', fast: true })).toEqual({ provider: 'claude', model: 'a', effort: 'low', fast: false })
  })
  it('fits nothing to a model no list knows, whatever its agent’s list is doing', () => {
    const value = { provider: 'claude' as const, model: 'claude-opus-5-5', effort: 'max', fast: true }
    const loading = (remembered: CatalogModel[] = []): AgentCatalogs => ({ ...TEST_CATALOGS, claude: { state: 'loading', models: [], complete: false, remembered } })
    expect(fitOptions(loading(), value)).toEqual(value)
    expect(fitOptions(loading([model('claude-opus-5-5', { efforts: ['low'] })]), value)).toMatchObject({ effort: 'low', fast: false })
    expect(fitOptions(claudeLists([]), value)).toEqual(value)
  })
  it('names the levels', () => expect([effortLabel('xhigh'), effortLabel('low'), effortLabel('ultra')]).toEqual(['Extra high', 'Low', 'Ultra']))
})

describe('permission modes', () => {
  it('each agent offers its own', () => {
    expect(permissionModes('claude', { auto: true })).toEqual(['ask', 'acceptEdits', 'auto', 'bypass'])
    expect(permissionModes('claude', { auto: false })).toEqual(['ask', 'acceptEdits', 'bypass'])
    expect(permissionModes('codex', { auto: true })).toEqual(['ask', 'bypass'])
    expect(permissionModes('deepseek', { auto: false })).toEqual(['ask', 'bypass'])
    expect(permissionLabel('codex', 'ask')).toBe('Sandboxed')
    expect(permissionLabel('claude', 'ask')).toBe('Ask first')
  })
  it('never becomes Full access by itself', () => {
    for (const provider of ['claude', 'codex', 'copilot', 'deepseek'] as const)
      for (const mode of ['ask', 'acceptEdits', 'auto'] as const)
        for (const auto of [true, false]) expect(agentPermission(provider, mode, { auto })).not.toBe('bypass')
  })
  it('leaves Full access out when the organization turned it off', () => {
    const policed = { ...TEST_CATALOGS, codex: { ...TEST_CATALOGS.codex, policy: { fullAccess: false } } }
    expect(modelCapabilities(policed, 'codex', 'gpt-6-sol').fullAccess).toBe(false)
    expect(modelCapabilities(TEST_CATALOGS, 'codex', 'gpt-6-sol')).not.toHaveProperty('fullAccess')
    expect(permissionModes('codex', modelCapabilities(policed, 'codex', 'gpt-6-sol'))).toEqual(['ask'])
    expect(permissionModes('codex', { auto: false, fullAccess: true })).toEqual(['ask', 'bypass'])
    // A Full access saved before runs Sandboxed, and the choice is kept for when the policy changes.
    expect(chatPermission(policed, 'codex', 'gpt-6-sol', 'bypass')).toEqual({ permissionMode: 'ask', chosenPermission: 'bypass' })
    // Another agent is not concerned.
    expect(chatPermission(policed, 'claude', 'claude-opus-5-5', 'bypass').permissionMode).toBe('bypass')
  })
  it('a chat keeps the choice its agent does not offer', () => {
    expect(chatPermission(TEST_CATALOGS, 'codex', 'gpt-6-sol', 'auto')).toEqual({ permissionMode: 'ask', chosenPermission: 'auto' })
    expect(chatPermission(TEST_CATALOGS, 'codex', 'gpt-6-sol', 'bypass')).toEqual({ permissionMode: 'bypass', chosenPermission: undefined })
  })
})

describe('droppedOptions', () => {
  const opus: ChosenOptions = { provider: 'claude', model: 'claude-opus-5-5', effort: 'xhigh', fast: true, permission: 'auto' }
  const pick = (before: Partial<ChosenOptions>, id: string, provider: ChosenOptions['provider'] = 'claude') =>
    droppedOptions(TEST_CATALOGS, { ...opus, ...before }, { provider, model: id })

  it('names efforts and Fast as the agent does', () => {
    const named = (m: CatalogModel) => ({ ...m, effortOptions: m.efforts.map((id) => ({ id, name: `Level ${id}` })), fastOption: { name: 'Priority' } })
    const catalogs: AgentCatalogs = { ...TEST_CATALOGS, claude: { ...TEST_CATALOGS.claude, models: TEST_CATALOGS.claude.models.map(named) } }
    const drop = (before: Partial<ChosenOptions>, id: string) => droppedOptions(catalogs, { ...opus, ...before }, { provider: 'claude', model: id })
    expect(drop({ fast: false }, 'claude-opus-4-6')).toBe('Effort is now Level high. Opus 4.6 has no Level xhigh.')
    expect(drop({}, 'claude-sonnet-5-5')).toBe('Priority is off. Sonnet 5.5 does not have it.')
  })
  it('says what a model does not have', () => {
    expect(pick({ fast: false }, 'claude-opus-4-6')).toBe('Effort is now High. Opus 4.6 has no Extra high.')
    expect(pick({}, 'claude-sonnet-5-5')).toBe('Fast is off. Sonnet 5.5 does not have it.')
    expect(pick({}, 'claude-haiku-4-5')).toBe('Haiku 4.5 has no effort levels, no Fast and no Auto.')
  })
  it('says nothing when every choice stays', () => {
    expect(pick({ fast: false }, 'claude-sonnet-5-5')).toBeUndefined()
    expect(pick({}, 'claude-opus-5-5')).toBeUndefined()
  })
  it('another agent: only the permission mode, when it is not the same', () => {
    expect(pick({ permission: 'ask' }, 'gpt-6-sol', 'codex')).toBe('Codex cannot ask first. It runs Sandboxed.')
    expect(pick({ permission: 'bypass' }, 'gpt-6-sol', 'codex')).toBeUndefined()
    // Back on an agent that offers what was chosen.
    expect(pick({ provider: 'codex', model: 'gpt-6-sol', permission: 'ask' }, 'claude-opus-5-5')).toBeUndefined()
  })
})
