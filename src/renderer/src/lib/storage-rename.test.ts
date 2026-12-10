import { describe, expect, it } from 'vitest'
import { LEGACY_NAMES } from '../../../shared/core/legacy-names'
import { renameLegacyStorageKeys } from './storage-rename'

const OLD = `${LEGACY_NAMES.slug}:`

/** localStorage's shape over a Map, in insertion order like Chromium's. */
function memoryStorage(entries: Record<string, string>) {
  const map = new Map(Object.entries(entries))
  return {
    map,
    get length() {
      return map.size
    },
    key: (i: number) => [...map.keys()][i] ?? null,
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => void map.set(key, value),
    removeItem: (key: string) => void map.delete(key)
  }
}

describe('renameLegacyStorageKeys', () => {
  it('copies every key of the old prefix under renshi: and removes the old one', () => {
    const storage = memoryStorage({
      [`${OLD}sidebar-open`]: 'false',
      [`${OLD}app:inst-1:filters`]: '{"q":"bug"}',
      'other-key': 'kept'
    })
    expect(renameLegacyStorageKeys(storage)).toBe(2)
    expect(Object.fromEntries(storage.map)).toEqual({
      'renshi:sidebar-open': 'false',
      'renshi:app:inst-1:filters': '{"q":"bug"}',
      'other-key': 'kept'
    })
  })

  it('never overwrites a value saved under the new name, and is a no-op once done', () => {
    const storage = memoryStorage({ [`${OLD}list-layout`]: 'strip', 'renshi:list-layout': 'tree' })
    expect(renameLegacyStorageKeys(storage)).toBe(0)
    expect(Object.fromEntries(storage.map)).toEqual({ 'renshi:list-layout': 'tree' })
    expect(renameLegacyStorageKeys(storage)).toBe(0)
  })

  it('leaves storage that throws as it is', () => {
    const storage = {
      ...memoryStorage({ [`${OLD}a`]: '1' }),
      setItem: () => {
        throw new Error('QuotaExceededError')
      }
    }
    expect(renameLegacyStorageKeys(storage)).toBe(0)
    expect(storage.getItem(`${OLD}a`)).toBe('1')
  })
})
