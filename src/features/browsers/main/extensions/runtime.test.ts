import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { BaseWindow, ContextMenuParams, WebContents } from 'electron'
import type { BrowserSettings, IdentityExtension } from '../../shared'
import type { ExtensionParts } from './parts'
import type { ExtensionsHost, ExtensionsOwner } from './types'

/** What the fakes did, in order. */
const calls = vi.hoisted(() => ({ log: [] as string[] }))

/** A partition's Electron session: extensions load from `/ext/<id>` folders (the id is the folder's last part). */
function fakeSession(partition: string) {
  const loaded = new Map<string, { id: string; name: string; manifest: object; path: string }>()
  const unloaded: ((event: object, ext: { id: string }) => void)[] = []
  return {
    partition,
    loaded,
    /** Its `extension-unloaded` listeners. */
    unloaded,
    /** A load that waits until its promise resolves. */
    holds: new Map<string, Promise<void>>(),
    failing: new Set<string>(),
    manifests: new Map<string, object>(),
    registerPreloadScript(script: { id: string; type: string }) {
      calls.log.push(`preload ${script.id}`)
      return script.id
    },
    extensions: {
      async loadExtension(this: void, path: string) {
        const session = sessions.get(partition)!
        const id = path.split('/').at(-1)!
        calls.log.push(`load ${id}`)
        await session.holds.get(id)
        if (session.failing.has(id)) throw new Error(`Manifest file is missing or unreadable`)
        const actual = session.manifests.has(`${id}:as`) ? (session.manifests.get(`${id}:as`) as { id: string }).id : id
        const ext = { id: actual, name: id, manifest: session.manifests.get(id) ?? {}, path }
        loaded.set(actual, ext)
        return ext
      },
      removeExtension(id: string) {
        calls.log.push(`remove ${id}`)
        const ext = loaded.get(id)
        loaded.delete(id)
        if (ext) for (const listener of unloaded) listener({}, ext)
      },
      getExtension: (id: string) => loaded.get(id) ?? null,
      on(event: string, listener: (event: object, ext: { id: string }) => void) {
        if (event === 'extension-unloaded') unloaded.push(listener)
      }
    }
  }
}
const sessions = vi.hoisted(() => new Map<string, ReturnType<typeof fakeSession>>())

/** electron-chrome-extensions, as far as the runtime and action-state.ts reach it. */
class FakeLibrary {
  static made: FakeLibrary[] = []
  tabs: unknown[] = []
  selected: unknown[] = []
  listeners = new Map<string, (arg: unknown) => void>()
  actions: { id: string; tabs: Record<string, object>; [key: string]: unknown }[] = []
  icons = new Map<string, Uint8Array>()
  api = {
    browserAction: {
      observers: new Set<{ isDestroyed(): boolean; send(channel: string): void }>(),
      getState: () => ({ actions: this.actions }),
      handleCRXRequest: ({ url }: { url: string }) => {
        const bytes = this.icons.get(url)
        return bytes ? new Response(bytes as BodyInit, { status: 200 }) : new Response(null, { status: 400 })
      },
      activateClick: vi.fn()
    },
    contextMenus: { menus: new Map<string, unknown>() }
  }
  /** Its private context: the API router's `windows.*` handlers (as the library's do, on Renshi's window) and its store. */
  ctx = {
    router: { handlers: new Map<string, { callback: (event: { extension?: { id: string } }, ...args: unknown[]) => unknown; permission?: string }>() },
    store: {} as { lastFocusedWindowId?: number }
  }
  constructor(
    readonly options: {
      session: ReturnType<typeof fakeSession>
      createTab(d: object): Promise<[unknown, unknown]>
      createWindow(d: object): Promise<unknown>
      removeWindow?(window: unknown): void
    }
  ) {
    calls.log.push('library')
    options.session.registerPreloadScript({ id: 'crx-mv2-preload', type: 'frame' })
    options.session.registerPreloadScript({ id: 'crx-mv3-preload', type: 'service-worker' })
    const { handlers } = this.ctx.router
    handlers.set('windows.get', { callback: (_event, id) => ({ id, state: 'normal' }) })
    handlers.set('windows.update', { callback: (_event, id) => void calls.log.push(`window ${id} minimized`) })
    handlers.set('windows.remove', { callback: (_event, id) => void calls.log.push(`window ${id} destroyed`) })
    handlers.set('windows.create', { callback: async (_event, details) => ({ id: ((await options.createWindow(details as object)) as { id: number }).id }), permission: 'tabs' })
    FakeLibrary.made.push(this)
  }
  addTab(tab: unknown, window: { id: number }) {
    this.tabs.push(tab)
    this.ctx.store.lastFocusedWindowId ??= window.id
  }
  /** An extension calls `chrome.windows.<name>` (through the router, as its preload does). */
  windows(name: string, extensionId: string, ...args: unknown[]) {
    return this.ctx.router.handlers.get(`windows.${name}`)!.callback({ extension: { id: extensionId } }, ...args)
  }
  selectTab(tab: unknown) {
    this.selected.push(tab)
  }
  on(event: string, listener: (arg: unknown) => void) {
    this.listeners.set(event, listener)
  }
  getContextMenuItems() {
    return [...this.api.contextMenus.menus.keys()].map((id) => ({ label: `item of ${id}` }))
  }
  /** The library tells its observers of a change. */
  update() {
    for (const observer of this.api.browserAction.observers) if (!observer.isDestroyed()) observer.send('browserAction.update')
  }
}

