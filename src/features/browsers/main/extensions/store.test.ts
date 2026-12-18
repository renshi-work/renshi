import { existsSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { afterAll, describe, expect, it, vi } from 'vitest'
import { rm } from 'node:fs/promises'
import {
  isStoreUrl,
  MANAGEMENT_CHANNELS,
  privateStorePage,
  STORE_CHANNELS,
  storeIcon,
  type StoreInstallDetails,
  type StoreIpcHandler
} from './store'
import { harness, manifestOf, testRoot, vault, type Harness } from './test-installer'

const require = createRequire(import.meta.url)
const library = readFileSync(require.resolve('electron-chrome-web-store'), 'utf8')
const preload = readFileSync(require.resolve('electron-chrome-web-store/preload'), 'utf8')

afterAll(() => rm(testRoot, { recursive: true, force: true }))

describe('electron-chrome-web-store, as pinned', () => {
  it('adds no webRequest handler (one would silence the extensions’ own chrome.webRequest)', () => {
    expect(library).not.toMatch(/webRequest/)
    expect(preload).not.toMatch(/webRequest/)
  })

  it('after our "allow", finds the extension we loaded instead of downloading it', () => {
    // installExtension: `getExtension(extensionId)` first, returned as it is when loaded.
    const install = library.slice(library.indexOf('async function installExtension('))
    expect(install.indexOf('getExtension(extensionId)')).toBeGreaterThan(-1)
    expect(install.indexOf('getExtension(extensionId)')).toBeLessThan(install.indexOf('downloadExtension(extensionId'))
    // beforeInstall is asked before anything is installed, and only `allow` goes on.
    expect(library).toMatch(/result\.action !== "allow"/)
  })

  it('keys its IPC by session, so each partition has its own beforeInstall', () => {
    expect(library).toMatch(/handlersMap\??\.get\(session\)/)
  })

  it('registers exactly the channels store.ts guards, all through one ipcMain.handle, before its first await', () => {
    const channels = [...library.matchAll(/\bhandle\(\s*"([^"]+)"/g)].map((m) => m[1])
    expect(new Set(channels)).toEqual(new Set(STORE_CHANNELS))
    expect(library.match(/ipcMain\.handle\(/g)).toHaveLength(1)
    // install-electron.ts wraps ipcMain.handle while installChromeWebStore runs: its handlers must be made in that call.
    const setUp = library.slice(library.indexOf('async function installChromeWebStore('))
    expect(setUp.indexOf('registerWebStoreApi(webStoreState)')).toBeGreaterThan(-1)
    expect(setUp.indexOf('registerWebStoreApi(webStoreState)')).toBeLessThan(setUp.indexOf('await '))
  })

  it('trusts any origin that starts with the store’s, and deletes by an unchecked id: why its IPC is guarded', () => {
    expect(library).toMatch(/senderOrigin\.startsWith\(WEBSTORE_URL\)/)
    expect(preload).toMatch(/location\.href\.startsWith\("https:\/\/chromewebstore\.google\.com"\)/)
    expect(library).toMatch(/path\d*\.join\(extensionsPath, extensionId\)/)
  })
})

describe('the store’s pages', () => {
  it('is the store’s exact origin, never a lookalike', () => {
    expect(isStoreUrl('https://chromewebstore.google.com/detail/x/abc')).toBe(true)
    expect(isStoreUrl('https://chromewebstore.google.com.attacker.example/')).toBe(false)
    expect(isStoreUrl('https://chromewebstore.google.com:444/')).toBe(false)
    expect(isStoreUrl('http://chromewebstore.google.com/')).toBe(false)
    expect(isStoreUrl('https://chromewebstore.google.com@attacker.example/')).toBe(false)
    expect(isStoreUrl('not a url')).toBe(false)
  })

  it('finds an extension’s page for a Private browser’s row (6b)', () => {
    const id = 'a'.repeat(32)
    expect(privateStorePage(`https://chromewebstore.google.com/detail/x/${id}?hl=en`)).toBe(`https://chromewebstore.google.com/detail/x/${id}?hl=en`)
    expect(privateStorePage(`https://chromewebstore.google.com/detail/${id}`)).toBe(`https://chromewebstore.google.com/detail/${id}`)
    expect(privateStorePage('https://chromewebstore.google.com/')).toBeNull()
    expect(privateStorePage(`https://chromewebstore.google.com.attacker.example/detail/x/${id}`)).toBeNull()
  })

  it('gives the store’s icon as a data URL, when it has one', () => {
    const details = { icon: { isEmpty: () => true, toDataURL: () => '' } } as unknown as StoreInstallDetails
    expect(storeIcon(details)).toBeUndefined()
    expect(storeIcon({ ...details, icon: { isEmpty: () => false, toDataURL: () => 'data:image/png;base64,AA==' } })).toBe('data:image/png;base64,AA==')
  })
})

const WORK = 'persist:renshi-identity-work'
const GENUINE = 'https://chromewebstore.google.com'
const LOOKALIKE = 'https://chromewebstore.google.com.attacker.example'

/** The identity's store set up, with one store extension added; `call` sends a channel as a page of `origin` would. */
async function storeOn() {
  const h = harness()
  h.store.publish(vault, '1.0.0')
  await h.installer.install((await h.installer.prepare('work', { kind: 'store', link: vault.id }))!.token)
  await h.installer.setUpStore('work', WORK)
  const [, guard] = h.electron.installChromeWebStore.mock.calls[0]
  const library = vi.fn<StoreIpcHandler>(async () => 'the library')
  const call = (channel: string, origin: string, ...args: unknown[]) =>
    guard(channel, library)({ sender: h.tab, senderFrame: { origin, url: `${origin}/detail/vault/${vault.id}` } } as never, ...args)
  return { h, library, call }
}

const control = (h: Harness, on: boolean) => h.installer.tabControlled(h.tab as never, on)

describe('the store’s IPC, guarded', () => {
  it('a lookalike origin reaches nothing: chrome.management.uninstall("../..") deletes nothing', async () => {
    const { h, library, call } = await storeOn()
    const userData = join(h.folder, '..')
    for (const channel of STORE_CHANNELS) expect(await call(channel, LOOKALIKE, '../..', { showConfirmDialog: false })).toBeUndefined()
    expect(library).not.toHaveBeenCalled()
    expect(h.electron.confirm).not.toHaveBeenCalled()
    expect(existsSync(userData)).toBe(true)
    expect(existsSync(join(h.folder, 'work', vault.id))).toBe(true)
    expect(h.record(vault.id)).toBeDefined()
  })

  it('the genuine store with a "../" id: refused before any question', async () => {
    const { h, library, call } = await storeOn()
    for (const id of ['../..', '..', `${vault.id}/../..`, vault.id.toUpperCase(), 42])
      expect(await call('chrome.management.uninstall', GENUINE, id)).toBe('invalid_id')
    expect(library).not.toHaveBeenCalled()
    expect(h.electron.confirm).not.toHaveBeenCalled()
    expect(existsSync(join(h.folder, 'work', vault.id))).toBe(true)
  })

  it('no frame, or a session never set up, reaches nothing', async () => {
    const { h, library } = await storeOn()
    const [, guard] = h.electron.installChromeWebStore.mock.calls[0]
    expect(await guard('chromeWebstore.getExtensionStatus', library)({ sender: h.tab, senderFrame: null } as never)).toBeUndefined()
    const other = { ...h.tab, session: {} }
    expect(await guard('chromeWebstore.getExtensionStatus', library)({ sender: other, senderFrame: { origin: GENUINE, url: `${GENUINE}/` } } as never)).toBeUndefined()
    expect(await guard('chromeWebstore.somethingNew', library)({ sender: h.tab, senderFrame: { origin: GENUINE, url: `${GENUINE}/` } } as never)).toBeUndefined()
    expect(library).not.toHaveBeenCalled()
  })

  it('the genuine store in a sub-frame of another page reaches nothing (its preload runs in sub-frames too)', async () => {
    const { h, library } = await storeOn()
    const [, guard] = h.electron.installChromeWebStore.mock.calls[0]
    const framed = { origin: GENUINE, url: `${GENUINE}/detail/vault/${vault.id}`, parent: { origin: 'https://attacker.example' } }
    for (const channel of STORE_CHANNELS) expect(await guard(channel, library)({ sender: h.tab, senderFrame: framed } as never, vault.id)).toBeUndefined()
    expect(library).not.toHaveBeenCalled()
    expect(h.electron.confirm).not.toHaveBeenCalled()
  })

  it('the genuine store reaches the library, but never its chrome.management', async () => {
    const { library, call } = await storeOn()
    expect(await call('chromeWebstore.getExtensionStatus', GENUINE, vault.id, '{}')).toBe('the library')
    for (const channel of MANAGEMENT_CHANNELS) await call(channel, GENUINE, vault.id, false)
    expect(library).toHaveBeenCalledTimes(1)
  })

  it('Remove from Chrome: only once the user says yes, through remove', async () => {
    const { h, call } = await storeOn()
    h.electron.confirm.mockResolvedValueOnce(false)
    expect(await call('chrome.management.uninstall', GENUINE, vault.id, { showConfirmDialog: true })).toBe('user_cancelled')
    expect(h.electron.confirm).toHaveBeenCalledWith(h.tab, expect.objectContaining({ title: 'Remove Vault from Work?', button: 'Remove' }))
    expect(h.record(vault.id)).toBeDefined()

    expect(await call('chrome.management.uninstall', GENUINE, vault.id, { showConfirmDialog: true })).toBe('success')
    expect(h.record(vault.id)).toBeUndefined()
    expect(existsSync(join(h.folder, 'work', vault.id))).toBe(false)
    expect(h.runtime.unload).toHaveBeenCalledWith('work', vault.id)
    expect(h.electron.clearExtensionData).toHaveBeenCalledWith(WORK, vault.id)
    expect(h.tab.send).toHaveBeenCalledWith('chrome.management.onUninstalled', vault.id)
  })

  it('Remove from Chrome: one question per tab, nothing not from the store, nothing unpacked', async () => {
    const { h, call } = await storeOn()
    let answer: (yes: boolean) => void = () => {}
    h.electron.confirm.mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)))
    const first = call('chrome.management.uninstall', GENUINE, vault.id)
    await vi.waitFor(() => expect(h.electron.confirm).toHaveBeenCalledTimes(1))
    expect(await call('chrome.management.uninstall', GENUINE, vault.id)).toBe('user_cancelled')
    answer(false)
    expect(await first).toBe('user_cancelled')
    expect(await call('chrome.management.uninstall', GENUINE, 'b'.repeat(32))).toBe('unknown_error')
    expect(h.electron.confirm).toHaveBeenCalledTimes(1)
  })

  it('in a tab a chat controls: no management, no install, no status; the constant answers only', async () => {
    const { h, library, call } = await storeOn()
    control(h, true)
    expect(await call('chrome.management.uninstall', GENUINE, vault.id)).toBe('user_cancelled')
    expect(await call('chrome.management.getAll', GENUINE)).toEqual([])
    expect(await call('chromeWebstore.beginInstall', GENUINE, { id: vault.id })).toEqual({ result: 'user_cancelled' })
    expect(await call('chromeWebstore.getExtensionStatus', GENUINE, vault.id, '{}')).toBeUndefined()
    expect(library).not.toHaveBeenCalled()
    expect(await call('chromeWebstore.getFullChromeVersion', GENUINE)).toBe('the library')
    expect(h.electron.confirm).not.toHaveBeenCalled()
    expect(h.record(vault.id)).toBeDefined()
  })

  it('a chat taking the browser while Remove is asked: nothing removed', async () => {
    const { h, call } = await storeOn()
    h.electron.confirm.mockImplementationOnce(async () => {
      control(h, true)
      return true
    })
    expect(await call('chrome.management.uninstall', GENUINE, vault.id)).toBe('user_cancelled')
    expect(h.record(vault.id)).toBeDefined()
  })

  it('getAll: the identity’s store extensions, named, nothing more; setEnabled refused', async () => {
    const { call } = await storeOn()
    const all = (await call('chrome.management.getAll', GENUINE)) as Record<string, unknown>[]
    expect(all).toEqual([expect.objectContaining({ id: vault.id, name: 'Vault', version: '1.0.0', enabled: true, permissions: [], hostPermissions: [] })])
    expect(await call('chrome.management.setEnabled', GENUINE, vault.id, false)).toBe(false)
  })
})

