import type { SessionConfigOption } from '@agentclientprotocol/sdk'
import { describe, expect, it } from 'vitest'
import { DEEPSEEK } from '../deepseek'
import type { AcpContext } from '../acp-agents'
import { acpModels, claudeModels, codexModels, copilotModels } from './lists'

const FULL = ['low', 'medium', 'high', 'xhigh', 'max']

/** A row as Claude Code 2.1.346 lists it (an ability it lacks is absent). */
const row = (value: string, resolvedModel: string, displayName: string, has: object = {}) => ({
  value,
  resolvedModel,
  displayName,
  description: `${displayName}, described`,
  supportsEffort: true,
  supportedEffortLevels: FULL,
  supportsAdaptiveThinking: true,
  supportsAutoMode: true,
  ...has
})
const FAST = { supportsFastMode: true }
const PLAIN = { supportsEffort: undefined, supportedEffortLevels: undefined, supportsAutoMode: undefined }

const SUBSCRIPTION = {
  account: { subscriptionType: 'Claude Max', apiProvider: 'firstParty' },
  models: [
    row('default', 'claude-opus-5-5', 'Default (recommended)', FAST),
    row('opus', 'claude-opus-5-5', 'Opus 5.5', FAST),
    row('fable', 'claude-fable-5-2', 'Fable 5.2', FAST),
    row('sonnet', 'claude-sonnet-5-5', 'Sonnet 5.5'),
    row('claude-haiku-4-5-20251001', 'claude-haiku-4-5-20251001', 'Haiku 4.5', PLAIN),
    row('claude-opus-4-8', 'claude-opus-4-8', 'Opus 4.8', FAST),
    row('claude-opus-4-6', 'claude-opus-4-6', 'Opus 4.6', { supportedEffortLevels: ['low', 'medium', 'high', 'max'] })
  ]
}

const API_KEY = {
  account: { tokenSource: 'none', apiKeySource: 'ANTHROPIC_API_KEY', apiProvider: 'firstParty' },
  models: [
    row('default', 'claude-opus-5-5', 'Default (recommended)', FAST),
    row('opus', 'claude-opus-5-5', 'Opus', FAST),
    row('haiku', 'claude-haiku-5-5', 'Haiku'),
    row('claude-opus-4-6[1m]', 'claude-opus-4-6[1m]', 'Opus 4.6 (1M context)')
  ]
}

const BEDROCK = {
  account: { apiProvider: 'bedrock' },
  models: [
    row('default', 'us.anthropic.claude-opus-5-5', 'Default'),
    row('us.anthropic.claude-sonnet-5-5', 'us.anthropic.claude-sonnet-5-5', 'Sonnet'),
    row('us.anthropic.claude-sonnet-4-6', 'us.anthropic.claude-sonnet-4-6', 'Sonnet 4.6'),
    row('us.anthropic.claude-sonnet-4-6[1m]', 'us.anthropic.claude-sonnet-4-6[1m]', 'Sonnet 4.6 (1M context)'),
    row('us.anthropic.claude-opus-5-5', 'us.anthropic.claude-opus-5-5', 'Opus'),
    row('us.anthropic.claude-haiku-5-5', 'us.anthropic.claude-haiku-5-5', 'Haiku 5.5'),
    row('haiku', 'us.anthropic.claude-haiku-4-5-20251001-v1:0', 'Haiku', PLAIN)
  ]
}

const ids = (list: { models: Array<{ id: string }> } | undefined) => list?.models.map((m) => m.id)