vi.mock('./electron', () => ({
  partitionSession: (partition: string) => {
    if (!sessions.has(partition)) sessions.set(partition, fakeSession(partition))
    return sessions.get(partition)
  },
  chromeExtensionsLibrary: async () => FakeLibrary,
  pngDataUrl: (png: Uint8Array) => `data:image/png;base64,${Buffer.from(png).toString('base64')}`,
  windowZoom: () => 2
}))

const { ExtensionRuntime, pickOwner, NAMESPACE_PRELOAD_IDS } = await import('./runtime')

const flush = () => new Promise((resolve) => setTimeout(resolve, 0))

let nextId = 1
function contents() {
  const destroyed: (() => void)[] = []
  const wc = {
    id: nextId++,
    dead: false,
    isDestroyed: () => wc.dead,
    once: (event: string, fn: () => void) => void (event === 'destroyed' && destroyed.push(fn)),
    close: vi.fn(),
    destroy() {
      wc.dead = true
      for (const fn of destroyed) fn()
    }
  }
  return wc
}
type FakeContents = ReturnType<typeof contents>
const asWc = (wc: FakeContents) => wc as unknown as WebContents

const win = { id: 1 } as unknown as BaseWindow
function owner(name: string, window: BaseWindow = win) {
  const state = { controlled: false, closed: false, opened: [] as string[], tabs: [] as FakeContents[] }
  const made: ExtensionsOwner = {
    window,
    openTab: (url) => {
      state.opened.push(url)
      calls.log.push(`${name} opens ${url}`)
      const tab = contents()
      state.tabs.push(tab)
      return asWc(tab)
    },
    controlled: () => state.controlled,
    closed: () => state.closed
  }
  return Object.assign(made, { state })
}

const ext = (id: string, more: Partial<IdentityExtension> = {}): IdentityExtension => ({
  id,
  name: id.toUpperCase(),
  version: '1.0',
  source: { kind: 'store' },
  addedAt: 0,
  granted: [],
  ...more
})

