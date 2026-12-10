import { describe, expect, it, vi } from 'vitest'
import { LEGACY_API_NAMES, legacyApi, type LegacyApiEvent, type LegacyApiHost } from './legacy-api'

const settings = {
  env: [{ key: 'TOKEN', value: 'secret' }],
  projects: { '/work/shop': { env: [{ key: 'SITE', value: 'https://shop.test', secret: false }] } }
}

function fakeHost() {
  let emit: (e: LegacyApiEvent) => void = () => {}
  const host = {
    homeDir: '/Users/me',
    listProjects: vi.fn(async () => [{ path: '/work/shop', name: 'shop', addedAt: 1, git: true }]),
    listSessions: vi.fn(async () => [{ id: 's1' }]),
    getSettings: vi.fn(async () => settings),
    gitStatus: vi.fn(async () => null),
    defaultBase: vi.fn(async () => 'origin/main'),
    checkedOut: vi.fn(async () => 'main'),
    hasCommits: vi.fn(async () => true),
    branches: vi.fn(async () => ['main']),
    on: vi.fn((cb: (e: LegacyApiEvent) => void) => {
      emit = cb
      return () => {}
    }),
    refused: vi.fn()
  } satisfies LegacyApiHost
  return { host, emit: (e: LegacyApiEvent) => emit(e) }
}

describe('legacyApi', () => {
  it('has every name api had in SDK 1, and only those', () => {
    const api = legacyApi(fakeHost().host)
    expect(Object.keys(api).sort()).toEqual([...LEGACY_API_NAMES, 'downloads'].sort())
    expect(Object.keys(api.downloads as object).sort()).toEqual(['cancel', 'open', 'text'])
    expect(Object.isFrozen(api)).toBe(true)
  })

  it('calls through for the reads it keeps', async () => {
    const { host } = fakeHost()
    const api = legacyApi(host) as Record<string, (...args: unknown[]) => Promise<unknown>> & { homeDir: string }
    expect(api.homeDir).toBe('/Users/me')
    expect(await api.listProjects()).toHaveLength(1)
    expect(await api.listSessions()).toEqual([{ id: 's1' }])
    expect(await api.gitStatus('s1')).toBeNull()
    expect(host.gitStatus).toHaveBeenCalledWith('s1')
    expect(await api.defaultBase('/work/shop', 'dev')).toBe('origin/main')
    expect(host.defaultBase).toHaveBeenCalledWith('/work/shop', 'dev')
    expect(await api.checkedOutBranch('/work/shop')).toBe('main')
    expect(await api.projectHasCommits('/work/shop')).toBe(true)
    expect(await api.branches('/work/shop')).toEqual(['main'])
  })

  it('gives the settings without their secret values', async () => {
    const api = legacyApi(fakeHost().host) as { getSettings(): Promise<typeof settings> }
    const read = await api.getSettings()
    expect(read.env[0].value).toBe('')
    expect(read.projects['/work/shop'].env[0].value).toBe('https://shop.test')
  })

  it('refuses every other member, into the page report', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const { host } = fakeHost()
    const api = legacyApi(host) as Record<string, (...args: unknown[]) => Promise<unknown>> & {
      downloads: Record<string, () => Promise<unknown>>
    }
    await expect(api.applySettings({ type: 'preference', key: 'executables', value: {} })).rejects.toThrow(
      'api.applySettings is not available to apps. Use @renshi/app.'
    )
    await expect(api.respondPermission('s', 'c', 'r', 'allow')).rejects.toThrow(/not available to apps/)
    await expect(api.readFile('s', '.env')).rejects.toThrow(/api\.readFile is not available/)
    await expect(api.appFetch({ kind: 'installation', installationId: 'other' }, { url: 'https://x' })).rejects.toThrow(/not available/)
    await expect(api.downloads.open()).rejects.toThrow(/api\.downloads\.open is not available/)
    expect(host.refused).toHaveBeenCalledWith('api.applySettings is not available to apps. Use @renshi/app.')
    expect(host.refused).toHaveBeenCalledTimes(5)
    warn.mockRestore()
  })

  it('reads git only in the user’s projects', async () => {
    const { host } = fakeHost()
    const api = legacyApi(host) as Record<string, (...args: unknown[]) => Promise<unknown>>
    for (const name of ['defaultBase', 'checkedOutBranch', 'projectHasCommits', 'branches']) {
      await expect(api[name]('/tmp/evil')).rejects.toThrow(`api.${name}: /tmp/evil is not one of the user's projects.`)
    }
    expect(host.defaultBase).not.toHaveBeenCalled()
    expect(host.checkedOut).not.toHaveBeenCalled()
    expect(host.hasCommits).not.toHaveBeenCalled()
    expect(host.branches).not.toHaveBeenCalled()
  })

  it('hears only its events, the settings without secrets', () => {
    const { host, emit } = fakeHost()
    const api = legacyApi(host) as { onEvent(cb: (e: unknown) => void): () => void }
    const heard = vi.fn()
    api.onEvent(heard)
    emit({ type: 'settings', settings })
    emit({ type: 'deleted', sessionId: 's1' })
    expect(heard).toHaveBeenNthCalledWith(1, { type: 'settings', settings: expect.objectContaining({ env: [{ key: 'TOKEN', value: '' }] }) })
    expect(heard).toHaveBeenNthCalledWith(2, { type: 'deleted', sessionId: 's1' })
  })
})
