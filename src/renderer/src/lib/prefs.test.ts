import { afterEach, describe, expect, it, vi } from 'vitest'
import { PREFS, readPref, writePref } from './prefs'

function stubStorage(items: Record<string, string> = {}) {
  const storage = {
    getItem: vi.fn((key: string) => (key in items ? items[key] : null)),
    setItem: vi.fn((key: string, value: string) => void (items[key] = value)),
    removeItem: vi.fn((key: string) => void delete items[key])
  }
  vi.stubGlobal('localStorage', storage)
  return { storage, items }
}

const json = (raw: string | null): string[] | undefined => {
  const value: unknown = JSON.parse(raw ?? 'null')
  return Array.isArray(value) ? (value as string[]) : undefined
}

afterEach(() => vi.unstubAllGlobals())

describe('readPref', () => {
  it('parses the saved value', () => {
    stubStorage({ [PREFS.sessionSplit]: '["/a"]' })
    expect(readPref(PREFS.sessionSplit, json, [])).toEqual(['/a'])
  })

  it('a missing key gives the fallback', () => {
    stubStorage()
    expect(readPref(PREFS.sessionSplit, json, ['fallback'])).toEqual(['fallback'])
  })

  it('invalid JSON gives the fallback', () => {
    stubStorage({ [PREFS.sessionSplit]: '{not json' })
    expect(readPref(PREFS.sessionSplit, json, [])).toEqual([])
  })

  it('storage that throws gives the fallback', () => {
    const { storage } = stubStorage()
    storage.getItem.mockImplementation(() => {
      throw new Error('SecurityError')
    })
    expect(readPref(PREFS.sidebarOpen, (raw) => raw !== 'false', true)).toBe(true)
  })

  it('no storage at all (Node) gives the fallback', () => {
    expect(readPref(PREFS.listLayout, (raw) => raw ?? undefined, 'tree')).toBe('tree')
  })
})

describe('writePref', () => {
  it('saves a value, and null removes it', () => {
    const { items } = stubStorage()
    writePref(PREFS.listRail, '240')
    expect(items[PREFS.listRail]).toBe('240')
    writePref(PREFS.listRail, null)
    expect(PREFS.listRail in items).toBe(false)
  })

  it('storage that throws is ignored', () => {
    const { storage } = stubStorage()
    storage.setItem.mockImplementation(() => {
      throw new Error('QuotaExceededError')
    })
    expect(() => writePref(PREFS.listLayout, 'tree')).not.toThrow()
  })
})