function setup(extensions: IdentityExtension[] = [ext('vault', { pinned: true }), ext('reader')]) {
  const settings: BrowserSettings = {
    browserIdentities: [{ id: 'work', name: 'Work', createdAt: 0, extensions }],
    projects: {}
  } as unknown as BrowserSettings
  const records = () => settings.browserIdentities.find((i) => i.id === 'work')?.extensions ?? []
  const paths = new Map<string, string>()
  const host = {
    settings: () => settings,
    emit: { changed: vi.fn() },
    openTab: vi.fn()
  }
  const parts = {
    walls: { prepare: vi.fn(() => calls.log.push('walls')) },
    installer: {
      setUpStore: vi.fn(async (): Promise<void> => void calls.log.push('store')),
      loaded: vi.fn(),
      remove: vi.fn(async () => {}),
      icon: vi.fn(async (_identity: string, _id: string): Promise<string | undefined> => undefined),
      loadable: (identity: string) =>
        identity === 'work' ? records().filter((e) => !e.off && !e.pendingUpdate).map((e) => ({ id: e.id, path: paths.get(e.id) ?? `/ext/${e.id}` })) : []
    }
  }
  const runtime = new ExtensionRuntime(host as unknown as ExtensionsHost, parts as unknown as ExtensionParts, { fixedSizePopups: false })
  const set = (next: IdentityExtension[]) => {
    settings.browserIdentities[0].extensions = next
    runtime.settingsChanged(settings)
  }
  return { runtime, host, parts, settings, set, paths, session: () => sessions.get('persist:renshi-identity-work')! }
}

beforeEach(() => {
  calls.log = []
  sessions.clear()
  FakeLibrary.made = []
})

describe('loading an identity’s extensions', () => {
  it('sets up the walls and the store, then the library, its preload and the extensions in order', async () => {
    const { runtime } = setup()
    const ready = runtime.prepare('work', owner('a'))
    expect(ready).not.toBeNull()
    await ready
    expect(calls.log).toEqual([
      'walls',
      'store',
      'library',
      'preload crx-mv2-preload',
      'preload crx-mv3-preload',
      `preload ${NAMESPACE_PRELOAD_IDS['service-worker']}`,
      `preload ${NAMESPACE_PRELOAD_IDS.frame}`,
      'load vault',
      'load reader'
    ])
    expect(runtime.isLoaded('work', 'vault')).toBe(true)
  })

  it('loads once per launch: a second browser on the identity waits for the same', async () => {
    const { runtime } = setup()
    const first = runtime.prepare('work', owner('a'))
    expect(runtime.prepare('work', owner('b'))).toBe(first)
    await first
    expect(FakeLibrary.made).toHaveLength(1)
  })

  it('loads nothing, nor the library, for an identity without extensions; the walls and the store are still set up', async () => {
    const { runtime, parts } = setup([])
    expect(runtime.prepare('work', owner('a'))).toBeNull()
    await flush()
    expect(FakeLibrary.made).toHaveLength(0)
    expect(parts.walls.prepare).toHaveBeenCalledOnce()
    expect(parts.installer.setUpStore).toHaveBeenCalledWith('work', 'persist:renshi-identity-work')
  })

  it('skips one turned off, and tells why one failed without stopping the others', async () => {
    const { runtime, session } = setup([ext('broken'), ext('off', { off: true }), ext('vault')])
    runtime.prepare('work', owner('a'))
    session().failing.add('broken')
    await runtime.prepare('work', owner('a'))
    expect(calls.log.filter((l) => l.startsWith('load'))).toEqual(['load broken', 'load vault'])
    expect(runtime.error('work', 'broken')).toMatch(/Manifest/)
    expect(runtime.isLoaded('work', 'vault')).toBe(true)
  })

  it('refuses a folder holding another extension than its record says', async () => {
    const { runtime, session } = setup([ext('vault')])
    sessions.set('persist:renshi-identity-work', fakeSession('persist:renshi-identity-work'))
    session().manifests.set('vault:as', { id: 'other' })
    await runtime.prepare('work', owner('a'))
    expect(runtime.isLoaded('work', 'vault')).toBe(false)
    expect(runtime.error('work', 'vault')).toMatch(/other, not vault/)
    expect(session().loaded.size).toBe(0)
  })
})

