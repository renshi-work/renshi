import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { describe, expect, it } from 'vitest'
import { privateStoreAnswer, storeIcon, type StoreInstallDetails } from './store'

const require = createRequire(import.meta.url)
const library = readFileSync(require.resolve('electron-chrome-web-store'), 'utf8')
const preload = readFileSync(require.resolve('electron-chrome-web-store/preload'), 'utf8')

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
})

describe('the store’s answers', () => {
  const details = (url: string): StoreInstallDetails => ({
    id: 'a'.repeat(32),
    localizedName: 'X',
    manifest: {},
    icon: { isEmpty: () => true, toDataURL: () => '' },
    frame: { url } as never
  })

  it('a Private browser has none: deny, and the store page is told to the window', () => {
    const told: string[] = []
    expect(privateStoreAnswer(details('https://chromewebstore.google.com/detail/x/abc'), (u) => told.push(u))).toEqual({ action: 'deny' })
    privateStoreAnswer(details('https://evil.example/'), (u) => told.push(u))
    expect(told).toEqual(['https://chromewebstore.google.com/detail/x/abc', 'https://chromewebstore.google.com/'])
  })

  it('gives the store’s icon as a data URL, when it has one', () => {
    expect(storeIcon(details('x'))).toBeUndefined()
    expect(storeIcon({ ...details('x'), icon: { isEmpty: () => false, toDataURL: () => 'data:image/png;base64,AA==' } })).toBe('data:image/png;base64,AA==')
  })
})
