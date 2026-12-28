import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { basename, join } from 'node:path'
import { afterAll, describe, expect, it, vi } from 'vitest'
import { extensionIdOfPath } from './crx'
import { guardStoreChannel, type StoreInstallDetails } from './store'
import { testKey } from './test-crx'
import { FAKE_VAULT, harness, manifestOf, testRoot as root, vault, type Harness } from './test-installer'

afterAll(() => rmSync(root, { recursive: true, force: true }))

const link = (id: string) => `https://chromewebstore.google.com/detail/the-vault/${id}`

describe('adding from a store link', () => {
  it('right after launch: the last launch\'s leftover download is swept, never the one being added', async () => {
    const leftover = (folder: string) => join(folder, '.staging', 'from-the-last-launch')
    const h = harness({
      before: (folder) => {
        mkdirSync(leftover(folder), { recursive: true })
        writeFileSync(join(leftover(folder), 'manifest.json'), manifestOf('0.9.0'))
      }
    })
    h.store.publish(vault, '1.2.0')
    const prepared = await h.installer.prepare('work', { kind: 'store', link: link(vault.id) })
    await h.installer.install(prepared!.token)
    expect(h.record(vault.id)).toMatchObject({ version: '1.2.0' })
    expect(existsSync(leftover(h.folder))).toBe(false)
    const staging = join(h.folder, '.staging')
    expect(existsSync(staging) ? readdirSync(staging) : []).toEqual([])
  })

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

/** A copy of Fake Vault the test may change; its manifest's `more` merged in. */
let copies = 0
function vaultCopy(more: Record<string, unknown> = {}, at = join(root, `unpacked-${copies++}`)) {
  cpSync(FAKE_VAULT, at, { recursive: true })
  if (Object.keys(more).length) rewrite(at, more)
  return realpathSync(at)
}
function rewrite(folder: string, more: Record<string, unknown>) {
  const manifest = JSON.parse(readFileSync(join(FAKE_VAULT, 'manifest.json'), 'utf8')) as Record<string, unknown>
  writeFileSync(join(folder, 'manifest.json'), JSON.stringify({ ...manifest, ...more }))
}
const narrow = { host_permissions: ['https://github.com/*'], content_scripts: [], permissions: ['storage'] }

async function addUnpacked(h: Harness, folder: string) {
  const prepared = await h.installer.prepare('work', { kind: 'unpacked', path: folder })
  await h.installer.install(prepared!.token)
  return prepared!.consent.extension.id
}

describe('an unpacked folder that changes', () => {
  it('names its folder in the consent, and says it is no store one', async () => {
    const h = harness()
    const folder = vaultCopy()
    const prepared = await h.installer.prepare('work', { kind: 'unpacked', path: folder })
    expect(prepared?.consent.extension).toMatchObject({ source: 'unpacked', folder })
    expect(prepared?.consent.workFolder).toBeUndefined()
  })

  it('warns when its folder is in a project, or a session’s', async () => {
    const h = harness()
    const project = join(root, `project-${copies++}`)
    mkdirSync(project)
    h.settings().projects[project] = {}
    const prepared = await h.installer.prepare('work', { kind: 'unpacked', path: vaultCopy({}, join(project, 'ext')) })
    expect(prepared?.consent.workFolder).toBe(basename(project))
    const session = join(root, `s-${copies++}`, '.renshi')
    mkdirSync(session, { recursive: true })
    const inSession = await h.installer.prepare('work', { kind: 'unpacked', path: vaultCopy({}, join(session, 'ext')) })
    expect(inSession?.consent.workFolder).toBe('a session’s folder')
  })

  it('Reload asking for more holds it off for a review; the review takes it', async () => {
    const h = harness()
    const folder = vaultCopy(narrow)
    const id = await addUnpacked(h, folder)
    expect(h.record(id)?.granted).toEqual(['https://github.com/*', 'storage'])
    rewrite(folder, { ...narrow, version: '1.1.0', host_permissions: ['<all_urls>'], permissions: ['storage', 'bookmarks'] })
    h.runtime.load.mockClear()
    await h.installer.reload('work', id)
    expect(h.runtime.unload).toHaveBeenCalledWith('work', id)
    expect(h.runtime.load).not.toHaveBeenCalled()
    expect(h.record(id)).toMatchObject({
      version: '1.0.0',
      granted: ['https://github.com/*', 'storage'],
      off: true,
      pendingUpdate: { version: '1.1.0', asks: ['reading and changing your data on every site', 'reading and changing your bookmarks'] }
    })
    expect(h.installer.loadable('work')).toEqual([])

    const review = await h.installer.review('work', id)
    expect(review.consent).toMatchObject({ update: true, extension: { source: 'unpacked', folder, version: '1.1.0' } })
    expect(review.consent.can).toEqual(['Read and change your data on every site you open in Work', 'Read and change your bookmarks'])
    await h.installer.install(review.token)
    expect(h.record(id)).toMatchObject({ version: '1.1.0', granted: ['<all_urls>', 'bookmarks', 'storage'] })
    expect(h.record(id)).not.toHaveProperty('pendingUpdate')
    expect(h.record(id)).not.toHaveProperty('off')
    expect(h.runtime.load).toHaveBeenCalledWith('work', id, { again: true })
    expect(existsSync(join(folder, 'manifest.json'))).toBe(true)
  })

  it('Reload asking for nothing new reloads it at once', async () => {
    const h = harness()
    const folder = vaultCopy(narrow)
    const id = await addUnpacked(h, folder)
    rewrite(folder, { ...narrow, version: '1.0.1', host_permissions: ['https://github.com/renshi/*'] })
    await h.installer.reload('work', id)
    expect(h.record(id)).toMatchObject({ version: '1.0.1', granted: ['https://github.com/renshi/*', 'storage'] })
    expect(h.record(id)).not.toHaveProperty('pendingUpdate')
    expect(h.runtime.load).toHaveBeenLastCalledWith('work', id, { again: true })
  })

  it('changed while Renshi was closed: not loaded at launch, held off for a review', async () => {
    const h = harness()
    const folder = vaultCopy(narrow)
    const id = await addUnpacked(h, folder)
    expect(h.installer.loadable('work')).toEqual([{ id, path: folder }])
    rewrite(folder, { ...narrow, host_permissions: ['https://github.com/*', 'file:///*'] })
    expect(h.installer.loadable('work')).toEqual([])
    await vi.waitFor(() => expect(h.record(id)).toMatchObject({ off: true, pendingUpdate: { version: '1.0.0', asks: ['reading the files on this computer you open'] } }))
    expect(h.events.changed.at(-1)).toEqual({ identity: 'work' })
    // An unreadable manifest is left out too (Electron might read what JSON.parse refuses).
    const other = vaultCopy(narrow)
    const second = await addUnpacked(h, other)
    writeFileSync(join(other, 'manifest.json'), '{ "name": "x", // a comment\n }')
    expect(h.installer.loadable('work').map((e) => e.id)).not.toContain(second)
  })
})

describe('removing, carefully', () => {
  it('waits for the unload before clearing its data', async () => {
    const h = harness()
    h.store.publish(vault, '1.0.0')
    await h.installer.install((await h.installer.prepare('work', { kind: 'store', link: vault.id }))!.token)
    const order: string[] = []
    h.runtime.unload.mockImplementationOnce(async () => {
      await new Promise((resolve) => setTimeout(resolve, 10))
      order.push('unloaded')
    })
    h.electron.clearExtensionData.mockImplementationOnce(async () => void order.push('cleared'))
    await h.installer.remove('work', vault.id)
    expect(order).toEqual(['unloaded', 'cleared'])
  })

  it('keeps it, off, when its data is held, and says to try again', async () => {
    const h = harness()
    h.store.publish(vault, '1.0.0')
    await h.installer.install((await h.installer.prepare('work', { kind: 'store', link: vault.id }))!.token)
    h.electron.clearExtensionData.mockRejectedValueOnce(Object.assign(new Error('EBUSY'), { code: 'EBUSY' }))
    await expect(h.installer.remove('work', vault.id)).rejects.toThrow('Some of what Vault keeps on this computer is in use')
    expect(h.record(vault.id)).toMatchObject({ off: true })
    await h.installer.remove('work', vault.id)
    expect(h.record(vault.id)).toBeUndefined()
  })

  it('right after launch: an update survives the sweep of the last launch\'s leftover download', async () => {
    // What a first install leaves (its folder, its record), found by a launch that has staged nothing yet.
    const first = harness()
    first.store.publish(vault, '1.0.0')
    await first.installer.install((await first.installer.prepare('work', { kind: 'store', link: vault.id }))!.token)
    const leftover = (folder: string) => join(folder, '.staging', 'from-the-last-launch')
    const h = harness({
      before: (folder) => {
        mkdirSync(leftover(folder), { recursive: true })
        writeFileSync(join(leftover(folder), 'manifest.json'), manifestOf('0.9.0'))
        cpSync(join(first.folder, 'work'), join(folder, 'work'), { recursive: true })
      }
    })
    h.host.apply({ type: 'extension.save', identity: 'work', extension: first.record(vault.id)! })
    h.store.publish(vault, '1.1.0')
    expect((await h.installer.checkUpdates('work')).get(vault.id)).not.toBeInstanceOf(Error)
    expect(h.record(vault.id)).toMatchObject({ version: '1.1.0' })
    expect(existsSync(leftover(h.folder))).toBe(false)
    const staging = join(h.folder, '.staging')
    expect(existsSync(staging) ? readdirSync(staging) : []).toEqual([])
  })

  it('an update running when its identity is deleted puts no folder back', async () => {
    const h = harness()
    h.store.publish(vault, '1.0.0')
    await h.installer.install((await h.installer.prepare('work', { kind: 'store', link: vault.id }))!.token)
    h.store.publish(vault, '1.1.0')
    let release!: () => void
    const held = new Promise<void>((resolve) => (release = resolve))
    const real = h.store.calls.getMockImplementation()!
    h.store.calls.mockImplementation(async (input, init) => {
      if (!String(input).includes('update2/json')) await held
      return real(input, init)
    })
    const checking = h.installer.checkUpdates('work')
    await vi.waitFor(() => expect(h.store.calls.mock.calls.length).toBeGreaterThanOrEqual(2))
    h.host.apply({ type: 'extension.remove', identity: 'work', id: vault.id })
    h.settings().browserIdentities.splice(0)
    h.installer.identitiesGone(['work'])
    // Its folder goes once the update running there has stopped.
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(existsSync(join(h.folder, 'work'))).toBe(true)
    release()
    expect((await checking).get(vault.id)).toBeInstanceOf(Error)
    await vi.waitFor(() => expect(existsSync(join(h.folder, 'work'))).toBe(false))
  })
})