describe('following the settings', () => {
  it('unloads one turned off, loads it again turned on, and one added', async () => {
    const { runtime, set, host } = setup()
    await runtime.prepare('work', owner('a'))
    calls.log = []
    set([ext('vault', { pinned: true, off: true }), ext('reader')])
    await runtime.load('work', 'reader')
    expect(calls.log).toEqual(['remove vault'])
    set([ext('vault', { pinned: true }), ext('reader'), ext('new')])
    await runtime.load('work', 'new')
    expect(calls.log).toEqual(['remove vault', 'load vault', 'load new'])
    expect(host.emit.changed).toHaveBeenCalledWith({ identity: 'work' })
  })

  it('loads the first extension of an identity that had none, giving the library the tabs open', async () => {
    const { runtime, set } = setup([])
    const a = owner('a')
    expect(runtime.prepare('work', a)).toBeNull()
    const tab = contents()
    runtime.tabOpened('work', asWc(tab), () => {}, a)
    runtime.tabSelected('work', asWc(tab), a)
    set([ext('vault')])
    await runtime.load('work', 'vault')
    expect(FakeLibrary.made[0].tabs).toEqual([tab])
    expect(FakeLibrary.made[0].selected).toEqual([tab])
  })

  it('loads an updated one again from its new folder, and an unpacked one again when asked', async () => {
    const { runtime, set, paths } = setup([ext('vault')])
    await runtime.prepare('work', owner('a'))
    calls.log = []
    await runtime.load('work', 'vault')
    expect(calls.log).toEqual([])
    paths.set('vault', '/ext/2.0/vault')
    set([ext('vault', { version: '2.0' })])
    await runtime.load('work', 'vault')
    expect(calls.log).toEqual(['remove vault', 'load vault'])
    await runtime.load('work', 'vault', { again: true })
    expect(calls.log).toEqual(['remove vault', 'load vault', 'remove vault', 'load vault'])
  })

  it('rejects a load that failed, with why', async () => {
    const { runtime, set, session } = setup([])
    runtime.prepare('work', owner('a'))
    set([ext('broken')])
    session().failing.add('broken')
    await expect(runtime.load('work', 'broken')).rejects.toThrow(/Manifest/)
  })

  it('loads once what the settings change and the installer both ask for, and tells the installer how it went', async () => {
    const { runtime, set, session, parts } = setup([])
    runtime.prepare('work', owner('a'))
    set([ext('vault'), ext('broken')])
    session().failing.add('broken')
    await runtime.load('work', 'vault')
    await expect(runtime.load('work', 'broken')).rejects.toThrow(/Manifest/)
    expect(calls.log.filter((l) => l.startsWith('load'))).toEqual(['load vault', 'load broken'])
    expect(parts.installer.loaded).toHaveBeenCalledWith('work', 'vault')
    expect(parts.installer.loaded).toHaveBeenCalledWith('work', 'broken', expect.stringMatching(/Manifest/))
  })

  it('removes from the identity one the store page removed, never one it unloads or reloads itself', async () => {
    const { runtime, set, session, parts } = setup()
    await runtime.prepare('work', owner('a'))
    set([ext('vault', { off: true }), ext('reader')])
    await runtime.load('work', 'vault')
    await runtime.load('work', 'reader', { again: true })
    expect(parts.installer.remove).not.toHaveBeenCalled()
    session().extensions.removeExtension('reader')
    expect(parts.installer.remove).toHaveBeenCalledWith('work', 'reader')
    expect(runtime.isLoaded('work', 'reader')).toBe(false)
  })

  it('waits for the store before loading', async () => {
    const { runtime, parts } = setup([ext('vault')])
    let release = () => {}
    parts.installer.setUpStore.mockImplementationOnce(() => new Promise<void>((resolve) => (release = () => resolve(void calls.log.push('store')))))
    const ready = runtime.prepare('work', owner('a'))
    await flush()
    expect(calls.log).toEqual(['walls'])
    release()
    await ready
    expect(calls.log.slice(0, 3)).toEqual(['walls', 'store', 'library'])
  })

  it('unloads every extension of a deleted identity', async () => {
    const { runtime, settings } = setup()
    await runtime.prepare('work', owner('a'))
    calls.log = []
    runtime.settingsChanged({ ...settings, browserIdentities: [] })
    await runtime.unload('work', 'none')
    expect(calls.log).toEqual(['remove vault', 'remove reader'])
  })

  it('stops loading a deleted identity’s extensions mid-way and unloads what it loaded', async () => {
    const { runtime, settings, session } = setup([ext('vault'), ext('reader'), ext('notes')])
    let release = () => {}
    runtime.prepare('work', owner('a'))
    session().holds.set('vault', new Promise<void>((resolve) => (release = resolve)))
    const ready = runtime.prepare('work', owner('a'))
    await flush()
    expect(calls.log.at(-1)).toBe('load vault')
    settings.browserIdentities = []
    runtime.settingsChanged(settings)
    release()
    await ready
    await runtime.unload('work', 'none')
    expect(calls.log.filter((l) => l.startsWith('load') || l.startsWith('remove'))).toEqual(['load vault', 'remove vault'])
    expect(session().loaded.size).toBe(0)
    expect(runtime.isLoaded('work', 'vault')).toBe(false)
    await runtime.load('work', 'reader')
    expect(session().loaded.size).toBe(0)
  })

  it('tells the toolbars of every change: pin, agents, load', async () => {
    const { runtime, set } = setup()
    const heard = vi.fn()
    runtime.onChange('work', heard)
    set([ext('vault'), ext('reader')])
    expect(heard).toHaveBeenCalled()
  })
})