describe('the store’s "Add to Chrome", asked', () => {
  const details = (id: string, url = `${GENUINE}/detail/vault/${id}`): StoreInstallDetails => ({
    id,
    localizedName: 'Vault',
    manifest: JSON.parse(manifestOf('1.0.0')) as Record<string, unknown>,
    icon: { isEmpty: () => true, toDataURL: () => '' },
    frame: { url } as never
  })
  const beforeInstallOf = (h: Harness) => h.electron.installChromeWebStore.mock.calls[0][0].beforeInstall

  it('pressed in a browser a chat controls: no, and nothing asked', async () => {
    const h = harness()
    await h.installer.setUpStore('work', WORK)
    control(h, true)
    await expect(beforeInstallOf(h)(details(vault.id))).resolves.toEqual({ action: 'deny' })
    expect(h.events.consent).toEqual([])
    control(h, false)
    void beforeInstallOf(h)(details(vault.id))
    await vi.waitFor(() => expect(h.events.consent).toHaveLength(1))
  })

  it('from a page not exactly the store’s: no', async () => {
    const h = harness()
    await h.installer.setUpStore('work', WORK)
    await expect(beforeInstallOf(h)(details(vault.id, `${LOOKALIKE}/detail/vault/${vault.id}`))).resolves.toEqual({ action: 'deny' })
    expect(h.events.consent).toEqual([])
  })

  it('one question per browser: a newer one denies the one waiting', async () => {
    const h = harness()
    await h.installer.setUpStore('work', WORK)
    const first = beforeInstallOf(h)(details(vault.id))
    await vi.waitFor(() => expect(h.events.consent).toHaveLength(1))
    void beforeInstallOf(h)(details('c'.repeat(32)))
    await expect(first).resolves.toEqual({ action: 'deny' })
    await vi.waitFor(() => expect(h.events.consent).toHaveLength(2))
    expect(h.installer.consents()).toEqual([{ browserId: 'b1', prepared: h.events.consent[1].prepared }])
  })
})
