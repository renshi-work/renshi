import { existsSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { afterAll, describe, expect, it, vi } from 'vitest'
import { createRequire } from 'node:module'
import { FAKE_VAULT, harness, testRoot, vault, type Harness } from './test-installer'
import { compareVersions, findUpdates, storeOverride, UpdateSchedule } from './updates'

interface FakeStore {
  origin: string
  publish(folder: string, patch?: Record<string, unknown>): string
  close(): Promise<void>
}
const { startFakeStore } = createRequire(import.meta.url)('../../../../../scripts/fixtures/browser-extensions/fake-store.cjs') as {
  startFakeStore(): Promise<FakeStore>
}

afterAll(() => rmSync(testRoot, { recursive: true, force: true }))

async function added(h: Harness, version = '1.0.0', more: Record<string, unknown> = {}) {
  h.store.publish(vault, version, more)
  await h.installer.install((await h.installer.prepare('work', { kind: 'store', link: vault.id }))!.token)
}

describe('versions and the update service', () => {
  it('compares Chrome versions', () => {
    expect(compareVersions('4.9.110', '4.9.112')).toBe(-1)
    expect(compareVersions('8.12.50.20', '8.12.50.3')).toBe(1)
    expect(compareVersions('1.0', '1.0.0.0')).toBe(0)
  })

  it('reads which have a newer version, and says when the store does not answer', async () => {
    const h = harness()
    h.store.publish(vault, '2.0.0')
    const options = { fetch: h.store.fetch, chromeVersion: '156.0.0.0', platform: 'mac', arch: 'arm64' }
    expect(await findUpdates([{ id: vault.id, version: '1.0.0' }], options)).toEqual(new Map([[vault.id, '2.0.0']]))
    expect(await findUpdates([{ id: vault.id, version: '2.0.0' }], options)).toEqual(new Map())
    expect(await findUpdates([], options)).toEqual(new Map())
    h.store.down = true
    await expect(findUpdates([{ id: vault.id, version: '1.0.0' }], options)).rejects.toThrow('did not answer')
  })
})

describe('an update', () => {
  it('that asks for nothing new is taken silently: unloaded, swapped, loaded, the old files gone', async () => {
    const h = harness()
    await added(h)
    h.store.publish(vault, '1.1.0', { permissions: ['storage', 'alarms'] })
    h.runtime.load.mockClear()
    expect(await h.installer.checkUpdate('work', vault.id)).toBe('Vault was updated to 1.1.0.')
    expect(h.record(vault.id)).toMatchObject({ version: '1.1.0', granted: ['<all_urls>', 'alarms', 'storage'] })
    expect(h.record(vault.id)).not.toHaveProperty('pendingUpdate')
    expect(h.runtime.unload).toHaveBeenCalledWith('work', vault.id)
    expect(h.runtime.load).toHaveBeenCalledWith('work', vault.id, {})
    expect(existsSync(join(h.folder, 'work', vault.id, '1.0.0'))).toBe(false)
    expect(existsSync(join(h.folder, 'work', vault.id, '1.1.0', 'manifest.json'))).toBe(true)
    expect(await h.installer.checkUpdate('work', vault.id)).toBe('Vault is up to date (1.1.0).')
  })

  it('that asks for more waits, off, until reviewed; the review lists only what is new', async () => {
    const h = harness()
    await added(h)
    h.store.publish(vault, '1.1.0', { permissions: ['storage', 'bookmarks'] })
    h.runtime.load.mockClear()
    expect(await h.installer.checkUpdate('work', vault.id)).toBe('Vault 1.1.0 is ready and asks for more: review it in its row.')
    expect(h.record(vault.id)).toMatchObject({ version: '1.0.0', off: true, pendingUpdate: { version: '1.1.0', asks: ['reading and changing your bookmarks'] } })
    expect(h.runtime.load).not.toHaveBeenCalled()
    expect(h.tracked).toContainEqual(['extension_update', { step: 'waits' }])
    expect(h.installer.loadable('work')).toEqual([])
    expect((await h.installer.list('work'))[0].status).toBe('update-waits')

    const review = await h.installer.review('work', vault.id)
    expect(review.consent).toMatchObject({ update: true, can: ['Read and change your bookmarks'], extension: { version: '1.1.0' } })
    await h.installer.install(review.token)
    const record = h.record(vault.id)!
    expect(record).toMatchObject({ version: '1.1.0', granted: ['<all_urls>', 'bookmarks', 'storage'] })
    expect(record).not.toHaveProperty('off')
    expect(record).not.toHaveProperty('pendingUpdate')
    expect(h.runtime.load).toHaveBeenCalledWith('work', vault.id, {})
    expect(existsSync(join(h.folder, 'work', vault.id, '1.0.0'))).toBe(false)
    expect(h.tracked).toContainEqual(['extension_update', { step: 'accepted' }])
  })

  it('of one agents can use: the review says so, and taking it keeps it so', async () => {
    const h = harness()
    await added(h)
    h.host.apply({ type: 'extension.set', identity: 'work', id: vault.id, change: { agents: true } })
    h.store.publish(vault, '1.1.0', { permissions: ['storage', 'bookmarks'] })
    await h.installer.checkUpdates('work')
    const review = await h.installer.review('work', vault.id)
    expect(review.consent.agents).toBe(true)
    await h.installer.install(review.token)
    expect(h.record(vault.id)).toMatchObject({ version: '1.1.0', agents: true })
  })

  it('of an extension turned off keeps it off', async () => {
    const h = harness()
    await added(h)
    h.host.apply({ type: 'extension.set', identity: 'work', id: vault.id, change: { off: true } })
    h.store.publish(vault, '1.1.0')
    h.runtime.load.mockClear()
    await h.installer.checkUpdates('work')
    expect(h.record(vault.id)).toMatchObject({ version: '1.1.0', off: true })
    expect(h.runtime.load).not.toHaveBeenCalled()
  })

  it('that does not check leaves the extension as it was', async () => {
    const h = harness()
    await added(h)
    const other = (await import('./test-crx')).testKey()
    h.store.publish(vault, '1.1.0', {}, other)
    const results = await h.installer.checkUpdates('work')
    expect(results.get(vault.id)).toBeInstanceOf(Error)
    expect(h.record(vault.id)?.version).toBe('1.0.0')
    expect(existsSync(join(h.folder, 'work', vault.id, '1.0.0'))).toBe(true)
  })

  it('is never looked for on an unpacked one', async () => {
    const h = harness()
    await h.installer.install((await h.installer.prepare('work', { kind: 'unpacked' }))!.token)
    const [unpacked] = h.settings().browserIdentities[0].extensions!
    expect(await h.installer.checkUpdate('work', unpacked.id)).toBe('Fake Vault is unpacked: Reload reads its folder again.')
  })
})

describe('UpdateSchedule', () => {
  it('checks an identity when it starts, then all of them every 5 hours', () => {
    vi.useFakeTimers()
    try {
      const check = vi.fn(async () => {})
      const schedule = new UpdateSchedule(check)
      schedule.start('work')
      schedule.start('work')
      schedule.start('home')
      expect(check.mock.calls).toEqual([['work'], ['home']])
      vi.advanceTimersByTime(5 * 60 * 60 * 1000)
      expect(check).toHaveBeenCalledTimes(4)
      schedule.stop('work')
      schedule.stop('home')
      vi.advanceTimersByTime(5 * 60 * 60 * 1000)
      expect(check).toHaveBeenCalledTimes(4)
    } finally {
      vi.useRealTimers()
    }
  })

  it('starts with the identity’s store set up', async () => {
    const h = harness()
    await added(h)
    h.store.calls.mockClear()
    await h.installer.setUpStore('work', 'persist:renshi-identity-work')
    await vi.waitFor(() => expect(h.store.calls.mock.calls.some(([url]) => String(url).includes('update2/json'))).toBe(true))
  })
})

describe('the loopback store of the try checks (fake-store.cjs)', () => {
  it('is taken only on 127.0.0.1, and never in a packaged build', () => {
    expect(storeOverride('http://127.0.0.1:4100', false)).toBe('http://127.0.0.1:4100')
    expect(storeOverride('https://evil.example', false)).toBeUndefined()
    expect(storeOverride('http://127.0.0.1:4100/x', false)).toBeUndefined()
    expect(storeOverride(undefined, false)).toBeUndefined()
    // Never in a packaged build.
    expect(storeOverride('http://127.0.0.1:4100', true)).toBeUndefined()
  })

  it('serves Fake Vault as the store would: added, then an update asking for more waits', async () => {
    const store = await startFakeStore()
    try {
      const h = harness({ storeOrigin: store.origin })
      const id = store.publish(FAKE_VAULT)
      await h.installer.install((await h.installer.prepare('work', { kind: 'store', link: id }))!.token)
      expect(h.record(id)).toMatchObject({ name: 'Fake Vault', version: '1.0.0', pinned: true })
      store.publish(FAKE_VAULT, { version: '1.1.0', permissions: ['storage', 'tabs', 'webRequest', 'scripting', 'bookmarks'] })
      await h.installer.checkUpdates('work')
      expect(h.record(id)).toMatchObject({ off: true, pendingUpdate: { version: '1.1.0', asks: ['reading and changing your bookmarks'] } })
    } finally {
      await store.close()
    }
  })
})