describe('claudeModels', () => {
  it('keys a subscription’s list by model, its other names as aliases, in Claude Code’s words', () => {
    const list = claudeModels(SUBSCRIPTION)
    expect(list?.complete).toBe(true)
    expect(list?.defaultModel).toBe('claude-opus-5-5')
    expect(ids(list)).toEqual(['claude-opus-5-5', 'claude-fable-5-2', 'claude-sonnet-5-5', 'claude-haiku-4-5-20251001', 'claude-opus-4-8', 'claude-opus-4-6'])
    expect(list?.models[0]).toEqual({ id: 'claude-opus-5-5', label: 'Opus 5.5', description: 'Opus 5.5, described', aliases: ['default', 'opus'], efforts: FULL, fast: true, auto: true })
    expect(list?.models[3]).toEqual({ id: 'claude-haiku-4-5-20251001', label: 'Haiku 4.5', description: 'Haiku 4.5, described', aliases: ['claude-haiku-4-5'], efforts: [], fast: false, auto: false })
  })

  it('turns off the Fast it wrongly gives Opus 4.8', () => {
    expect(claudeModels(SUBSCRIPTION)?.models.find((m) => m.id === 'claude-opus-4-8')?.fast).toBe(false)
  })

  it('gives an API key’s list as Claude Code answers it, not complete', () => {
    const list = claudeModels(API_KEY)
    expect(list?.complete).toBe(false)
    expect(ids(list)).toEqual(['claude-opus-5-5', 'claude-haiku-5-5', 'claude-opus-4-6'])
    expect(list?.models.map((m) => m.label)).toEqual(['Opus', 'Haiku', 'Opus 4.6 (1M context)'])
  })

  it('makes a larger context the same model', () => {
    const both = [row('claude-opus-4-6[1m]', 'claude-opus-4-6[1m]', 'Opus 4.6 (1M context)', PLAIN), row('claude-opus-4-6', 'claude-opus-4-6', 'Opus 4.6')]
    const list = claudeModels({ ...SUBSCRIPTION, models: both })
    expect(list?.models).toEqual([{ id: 'claude-opus-4-6', label: 'Opus 4.6', description: 'Opus 4.6, described', aliases: ['claude-opus-4-6[1m]'], efforts: FULL, fast: false, auto: true }])
  })

  it('offers a cloud’s aliases first, with what the model behind each can do', () => {
    const list = claudeModels(BEDROCK)
    expect(list?.complete).toBe(false)
    expect(ids(list)).toEqual(['fable', 'opus', 'sonnet', 'haiku', 'us.anthropic.claude-sonnet-4-6', 'us.anthropic.claude-haiku-5-5'])
    expect(list?.models[1]).toMatchObject({ label: 'Opus', efforts: FULL, aliases: ['us.anthropic.claude-opus-5-5', 'default', 'claude-opus-5-5'] })
    expect(list?.defaultModel).toBe('opus')
    // Haiku 4.5 there.
    expect(list?.models[3]).toMatchObject({ label: 'Haiku', efforts: [], auto: false })
    expect(list?.models[4]).toMatchObject({ label: 'Sonnet 4.6', aliases: ['us.anthropic.claude-sonnet-4-6[1m]', 'claude-sonnet-4-6'] })
  })

  it('keeps an alias pinned to an id that says nothing', () => {
    const arn = 'arn:aws:bedrock:eu-west-1:1:application-inference-profile/abc'
    const list = claudeModels({ ...BEDROCK, models: [row('default', arn, 'Default', PLAIN), row('opus', arn, arn, PLAIN)] })
    expect(list?.models.find((m) => m.id === 'opus')).toMatchObject({ label: 'Opus', aliases: [arn, 'default'] })
    expect(ids(list)).toEqual(['fable', 'opus', 'sonnet', 'haiku'])
  })

  it('names a model as Claude Code does, else by its id', () => {
    const label = (id: string, displayName: string) => claudeModels({ ...SUBSCRIPTION, models: [row(id, id, displayName)] })?.models[0].label
    expect(label('claude-opus-6-1', 'Claude Opus 6.1 (recommended)')).toBe('Claude Opus 6.1 (recommended)')
    expect(label('my-proxy-model', 'Our model')).toBe('Our model')
    expect(label('claude-opus-6', 'claude-opus-6')).toBe('claude-opus-6')
    // The "default" row is no name, nor a description.
    const alone = claudeModels({ ...SUBSCRIPTION, models: [row('default', 'claude-opus-6', 'Default (recommended)')] })?.models[0]
    expect(alone?.label).toBe('claude-opus-6')
    expect(alone?.description).toBeUndefined()
  })

  it('never throws on an answer of another shape', () => {
    for (const answer of [undefined, null, 'x', [], {}, { models: null }, { models: {} }, { models: [null, 3, {}, { value: 4 }, { value: 'default' }] }]) expect(claudeModels(answer)).toBeUndefined()
    const odd = claudeModels({ account: null, models: [{ value: 'claude-x', supportedEffortLevels: 'high', supportsFastMode: 'yes' }] })
    expect(odd?.models[0]).toEqual({ id: 'claude-x', label: 'claude-x', efforts: [], fast: false, auto: false })
    expect(odd?.complete).toBe(false)
  })
})