describe('where an extension opens a tab', () => {
  it('picks the browser used last that is open and no chat controls', () => {
    const a = owner('a')
    const b = owner('b')
    const c = owner('c')
    expect(pickOwner([a, b, c])).toBe(c)
    c.state.controlled = true
    expect(pickOwner([a, b, c])).toBe(b)
    b.state.closed = true
    expect(pickOwner([a, b, c])).toBe(a)
    a.state.controlled = true
    expect(pickOwner([a, b, c])).toBeNull()
  })

  it('opens chrome.tabs.create in the browser used last, never in a controlled one', async () => {
    const { runtime } = setup()
    const a = owner('a')
    const b = owner('b')
    await runtime.prepare('work', a)
    runtime.prepare('work', b)
    const library = FakeLibrary.made[0]
    const tabA = contents()
    runtime.tabOpened('work', asWc(tabA), () => {}, a)
    runtime.tabSelected('work', asWc(tabA), a)
    const [, window] = await library.options.createTab({ url: 'https://one.test' })
    expect(a.state.opened).toEqual(['https://one.test'])
    expect(window).toBe(win)
    a.state.controlled = true
    await library.options.createTab({ url: 'https://two.test' })
    expect(b.state.opened).toEqual(['https://two.test'])
  })

  it('asks the host for a browser when every one on the identity is controlled, and returns the tab it opened', async () => {
    const { runtime, host } = setup()
    const a = owner('a')
    a.state.controlled = true
    await runtime.prepare('work', a)
    const library = FakeLibrary.made[0]
    const opened = contents()
    const c = owner('c')
    host.openTab.mockImplementation(() => {
      runtime.prepare('work', c)
      runtime.tabOpened('work', asWc(opened), () => {}, c)
    })
    const [tab] = await library.options.createTab({ url: 'https://site.test' })
    expect(host.openTab).toHaveBeenCalledWith('work', 'https://site.test')
    expect(tab).toBe(opened)
  })

  it('asks the host for a browser when none on the identity is open, and gives the library the window it opened in', async () => {
    const { runtime, host } = setup()
    const a = owner('a')
    await runtime.prepare('work', a)
    a.state.closed = true
    const library = FakeLibrary.made[0]
    const other = { id: 2 } as unknown as BaseWindow
    const opened = contents()
    const c = owner('c', other)
    host.openTab.mockImplementation(() => {
      runtime.prepare('work', c)
      runtime.tabOpened('work', asWc(opened), () => {}, c)
    })
    expect(await library.options.createTab({ url: 'https://site.test' })).toEqual([opened, other])
    c.state.closed = true
    host.openTab.mockImplementation(() => {
      throw new Error('Open a session to use a browser on this identity.')
    })
    await expect(library.options.createTab({ url: 'https://two.test' })).rejects.toThrow('Open a session')
  })

  it('opens each address of chrome.windows.create as a tab', async () => {
    const { runtime } = setup()
    const a = owner('a')
    await runtime.prepare('work', a)
    await FakeLibrary.made[0].options.createWindow({ url: ['https://a.test', 'https://b.test'] })
    expect(a.state.opened).toEqual(['https://a.test', 'https://b.test'])
  })
})

