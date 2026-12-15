import { describe, expect, it } from 'vitest'
import { shortDate } from '@/lib/time'
import type { PermissionMode } from '../../../shared/core/agents'
import { DEFAULT_AGENTS, DEFAULT_CONNECTIONS, FALLBACK_CATALOGS, PROVIDER_IDS, permissionModes, type AgentSettings } from '../shared'
import { PERMISSION_HINTS, defaultPermissionLine, listNote, newSlot, optionsLabel, permissionNote } from './pickers'

const settings: AgentSettings = { defaultProvider: 'claude', agents: structuredClone(DEFAULT_AGENTS), loadout: [], connections: structuredClone(DEFAULT_CONNECTIONS) }

describe('permissions', () => {
  it('says what each mode an agent offers means, and nothing about the others', () => {
    for (const id of PROVIDER_IDS) expect(Object.keys(PERMISSION_HINTS[id]).sort()).toEqual([...permissionModes(id, { auto: true })].sort())
  })

  const note = (provider: 'claude' | 'codex' | 'copilot', mode: PermissionMode, more: { model?: string; chosen?: PermissionMode; fixed?: boolean } = {}, connected = PROVIDER_IDS) =>
    permissionNote(FALLBACK_CATALOGS, { provider, model: 'gpt-6-sol', mode, ...more }, connected)

  it('says the model has no Auto', () => {
    expect(note('claude', 'acceptEdits', { model: 'claude-haiku-4-5', chosen: 'auto' })).toBe('Auto is not available with Haiku 4.5. It comes back with a model that has it.')
    // The user settled on another mode.
    expect(note('claude', 'acceptEdits', { model: 'claude-haiku-4-5' })).toBe('Auto is not available with Haiku 4.5.')
    expect(note('claude', 'auto', { model: 'claude-opus-5-5' })).toBeUndefined()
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
    const line = (mode: PermissionMode, s = settings) => defaultPermissionLine(FALLBACK_CATALOGS, s, mode, ['claude', 'codex', 'deepseek'])
    expect(line('auto')).toBe('Claude Code: Auto · Codex: Sandboxed · DeepSeek: Sandboxed')
    expect(line('bypass')).toBe('Claude Code: Full access · Codex: Full access · DeepSeek: Full access')
    const haiku = { ...settings, agents: { ...settings.agents, claude: { model: 'claude-haiku-4-5', effort: 'medium' } } }
    expect(line('auto', haiku)).toMatch(/^Claude Code: Auto-accept edits · /)
  })
})

describe('options', () => {
  it('names only those the model has', () => {
    const label = (model: string, effort: string) => optionsLabel(FALLBACK_CATALOGS, { provider: 'claude', model, effort, fast: true })
    expect(label('claude-opus-5-5', 'high')).toBe('High · Fast')
    expect(label('claude-opus-4-6', 'xhigh')).toBe('High')
    expect(label('claude-haiku-4-5', 'high')).toBe('')
  })

  it('adds a loadout slot fitted to its model, without Fast', () => {
    const own = { ...settings, agents: { ...settings.agents, claude: { model: 'claude-opus-5-5', effort: 'xhigh', fast: true } } }
    expect(newSlot(FALLBACK_CATALOGS, own, 'claude', 'claude-opus-4-6')).toEqual({ provider: 'claude', model: 'claude-opus-4-6', effort: 'high', fast: false })
  })
})

describe('listNote', () => {
  const now = new Date(2026, 11, 15, 14).getTime()
  it('says from when the list is', () => {
    const then = new Date(2026, 11, 12, 9).getTime()
    expect(listNote('claude', { readAt: then }, now)).toBe(`Claude Code did not answer. This is its list from ${shortDate(then)}.`)
    expect(listNote('codex', { readAt: now - 3600_000 }, now)).toBe('Codex did not answer. This is its list from earlier today.')
  })
  it('says it is the shipped one when the agent never answered', () =>
    expect(listNote('codex', {}, now)).toBe('Codex did not answer. This is the list that came with Renshi.'))
})