describe('codexModels', () => {
  const levels = (...efforts: string[]) => efforts.map((effort) => ({ effort, description: `${effort}…` }))
  const options = (...efforts: string[]) => efforts.map((id) => ({ id, description: `${id}…` }))
  const FAST_TIER = { fast: true, fastOption: { name: 'Fast', description: '2x speed, increased usage' } }
  const PRIORITY = [{ id: 'priority', name: 'Fast', description: '2x speed, increased usage' }]
  // From Codex 0.175.0.
  const PRINTED = [
    { slug: 'gpt-6-luna', display_name: 'GPT-6-Luna', description: 'Small and quick.', visibility: 'list', priority: 9, supported_reasoning_levels: levels(...FULL), default_reasoning_level: 'medium', service_tiers: PRIORITY },
    { slug: 'gpt-6.2-sol', display_name: 'GPT-6.2-Sol', visibility: 'list', priority: 2, supported_reasoning_levels: levels(...FULL, 'ultra'), default_reasoning_level: 'low', service_tiers: PRIORITY },
    { slug: 'gpt-reserve', display_name: 'GPT-Reserve', visibility: 'hide', priority: 4, supported_reasoning_levels: levels(...FULL), default_reasoning_level: 'medium', service_tiers: PRIORITY }
  ]

  it('lists the offered models in Codex’s order and words, ultra included', () => {
    expect(codexModels(PRINTED, true)).toEqual({
      complete: true,
      hidden: ['gpt-reserve'],
      defaultModel: 'gpt-6.2-sol',
      models: [
        { id: 'gpt-6.2-sol', label: 'GPT-6.2-Sol', efforts: [...FULL, 'ultra'], effortOptions: options(...FULL, 'ultra'), defaultEffort: 'low', ...FAST_TIER, auto: false },
        { id: 'gpt-6-luna', label: 'GPT-6-Luna', description: 'Small and quick.', efforts: FULL, effortOptions: options(...FULL), defaultEffort: 'medium', ...FAST_TIER, auto: false }
      ]
    })
  })

  it('reads what it can of an unexpected shape', () => {
    expect(codexModels([{ slug: 'gpt-7' }, { slug: 'gpt-7' }, { slug: 5 }, null], true)?.models).toEqual([{ id: 'gpt-7', label: 'gpt-7', efforts: [], fast: false, auto: false }])
    // A default that is not one of its levels is none.
    expect(codexModels([{ slug: 'gpt-7', supported_reasoning_levels: [{ effort: 'low' }], default_reasoning_level: 'max', service_tiers: {} }], true)?.models[0]).toEqual({ id: 'gpt-7', label: 'gpt-7', efforts: ['low'], fast: false, auto: false })
    for (const printed of [undefined, null, {}, [], [{ slug: 'x', visibility: 'hide' }]]) expect(codexModels(printed, true)).toBeUndefined()
  })
})