describe('the toolbar', () => {
  it('shows the records in order, off and hidden ones too, with each action’s values for the active tab', async () => {
    const { runtime, set } = setup([ext('vault', { pinned: true }), ext('reader', { agents: true }), ext('off', { off: true })])
    const a = owner('a')
    await runtime.prepare('work', a)
    const library = FakeLibrary.made[0]
    const tab = contents()
    const other = contents()
    library.actions = [
      { id: 'vault', title: 'Vault', popup: 'popup.html', tabs: { [tab.id]: { text: '2', color: [255, 0, 0, 255] } } },
      { id: 'reader', title: 'Reader', tabs: {} }
    ]
    const state = runtime.state('work', asWc(tab), true)
    expect(state.controlled).toBe(true)
    expect(state.items).toEqual([
      { id: 'vault', name: 'VAULT', title: 'Vault', badge: { text: '2', color: 'rgba(255, 0, 0, 1)' }, pinned: true, off: false, hidden: true, popup: true, options: false },
      { id: 'reader', name: 'READER', title: 'Reader', pinned: false, off: false, hidden: false, popup: false, options: false },
      { id: 'off', name: 'OFF', pinned: false, off: true, hidden: true, popup: false, options: false }
    ])
    expect(runtime.state('work', asWc(other), false).items[0].badge).toBeUndefined()
    set([ext('vault', { pinned: true, pendingUpdate: { version: '2', asks: ['tabs'] } })])
    expect(runtime.state('work', asWc(tab), false).items[0].off).toBe(true)
  })

  it('shows one turned off (not loaded) with its manifest’s icon', async () => {
    const { runtime, parts } = setup([ext('vault', { off: true })])
    parts.installer.icon.mockImplementation(async () => 'data:image/png;base64,Vk==')
    await runtime.prepare('work', owner('a'))
    const heard = vi.fn()
    runtime.onChange('work', heard)
    expect(runtime.state('work', null, false).items[0].icon).toBeUndefined()
    await flush()
    expect(heard).toHaveBeenCalled()
    expect(runtime.state('work', null, false).items[0]).toMatchObject({ off: true, icon: 'data:image/png;base64,Vk==' })
    expect(parts.installer.icon).toHaveBeenCalledOnce()
  })

  it('reads an action’s icon as a small data URL, then tells the toolbar', async () => {
    const { runtime } = setup([ext('vault')])
    await runtime.prepare('work', owner('a'))
    const library = FakeLibrary.made[0]
    const tab = contents()
    library.actions = [{ id: 'vault', tabs: {} }]
    library.icons.set('crx://extension-icon/vault/32/1', new Uint8Array([1, 2, 3]))
    const heard = vi.fn()
    runtime.onChange('work', heard)
    expect(runtime.state('work', asWc(tab), false).items[0].icon).toBeUndefined()
    await flush()
    expect(heard).toHaveBeenCalled()
    expect(runtime.state('work', asWc(tab), false).items[0].icon).toBe('data:image/png;base64,AQID')
    // A tab's own icon (chrome.action.setIcon with a tabId) is read for that tab, the last one shown meanwhile.
    library.actions = [{ id: 'vault', tabs: { [tab.id]: { iconModified: 5 } } }]
    library.icons.set(`crx://extension-icon/vault/32/1?tabId=${tab.id}`, new Uint8Array([4]))
    expect(runtime.state('work', asWc(tab), false).items[0].icon).toBe('data:image/png;base64,AQID')
    await flush()
    expect(runtime.state('work', asWc(tab), false).items[0].icon).toBe('data:image/png;base64,BA==')
  })

  it('hears the library’s action updates', async () => {
    const { runtime } = setup([ext('vault')])
    await runtime.prepare('work', owner('a'))
    const heard = vi.fn()
    runtime.onChange('work', heard)
    FakeLibrary.made[0].update()
    expect(heard).toHaveBeenCalledOnce()
  })

  it('knows a loaded extension’s options page', async () => {
    const { runtime, session } = setup([ext('vault')])
    runtime.prepare('work', owner('a'))
    session().manifests.set('vault', { options_ui: { page: '/options.html' } })
    await runtime.prepare('work', owner('a'))
    expect(runtime.optionsUrl('work', 'vault')).toBe('chrome-extension://vault/options.html')
    expect(runtime.state('work', null, false).items[0].options).toBe(true)
    expect(runtime.optionsUrl('work', 'other')).toBeNull()
  })
})

