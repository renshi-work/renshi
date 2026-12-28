import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import type { Session, WebContents } from 'electron'
import { vi } from 'vitest'
import type { BrowserId } from '../../../../shared/core/ids'
import type { BrowserExtensionsEvents, BrowserSettings } from '../../shared'
import { removeExtension, saveExtension, setExtension } from '../identities/extensions'
import { ExtensionInstaller, type InstallerElectron } from './install'
import type { ExtensionParts } from './parts'
import type { InstallChromeWebStore } from './store'
import { testCrx, testKey, testZip, type TestKey } from './test-crx'
import type { ExtensionSettingsAction, ExtensionsHost } from './types'

/**
 * The installer on fakes, for its tests (`install.test.ts`, `updates.test.ts`): settings in memory under the real
 * rules, a fake runtime and Electron, a fake Chrome Web Store serving CRX3s signed by test keys. Never used by the app.
 */

export const FAKE_VAULT = resolve(__dirname, '../../../../../scripts/fixtures/browser-extensions/fakevault')
const root = mkdtempSync(join(tmpdir(), 'renshi-install-'))
let n = 0

export const vault = testKey()
export const manifestOf = (version: string, more: Record<string, unknown> = {}) =>
  JSON.stringify({
    manifest_version: 3,
    name: 'Vault',
    version,
    permissions: ['storage'],
    host_permissions: ['<all_urls>'],
    action: { default_popup: 'popup.html' },
    ...more
  })

/** The fake Chrome Web Store: CRX3s by id, and the update service's answers. */
export function fakeStore() {
  const crxs = new Map<string, Buffer>()
  let down = false
  const fetchFn = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(String(input))
    if (down) throw new TypeError('fetch failed')
    if (url.pathname.endsWith('/update2/json')) {
      const asked = JSON.parse(String(init?.body)) as { request: { app: { appid: string }[] } }
      const app = asked.request.app.map(({ appid }) => {
        const version = latest.get(appid)
        return version ? { appid, updatecheck: { status: 'ok', manifest: { version } } } : { appid, updatecheck: { status: 'noupdate' } }
      })
      return new Response(`)]}'\n${JSON.stringify({ response: { app } })}`)
    }
    const id = new URLSearchParams(url.searchParams.get('x') ?? '').get('id') ?? ''
    const crx = crxs.get(id)
    if (!crx) return new Response('Not found', { status: 404 })
    return new Response(new Uint8Array(crx), { headers: { 'content-length': String(crx.length) } })
  })
  const latest = new Map<string, string>()
  return {
    fetch: fetchFn as unknown as typeof fetch,
    calls: fetchFn,
    publish(key: TestKey, version: string, more: Record<string, unknown> = {}, signWith?: TestKey) {
      crxs.set(key.id, testCrx(testZip({ 'manifest.json': manifestOf(version, more), 'popup.html': '<p>hi</p>' }), key, { signWith }))
      latest.set(key.id, version)
    },
    set down(value: boolean) {
      down = value
    }
  }
}

export function harness(options: { load?: () => Promise<void>; storeOrigin?: string; before?: (folder: string) => void } = {}) {
  const folder = join(root, `data-${n++}`)
  // What a launch finds in its data folder (`before`), written before the installer starts.
  options.before?.(folder)
  let settings: BrowserSettings = { browserIdentities: [{ id: 'work', name: 'Work', createdAt: 0 }], projects: {} }
  const events: { [K in keyof BrowserExtensionsEvents]: BrowserExtensionsEvents[K][] } = { changed: [], consent: [], progress: [], privateStore: [] }
  const tracked: [string, unknown][] = []
  const host: ExtensionsHost = {
    settings: () => settings,
    apply(action: ExtensionSettingsAction) {
      const patch =
        action.type === 'extension.set'
          ? setExtension(settings, action.identity, action.id, action.change)
          : action.type === 'extension.save'
            ? saveExtension(settings, action.identity, action.extension)
            : removeExtension(settings, action.identity, action.id)
      settings = { ...settings, ...patch }
    },
    emit: {
      changed: (e) => events.changed.push(e),
      consent: (e) => events.consent.push(e),
      progress: (e) => events.progress.push(e),
      privateStore: (e) => events.privateStore.push(e)
    },
    track: ((event: string, props?: unknown) => void tracked.push([event, props])) as ExtensionsHost['track'],
    folder,
    projectNames: () => ['harbour-ops'],
    pickFolder: vi.fn(async () => FAKE_VAULT),
    openTab: () => 'b1' as BrowserId,
    browserOf: () => 'b1' as BrowserId
  }
  const runtime = { load: vi.fn(options.load ?? (async () => {})), unload: vi.fn(async () => {}) }
  const parts = { runtime } as unknown as ExtensionParts
  // One session per partition, and the store's tab on it (`contentsOf`), as Electron gives them.
  const sessions = new Map<string, Session>()
  const sessionOf = (partition: string) => {
    if (!sessions.has(partition)) sessions.set(partition, { partition } as unknown as Session)
    return sessions.get(partition)!
  }
  const tab = { id: 7, session: sessionOf('persist:renshi-identity-work'), isDestroyed: () => false, send: vi.fn() }
  const electron = {
    packaged: false,
    installChromeWebStore: vi.fn(async (_options: Parameters<InstallChromeWebStore>[0], _guard: Parameters<InstallChromeWebStore>[1]) => {}),
    session: sessionOf,
    contentsOf: () => tab as unknown as WebContents,
    clearExtensionData: vi.fn(async () => {}),
    confirm: vi.fn(async () => true),
    watchPages: vi.fn<(partition: string, listener: (wc: WebContents, url: string) => void) => void>()
  } satisfies InstallerElectron
  const store = fakeStore()
  const installer = new ExtensionInstaller(host, parts, {
    electron,
    fetch: options.storeOrigin ? fetch : store.fetch,
    chromeVersion: '156.0.0.0',
    now: () => 1000,
    storeOrigin: options.storeOrigin
  })
  const record = (id: string) => settings.browserIdentities[0].extensions?.find((e) => e.id === id)
  const phases = () => events.progress.map((p) => p.phase)
  return { installer, host, events, tracked, runtime, electron, tab, store, folder, record, phases, settings: () => settings }
}

export type Harness = ReturnType<typeof harness>

/** The test folders' root: removed after the run (`afterAll`). */
export const testRoot = root