describe('copilotModels', () => {
  // The SDK's `Model` type: no signed-in Copilot to read it from.
  const model = (id: string, has: object = {}) => ({ id, name: `The ${id}`, capabilities: { supports: { reasoningEffort: true } }, supportedReasoningEfforts: ['low', 'high'], defaultReasoningEffort: 'high', ...has })

  it('leaves out auto and what a policy turns off', () => {
    const list = copilotModels([model('auto'), model('gpt-7'), model('gpt-8', { policy: { state: 'disabled' } }), model('gpt-9', { policy: { state: 'unconfigured' } })])
    expect(list).toEqual({
      complete: true,
      defaultModel: 'gpt-7',
      models: ['gpt-7', 'gpt-9'].map((id) => ({ id, label: `The ${id}`, efforts: ['low', 'high'], defaultEffort: 'high', fast: false, auto: false }))
    })
  })

  it('gives no levels to a model without reasoning, nor to one that does not say which', () => {
    const plain = model('a', { capabilities: { supports: { reasoningEffort: false } }, supportedReasoningEfforts: undefined, defaultReasoningEffort: undefined })
    const unsaid = model('b', { supportedReasoningEfforts: undefined, defaultReasoningEffort: undefined })
    expect(copilotModels([plain, unsaid, { id: 'c' }])?.models.map((m) => m.efforts)).toEqual([[], [], []])
    for (const answer of [undefined, {}, [], [{ name: 'x' }]]) expect(copilotModels(answer)).toBeUndefined()
  })
})

describe('acpModels', () => {
  const value = (model: string, route = 'deepseek-official') => JSON.stringify([route, model])
  const modelId = (v: string) => DEEPSEEK.modelId!(v, { route: 'deepseek-official' } as AcpContext)
  const options = (current: string, models: Array<[string, string]>, efforts = ['off', 'low', 'high', 'max']): SessionConfigOption[] => [
    { id: 'model', name: 'Model', category: 'model', type: 'select', currentValue: value(current), options: [{ group: 'g', name: 'DeepSeek', options: [...models.map(([id, name]) => ({ value: value(id), name, description: `${name}, described` })), { value: value(current, 'deepseek-account'), name: 'Other route' }] }] },
    { id: 'reasoning_effort', name: 'Effort', category: 'thought_level', type: 'select', currentValue: 'high', options: efforts.map((e) => ({ value: e, name: e === 'max' ? 'Maximum' : e, description: `Thinks ${e}` })) }
  ]

  it('takes the efforts of the selected model, and keeps what is known of the others', () => {
    const first = acpModels(options('deepseek-v5', [['deepseek-flash', 'DeepSeek-V4.1-Flash'], ['deepseek-v5', 'DeepSeek-V5']], ['low', 'max']), modelId)
    const named = [{ id: 'low', description: 'Thinks low' }, { id: 'max', name: 'Maximum', description: 'Thinks max' }]
    expect(first).toEqual({
      complete: true,
      defaultModel: 'deepseek-v5',
      models: [
        { id: 'deepseek-flash', label: 'DeepSeek-V4.1-Flash', description: 'DeepSeek-V4.1-Flash, described', efforts: ['low', 'max'], effortOptions: named, fast: false, auto: false },
        { id: 'deepseek-v5', label: 'DeepSeek-V5', description: 'DeepSeek-V5, described', efforts: ['low', 'max'], effortOptions: named, fast: false, auto: false }
      ]
    })
    const next = acpModels(options('deepseek-flash', [['deepseek-flash', 'DeepSeek-V4.1-Flash'], ['deepseek-v5', 'DeepSeek-V5']], ['off', 'high']), modelId, first?.models)
    expect(next?.models.map((m) => m.efforts)).toEqual([['off', 'high'], ['low', 'max']])
  })

  it('does not take the current model alone, or echoed back, for a list', () => {
    expect(acpModels(options('old', [['old', 'old'], ['deepseek-flash', 'Flash']]), modelId)?.models.map((m) => m.id)).toEqual(['deepseek-flash'])
    const alone: SessionConfigOption = { id: 'model', name: 'Model', category: 'model', type: 'select', currentValue: value('a'), options: [{ value: value('a'), name: 'A' }] }
    expect(acpModels([alone], modelId)).toBeUndefined()
    expect(acpModels([], modelId)).toBeUndefined()
  })
})