describe('the page menu', () => {
  it('leaves out the items of an extension hidden in a controlled browser', async () => {
    const { runtime } = setup([ext('vault'), ext('reader', { agents: true })])
    await runtime.prepare('work', owner('a'))
    const menus = FakeLibrary.made[0].api.contextMenus.menus
    menus.set('vault', {}).set('reader', {})
    const tab = asWc(contents())
    const params = {} as ContextMenuParams
    expect(runtime.menuItems('work', tab, params, false).map((i) => i.label)).toEqual(['item of vault', 'item of reader'])
    expect(runtime.menuItems('work', tab, params, true).map((i) => i.label)).toEqual(['item of reader'])
    expect([...menus.keys()]).toEqual(['vault', 'reader'])
  })
})

describe('popups', () => {
  async function opened() {
    const made = setup([ext('vault')])
    const a = owner('a')
    await made.runtime.prepare('work', a)
    const tab = contents()
    made.runtime.tabOpened('work', asWc(tab), () => {}, a)
    const library = FakeLibrary.made[0]
    const closed: (() => void)[] = []
    const popup = {
      extensionId: 'vault',
      destroyed: false,
      browserWindow: { isDestroyed: () => false, isVisible: () => true, show: vi.fn(), once: (_e: string, fn: () => void) => void closed.push(fn) },
      whenReady: async () => {},
      isDestroyed: () => popup.destroyed,
      setSize: vi.fn(),
      destroy: vi.fn(() => {
        popup.destroyed = true
        for (const fn of closed) fn()
      })
    }
    library.api.browserAction.activateClick.mockImplementation(() => library.listeners.get('browser-action-popup-created')!(popup))
    return { ...made, tab, library, popup }
  }

  it('opens under the icon in window points, aligned bottom left, and the toolbar shows it open', async () => {
    const { runtime, tab, library } = await opened()
    await runtime.openPopup('work', asWc(tab), 'vault', { x: 10, y: 20, width: 28, height: 28 })
    expect(library.api.browserAction.activateClick).toHaveBeenCalledWith({
      extensionId: 'vault',
      tabId: tab.id,
      anchorRect: { x: 20, y: 40, width: 56, height: 56 },
      alignment: 'bottom left'
    })
    expect(runtime.state('work', asWc(tab), false).popup).toBe('vault')
    expect(runtime.popupTab()).toBe(tab)
  })

  it('closes when asked again, on closePopup and with its tab', async () => {
    const { runtime, tab, popup } = await opened()
    const anchor = { x: 0, y: 0, width: 1, height: 1 }
    await runtime.openPopup('work', asWc(tab), 'vault', anchor)
    await runtime.openPopup('work', asWc(tab), 'vault', anchor)
    expect(popup.destroy).toHaveBeenCalledOnce()
    expect(runtime.state('work', asWc(tab), false).popup).toBeUndefined()
    popup.destroyed = false
    await runtime.openPopup('work', asWc(tab), 'vault', anchor)
    runtime.closePopup()
    expect(runtime.popupTab()).toBeNull()
    popup.destroyed = false
    await runtime.openPopup('work', asWc(tab), 'vault', anchor)
    tab.destroy()
    expect(runtime.popupTab()).toBeNull()
  })

  it('closes, not opens again, on a press of its icon that took the popup’s focus (the library closed it on blur)', async () => {
    const { runtime, tab, popup, library } = await opened()
    const anchor = { x: 0, y: 0, width: 1, height: 1 }
    await runtime.openPopup('work', asWc(tab), 'vault', anchor)
    popup.destroy()
    await runtime.openPopup('work', asWc(tab), 'vault', anchor)
    expect(library.api.browserAction.activateClick).toHaveBeenCalledOnce()
    expect(runtime.popupTab()).toBeNull()
    popup.destroyed = false
    await runtime.openPopup('work', asWc(tab), 'vault', anchor)
    expect(library.api.browserAction.activateClick).toHaveBeenCalledTimes(2)
  })

  it('refuses one turned off or not on the identity', async () => {
    const { runtime, tab, set } = await opened()
    set([ext('vault', { off: true })])
    await runtime.unload('work', 'vault')
    await expect(runtime.openPopup('work', asWc(tab), 'vault', { x: 0, y: 0, width: 1, height: 1 })).rejects.toThrow('VAULT is turned off.')
    await expect(runtime.openPopup('work', asWc(tab), 'gone', { x: 0, y: 0, width: 1, height: 1 })).rejects.toThrow(/not on the identity/)
  })

  it('closes the popup of an extension unloaded', async () => {
    const { runtime, tab, set } = await opened()
    await runtime.openPopup('work', asWc(tab), 'vault', { x: 0, y: 0, width: 1, height: 1 })
    set([ext('vault', { off: true })])
    await runtime.unload('work', 'vault')
    expect(runtime.popupTab()).toBeNull()
  })
})

