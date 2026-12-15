import { describe, expect, it } from 'vitest'
import { markDone, recordSent, shouldAsk, STAR_PROMPT_KEYS, THRESHOLD, type PromptStorage } from './star-prompt'

function memory(initial: Record<string, string> = {}): PromptStorage & { data: Record<string, string> } {
  const data = { ...initial }
  return { data, get: (key) => data[key] ?? null, set: (key, value) => void (data[key] = value) }
}

const send = (storage: PromptStorage, times: number) => {
  for (let i = 0; i < times; i++) recordSent(storage)
}

describe('star prompt', () => {
  it('asks once the threshold is reached, not before', () => {
    const storage = memory()
    send(storage, THRESHOLD - 1)
    expect(shouldAsk(storage)).toBe(false)
    send(storage, 1)
    expect(shouldAsk(storage)).toBe(true)
  })

  it('caps the count at the threshold', () => {
    const storage = memory()
    send(storage, THRESHOLD + 5)
    expect(storage.data[STAR_PROMPT_KEYS.sent]).toBe(String(THRESHOLD))
  })

  it('never asks again once done, and stops counting', () => {
    const storage = memory()
    send(storage, THRESHOLD)
    markDone(storage)
    expect(shouldAsk(storage)).toBe(false)
    storage.data[STAR_PROMPT_KEYS.sent] = '3'
    send(storage, THRESHOLD)
    expect(storage.data[STAR_PROMPT_KEYS.sent]).toBe('3')
    expect(shouldAsk(storage)).toBe(false)
  })

  it('reads a bad count as 0', () => {
    for (const bad of ['abc', '-4', '2.5', '']) {
      const storage = memory({ [STAR_PROMPT_KEYS.sent]: bad })
      expect(shouldAsk(storage)).toBe(false)
      recordSent(storage)
      expect(storage.data[STAR_PROMPT_KEYS.sent]).toBe('1')
    }
  })

  it('never asks when storage throws', () => {
    const broken: PromptStorage = {
      get: () => {
        throw new Error('denied')
      },
      set: () => {
        throw new Error('denied')
      }
    }
    expect(() => recordSent(broken)).not.toThrow()
    expect(() => markDone(broken)).not.toThrow()
    expect(shouldAsk(broken)).toBe(false)
  })

  it('never asks when storage can be read but not written', () => {
    const data: Record<string, string> = { [STAR_PROMPT_KEYS.sent]: String(THRESHOLD) }
    const readOnly: PromptStorage = {
      get: (key) => data[key] ?? null,
      set: () => {
        throw new Error('quota')
      }
    }
    expect(shouldAsk(readOnly)).toBe(false)
    expect(() => markDone(readOnly)).not.toThrow()
  })
})
