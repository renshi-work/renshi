import { beforeEach, describe, expect, it, vi } from 'vitest'
import { RENSHI_TOASTER } from '@/lib/toasts'
import { DEFAULT_AGENTS, DEFAULT_CONNECTIONS, type ModelValue } from '../shared'
import { TEST_CATALOGS } from '../shared/testing/catalogs'

const toast = Object.assign(vi.fn(), { dismiss: vi.fn() })
vi.mock('sonner', () => ({ toast }))

const { pickAgent, pickModel, tellDropped } = await import('./pick-options')

const opus: ModelValue = { provider: 'claude', model: 'claude-opus-5-5', effort: 'xhigh', fast: true }
const pick = (model: string, slot?: { effort: string; fast: boolean }, value = opus) => pickModel(TEST_CATALOGS, value, 'auto', model, slot)

describe('pickModel', () => {
  it('sends options the model has, and says which it lost', () => {
    expect(pick('claude-opus-4-6')).toEqual({
      patch: { model: 'claude-opus-4-6', effort: 'high', fast: false },
      dropped: 'Effort is now High. Opus 4.6 has no Extra high and no Fast.'
    })
    expect(pick('claude-opus-5')).toEqual({ patch: { model: 'claude-opus-5', effort: 'xhigh', fast: true }, dropped: undefined })
  })

  it('keeps the effort through a model without levels', () => {
    const haiku = pick('claude-haiku-4-5')
    expect(haiku).toEqual({ patch: { model: 'claude-haiku-4-5', effort: 'xhigh', fast: false }, dropped: 'Haiku 4.5 has no effort levels, no Fast and no Auto.' })
    expect(pick('claude-opus-5-5', undefined, { ...opus, ...haiku.patch }).patch.effort).toBe('xhigh')
  })

  it('a loadout slot brings its own effort and Fast: changing to them is no loss', () => {
    expect(pick('claude-opus-5', { effort: 'low', fast: false })).toEqual({ patch: { model: 'claude-opus-5', effort: 'low', fast: false }, dropped: undefined })
    // Saved before the model lost a level: fitted.
    expect(pick('claude-opus-4-6', { effort: 'xhigh', fast: true })).toEqual({
      patch: { model: 'claude-opus-4-6', effort: 'high', fast: false },
      dropped: 'Fast is off. Opus 4.6 does not have it.'
    })
    expect(pick('claude-haiku-4-5', { effort: 'low', fast: false }).dropped).toBe('Haiku 4.5 has no effort levels, no Fast and no Auto.')
  })

  it('an option the model in use never had is not lost', () => {
    expect(pick('claude-opus-4-6', undefined, { ...opus, model: 'claude-sonnet-4-6', fast: true }).dropped).toBeUndefined()
  })
})

describe('pickAgent', () => {
  const settings = { agents: DEFAULT_AGENTS, connections: DEFAULT_CONNECTIONS }
  it('starts on the agent’s defaults and says what its permissions become', () => {
    expect(pickAgent(TEST_CATALOGS, settings, opus, 'ask', 'codex')).toEqual({
      value: { provider: 'codex', model: 'gpt-6.3-astra', effort: 'medium', fast: false },
      dropped: 'Codex cannot ask first. It runs Sandboxed.'
    })
    expect(pickAgent(TEST_CATALOGS, settings, opus, 'bypass', 'codex').dropped).toBeUndefined()
  })
})

describe('tellDropped', () => {
  beforeEach(() => void toast.mockReset().mockReturnValueOnce('first').mockReturnValueOnce('second'))
  it('shows one toast a pick, in place of the last one', () => {
    tellDropped(undefined)
    expect(toast).not.toHaveBeenCalled()
    tellDropped('One')
    expect(toast).toHaveBeenCalledExactlyOnceWith('One', expect.objectContaining({ toasterId: RENSHI_TOASTER }))
    tellDropped('Two')
    expect(toast.dismiss).toHaveBeenLastCalledWith('first')
    tellDropped(undefined)
    expect(toast.dismiss).toHaveBeenLastCalledWith('second')
    expect(toast).toHaveBeenCalledTimes(2)
  })
})