describe('Renshi’s window, as extensions reach it', () => {
  it('never minimizes, resizes or closes it: windows.update reads it, windows.remove closes the tabs the extension opened', async () => {
    const { runtime } = setup()
    const a = owner('a')
    await runtime.prepare('work', a)
    const library = FakeLibrary.made[0]
    expect(await library.windows('update', 'vault', 1, { state: 'minimized' })).toEqual({ id: 1, state: 'normal' })
    await library.windows('remove', 'vault', 1)
    expect(calls.log.filter((l) => l.startsWith('window'))).toEqual([])
    library.options.removeWindow?.(win)
    // A "window" the extension made is its tabs: its windows.remove closes them, another extension's closes nothing.
    await library.windows('create', 'vault', { url: ['https://a.test', 'https://b.test'] })
    await library.options.createTab({ url: 'https://mine.test' })
    await library.windows('remove', 'reader', 1)
    expect(a.state.tabs.map((t) => t.close.mock.calls.length)).toEqual([0, 0, 0])
    await library.windows('remove', 'vault', 1)
    expect(a.state.tabs.map((t) => t.close.mock.calls.length)).toEqual([1, 1, 0])
    await library.windows('remove', 'vault', 1)
    expect(a.state.tabs.map((t) => t.close.mock.calls.length)).toEqual([1, 1, 0])
  })

  it('is the same after the window closed and opened again (macOS): no second library, the new window is the current one', async () => {
    const { runtime, session, host } = setup()
    const a = owner('a')
    await runtime.prepare('work', a)
    const tab = contents()
    runtime.tabOpened('work', asWc(tab), () => {}, a)
    expect(FakeLibrary.made[0].ctx.store.lastFocusedWindowId).toBe(1)
    // The window closes: its browsers and their tabs go, the app (and the partition's extensions) stays.
    a.state.closed = true
    tab.destroy()
    runtime.closePopup()
    const reopened = { id: 2 } as unknown as BaseWindow
    const b = owner('b', reopened)
    const ready = runtime.prepare('work', b)
    await ready
    const next = contents()
    runtime.tabOpened('work', asWc(next), () => {}, b)
    runtime.tabSelected('work', asWc(next), b)
    expect(FakeLibrary.made).toHaveLength(1)
    expect(calls.log.filter((l) => l === 'library' || l.startsWith('load'))).toEqual(['library', 'load vault', 'load reader'])
    expect(session().unloaded).toHaveLength(1)
    const library = FakeLibrary.made[0]
    expect(library.tabs.at(-1)).toBe(next)
    expect(library.ctx.store.lastFocusedWindowId).toBe(2)
    const [, window] = await library.options.createTab({ url: 'https://after.test' })
    expect(window).toBe(reopened)
    expect(b.state.opened).toEqual(['https://after.test'])
    expect(host.openTab).not.toHaveBeenCalled()
  })
})
