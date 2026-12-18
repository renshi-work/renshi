import { existsSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { afterAll, describe, expect, it, vi } from 'vitest'
import { extensionIdOfPath } from './crx'
import { guardStoreChannel, type StoreInstallDetails } from './store'
import { testKey } from './test-crx'
import { FAKE_VAULT, harness, manifestOf, testRoot as root, vault, type Harness } from './test-installer'

afterAll(() => rmSync(root, { recursive: true, force: true }))

const link = (id: string) => `https://chromewebstore.google.com/detail/the-vault/${id}`

describe('adding from a store link', () => {
  it('downloads, checks and asks; then adds it pinned, its key in the manifest, loaded', async () => {
    const h = harness()
    h.store.publish(vault, '1.2.0')
    const prepared = await h.installer.prepare('work', { kind: 'store', link: link(vault.id) })
    expect(prepared?.consent).toMatchObject({
      identity: { id: 'work', name: 'Work' },
      projects: ['harbour-ops'],
      extension: { id: vault.id, name: 'Vault', version: '1.2.0', source: 'store' },
      can: ['Read and change your data on every site you open in Work'],
      support: 'full'
    })
    expect(h.events.progress[0]).toMatchObject({ phase: 'adding', name: 'The Vault', id: vault.id, identity: 'work' })
    expect(h.record(vault.id)).toBeUndefined()

    await h.installer.install(prepared!.token, { agents: true })
    const saved = h.record(vault.id)!
    expect(saved).toMatchObject({ name: 'Vault', version: '1.2.0', source: { kind: 'store' }, addedAt: 1000, pinned: true, agents: true })
    expect(saved.granted).toEqual(['<all_urls>', 'storage'])
    const files = join(h.folder, 'work', vault.id, '1.2.0')
    expect(JSON.parse(readFileSync(join(files, 'manifest.json'), 'utf8')).key).toBe(vault.publicKey.toString('base64'))
    expect(h.runtime.load).toHaveBeenCalledWith('work', vault.id, {})
    expect(h.installer.loadable('work')).toEqual([{ id: vault.id, path: files }])
    expect(h.phases().at(-1)).toBe('added')
    expect(h.events.progress.at(-1)).toMatchObject({ phase: 'added', popup: true })
    expect(h.tracked).toContainEqual(['extension_added', { from: 'store_link', asked: false, agents: true, support: 'full' }])
    expect(JSON.stringify(h.tracked)).not.toContain(vault.id)
    expect(readdirSync(join(h.folder, '.staging'))).toEqual([])
  })

  it('refuses what is no store link, one already there, and a download that does not check', async () => {
    const h = harness()
    await expect(h.installer.prepare('work', { kind: 'store', link: 'https://example.com/x' })).rejects.toThrow('not a Chrome Web Store link')
    const forged = testKey()
    h.store.publish(forged, '1.0.0', {}, vault)
    await expect(h.installer.prepare('work', { kind: 'store', link: forged.id })).rejects.toThrow('signature does not check')
    expect(new Set(h.phases())).toEqual(new Set(['adding', 'canceled']))
    expect(h.phases().at(-1)).toBe('canceled')
    expect(h.tracked).toContainEqual(['extension_add_failed', { from: 'store_link', reason: 'invalid' }])
    h.store.publish(vault, '1.0.0')
    await h.installer.install((await h.installer.prepare('work', { kind: 'store', link: vault.id }))!.token)
    await expect(h.installer.prepare('work', { kind: 'store', link: vault.id })).rejects.toThrow('Vault is already on Work.')
  })

  it('cancels at the question: its staging goes, nothing saved', async () => {
    const h = harness()
    h.store.publish(vault, '1.0.0')
    const prepared = await h.installer.prepare('work', { kind: 'store', link: vault.id })
    expect(readdirSync(join(h.folder, '.staging'))).toHaveLength(1)
    await h.installer.cancel(prepared!.token)
    expect(readdirSync(join(h.folder, '.staging'))).toEqual([])
    expect(h.phases().at(-1)).toBe('canceled')
    await expect(h.installer.install(prepared!.token)).rejects.toThrow('no longer waiting')
    expect(h.settings().browserIdentities[0].extensions).toBeUndefined()
  })

  it('stops a download in progress when canceled', async () => {
    const h = harness()
    let started!: () => void
    const running = new Promise<void>((resolve) => (started = resolve))
    h.store.calls.mockImplementationOnce(async (_url, init) => {
      started()
      return new Promise<Response>((_resolve, reject) => init?.signal?.addEventListener('abort', () => reject(init.signal?.reason)))
    })
    const prepare = h.installer.prepare('work', { kind: 'store', link: vault.id })
    await running
    await h.installer.cancel(h.events.progress[0].token)
    await expect(prepare).resolves.toBeNull()
    expect(h.phases().at(-1)).toBe('canceled')
    expect(h.tracked).toEqual([])
  })

  it('refuses manifest version 2 at the question, with no way to add it', async () => {
    const h = harness()
    h.store.publish(vault, '1.0.0', { manifest_version: 2 })
    const prepared = await h.installer.prepare('work', { kind: 'store', link: vault.id })
    expect(prepared?.consent).toMatchObject({ support: 'none', refused: expect.stringContaining('manifest version 2') })
    await expect(h.installer.install(prepared!.token)).rejects.toThrow('manifest version 2')
    expect(h.tracked).toContainEqual(['extension_add_failed', { from: 'store_link', reason: 'refused' }])
  })

  it('undoes everything when the extension does not load', async () => {
    const h = harness({ load: async () => Promise.reject(new Error('Manifest file is invalid')) })
    h.store.publish(vault, '1.0.0')
    const prepared = await h.installer.prepare('work', { kind: 'store', link: vault.id })
    await expect(h.installer.install(prepared!.token)).rejects.toThrow('Manifest file is invalid')
    expect(h.record(vault.id)).toBeUndefined()
    expect(existsSync(join(h.folder, 'work', vault.id))).toBe(false)
    expect(h.events.progress.at(-1)).toMatchObject({ phase: 'failed', message: 'Manifest file is invalid', retry: true })
  })
})

describe('the store’s own button', () => {
  const details = (id: string, more: Record<string, unknown> = {}): StoreInstallDetails => ({
    id,
    localizedName: 'Vault',
    manifest: JSON.parse(manifestOf('1.0.0', more)) as Record<string, unknown>,
    icon: { isEmpty: () => false, toDataURL: () => 'data:image/png;base64,AA==' },
    frame: { url: `https://chromewebstore.google.com/detail/vault/${id}` } as never
  })
  const beforeInstallOf = (h: Harness) =>
    (h.electron.installChromeWebStore.mock.calls.at(-1) as unknown as [{ beforeInstall: (d: StoreInstallDetails) => Promise<{ action: string }> }])[0].beforeInstall

  it('sets the store up once per partition, without its own loading or updates', async () => {
    const h = harness()
    await h.installer.setUpStore('work', 'persist:renshi-identity-work')
    await h.installer.setUpStore('work', 'persist:renshi-identity-work')
    expect(h.electron.installChromeWebStore).toHaveBeenCalledTimes(1)
    expect(h.electron.installChromeWebStore.mock.calls[0]).toEqual([
      expect.objectContaining({ extensionsPath: join(h.folder, 'work'), loadExtensions: false, autoUpdate: false }),
      guardStoreChannel
    ])
  })

  it('asks in the browser, downloads with the bytes, adds, then answers allow', async () => {
    const h = harness()
    h.store.publish(vault, '1.0.0')
    await h.installer.setUpStore('work', 'persist:renshi-identity-work')
    const answer = beforeInstallOf(h)(details(vault.id))
    await vi.waitFor(() => expect(h.events.consent).toHaveLength(1))
    const { browserId, prepared } = h.events.consent[0]
    expect(browserId).toBe('b1')
    expect(prepared.consent.extension).toMatchObject({ name: 'Vault', icon: 'data:image/png;base64,AA==' })
    // Held until answered, for a window whose session was not on screen.
    expect(h.installer.consents()).toEqual([{ browserId: 'b1', prepared }])
    await h.installer.install(prepared.token)
    expect(h.installer.consents()).toEqual([])
    await expect(answer).resolves.toEqual({ action: 'allow' })
    expect(h.phases()[0]).toBe('adding')
    expect(h.events.progress.at(-1)).toMatchObject({ phase: 'added', browserId: 'b1' })
    expect(h.events.progress.find((p) => p.phase === 'adding' && p.received)).toMatchObject({ received: expect.any(Number), total: expect.any(Number) })
    expect(h.tracked).toContainEqual(['extension_added', expect.objectContaining({ from: 'store_page' })])
  })

  it('answers deny when the user says no, and when the download fails (Try again works)', async () => {
    const h = harness()
    await h.installer.setUpStore('work', 'persist:renshi-identity-work')
    const no = beforeInstallOf(h)(details(vault.id))
    await vi.waitFor(() => expect(h.events.consent).toHaveLength(1))
    await h.installer.cancel(h.events.consent[0].prepared.token)
    await expect(no).resolves.toEqual({ action: 'deny' })

    h.store.publish(vault, '1.0.0')
    h.store.down = true
    const failed = beforeInstallOf(h)(details(vault.id))
    await vi.waitFor(() => expect(h.events.consent).toHaveLength(2))
    const { token } = h.events.consent[1].prepared
    await expect(h.installer.install(token)).rejects.toThrow('did not answer')
    await expect(failed).resolves.toEqual({ action: 'deny' })
    expect(h.events.progress.at(-1)).toMatchObject({ phase: 'failed', message: 'The Chrome Web Store did not answer.', retry: true })
    expect(h.tracked).toContainEqual(['extension_add_failed', { from: 'store_page', reason: 'network' }])
    h.store.down = false
    await h.installer.install(token)
    expect(h.record(vault.id)).toBeDefined()
  })

  it('refuses what the download adds to what the question showed', async () => {
    const h = harness()
    h.store.publish(vault, '1.0.0', { permissions: ['storage', 'bookmarks'] })
    await h.installer.setUpStore('work', 'persist:renshi-identity-work')
    void beforeInstallOf(h)(details(vault.id))
    await vi.waitFor(() => expect(h.events.consent).toHaveLength(1))
    await expect(h.installer.install(h.events.consent[0].prepared.token)).rejects.toThrow('asks for more than it showed')
    expect(h.record(vault.id)).toBeUndefined()
  })

  it('in a Private browser: no store library; its tab on an extension’s page tells the window (6b)', async () => {
    const h = harness()
    h.installer.watchPrivateStore('renshi-private-1')
    h.installer.watchPrivateStore('renshi-private-1')
    expect(h.electron.installChromeWebStore).not.toHaveBeenCalled()
    await vi.waitFor(() => expect(h.electron.watchPages).toHaveBeenCalledTimes(1))
    const [partition, navigated] = h.electron.watchPages.mock.calls[0]
    expect(partition).toBe('renshi-private-1')
    const page = `https://chromewebstore.google.com/detail/vault/${vault.id}`
    navigated(h.tab as never, 'https://chromewebstore.google.com/')
    navigated(h.tab as never, `https://chromewebstore.google.com.attacker.example/detail/vault/${vault.id}`)
    navigated(h.tab as never, page)
    navigated(h.tab as never, page)
    expect(h.events.privateStore).toEqual([{ browserId: 'b1', url: page }])
  })
})

describe('adding a folder', () => {
  it('reads it where it is: Chrome’s id of its path, the folder kept as its source', async () => {
    const h = harness()
    const prepared = await h.installer.prepare('work', { kind: 'unpacked' })
    const id = extensionIdOfPath(FAKE_VAULT, false)
    expect(prepared?.consent.extension).toMatchObject({ id, name: 'Fake Vault', source: 'unpacked' })
    await h.installer.install(prepared!.token)
    expect(h.record(id)?.source).toEqual({ kind: 'unpacked', path: FAKE_VAULT })
    expect(h.installer.loadable('work')).toEqual([{ id, path: FAKE_VAULT }])
    expect(h.tracked).toContainEqual(['extension_added', expect.objectContaining({ from: 'unpacked' })])
  })

  it('says when the folder holds no manifest, and nothing when the picker is cancelled', async () => {
    const h = harness()
    await expect(h.installer.prepare('work', { kind: 'unpacked', path: root })).rejects.toThrow('No manifest.json in')
    vi.mocked(h.host.pickFolder).mockResolvedValueOnce(null)
    await expect(h.installer.prepare('work', { kind: 'unpacked' })).resolves.toBeNull()
  })
})

describe('the list, removing, reloading', () => {
  async function withVault(h: Harness) {
    h.store.publish(vault, '1.0.0')
    await h.installer.install((await h.installer.prepare('work', { kind: 'store', link: vault.id }))!.token)
  }

  it('lists the records with what their files say, and what is wrong', async () => {
    const h = harness()
    await withVault(h)
    const [listed] = await h.installer.list('work')
    expect(listed).toMatchObject({ id: vault.id, name: 'Vault', status: 'on', popup: true, can: ['Read and change your data on every site you open in Work'] })
    expect(listed).not.toHaveProperty('granted')
    h.installer.loaded('work', vault.id, 'Service worker registration failed')
    expect((await h.installer.list('work'))[0]).toMatchObject({ status: 'failed', error: 'Service worker registration failed' })
    rmSync(join(h.folder, 'work', vault.id), { recursive: true })
    expect((await h.installer.list('work'))[0]).toMatchObject({ status: 'missing', error: 'Its files are gone. Remove it and add it again.' })
    expect(h.installer.loadable('work')).toEqual([])
  })

  it('removes it: unloaded, its data and files gone, its record too', async () => {
    const h = harness()
    await withVault(h)
    await h.installer.remove('work', vault.id)
    expect(h.runtime.unload).toHaveBeenCalledWith('work', vault.id)
    expect(h.electron.clearExtensionData).toHaveBeenCalledWith('persist:renshi-identity-work', vault.id)
    expect(existsSync(join(h.folder, 'work', vault.id))).toBe(false)
    expect(h.record(vault.id)).toBeUndefined()
    expect(h.tracked).toContainEqual(['extension_removed', undefined])
  })

  it('never deletes an unpacked extension’s own folder; Reload reads it again', async () => {
    const h = harness()
    await h.installer.install((await h.installer.prepare('work', { kind: 'unpacked' }))!.token)
    const id = extensionIdOfPath(FAKE_VAULT, false)
    h.runtime.load.mockClear()
    await h.installer.reload('work', id)
    expect(h.runtime.load).toHaveBeenCalledWith('work', id, { again: true })
    await h.installer.remove('work', id)
    expect(existsSync(join(FAKE_VAULT, 'manifest.json'))).toBe(true)
    await expect(h.installer.reload('work', id)).rejects.toThrow('no longer on this identity')
  })

  it('drops a deleted identity’s files', async () => {
    const h = harness()
    await withVault(h)
    h.installer.identitiesGone(['work'])
    await vi.waitFor(() => expect(existsSync(join(h.folder, 'work'))).toBe(false))
  })
})
