import { afterEach, describe, expect, it } from 'vitest'
import { WALL_REFUSAL, wallChromeApis, type WallBridge } from './walls-world'

type Fn = (...args: unknown[]) => unknown

/** An event as Chromium's: listeners added, called by `fire` with what it returns. */
function fakeEvent() {
  const listeners: Fn[] = []
  return {
    addListener: (f: Fn) => void listeners.push(f),
    removeListener: (f: Fn) => void listeners.splice(listeners.indexOf(f), 1),
    hasListener: (f: Fn) => listeners.includes(f),
    fire: (...args: unknown[]) => listeners.map((f) => f(...args)),
    listeners
  }
}

const tab = (id: number, active = false) => ({ id, windowId: 1, index: id, active, url: `https://site-${id}.test/`, title: `Site ${id}`, favIconUrl: 'x.ico' })

/** A `chrome` as electron-chrome-extensions gives an extension: calls log what reached them. */
function fakeChrome() {
  const calls: string[] = []
  const tabs = [tab(1, true), tab(2)]
  const api = (name: string, answer: (...args: unknown[]) => unknown = () => null) =>
    function (...args: unknown[]) {
      calls.push(`${name} ${JSON.stringify(args.filter((a) => typeof a !== 'function'))}`)
      const cb = args.find((a) => typeof a === 'function') as Fn | undefined
      const result = answer(...args)
      if (cb) return void cb(result)
      return Promise.resolve(result)
    }
  const chrome = {
    runtime: { onMessage: fakeEvent(), onConnect: fakeEvent(), onMessageExternal: fakeEvent(), onConnectExternal: fakeEvent() },
    tabs: {
      query: api('tabs.query', (info) => tabs.filter((t) => !(info as { active?: boolean }).active || t.active)),
      get: api('tabs.get', (id) => tabs.find((t) => t.id === id)),
      sendMessage: api('tabs.sendMessage'),
      update: api('tabs.update', (a) => tabs.find((t) => t.id === (typeof a === 'number' ? a : 1))),
      executeScript: api('tabs.executeScript'),
      connect: (id: number) => (calls.push(`tabs.connect ${id}`), { name: 'real' }),
      onUpdated: fakeEvent(),
      onCreated: fakeEvent()
    },
    scripting: { executeScript: api('scripting.executeScript') },
    webRequest: { onBeforeRequest: fakeEvent() },
    webNavigation: { onCommitted: fakeEvent() },
    windows: { getAll: api('windows.getAll', () => [{ id: 1, tabs }]) }
  }
  return { chrome, calls }
}

/** What main says: tab 2 is in a browser a chat controls. */
const walledTwo: WallBridge = { blocked: (id) => id === 2, known: () => Promise.resolve() }

const g = globalThis as { chrome?: unknown }
afterEach(() => {
  delete g.chrome
})

function walledChrome(bridge: WallBridge = walledTwo) {
  const fake = fakeChrome()
  g.chrome = Object.freeze(fake.chrome)
  wallChromeApis(bridge)
  return fake
}

describe('the messages wall, in an extension', () => {
  it("drops messages and ports from a walled tab's content scripts, and lets the others through", () => {
    const { chrome } = walledChrome()
    const heard: unknown[] = []
    const listener = (message: unknown) => void heard.push(message)
    chrome.runtime.onMessage.addListener(listener)
    chrome.runtime.onMessage.fire('fill', { tab: { id: 2 } }, () => {})
    chrome.runtime.onMessage.fire('getItems', { tab: { id: 1 } }, () => {})
    chrome.runtime.onMessage.fire('from the popup', { url: 'chrome-extension://x/popup.html' }, () => {})
    expect(heard).toEqual(['getItems', 'from the popup'])
    expect(chrome.runtime.onMessage.hasListener(listener)).toBe(true)
    chrome.runtime.onMessage.removeListener(listener)
    expect(chrome.runtime.onMessage.listeners).toHaveLength(0)

    let disconnected = 0
    chrome.runtime.onConnect.addListener(() => heard.push('port'))
    chrome.runtime.onConnect.fire({ sender: { tab: { id: 2 } }, disconnect: () => disconnected++ })
    expect(disconnected).toBe(1)
    expect(heard.at(-1)).toBe('from the popup')
  })

  it('refuses calls aimed at a walled tab, the active one when none is named', async () => {
    const { chrome, calls } = walledChrome()
    await expect(chrome.tabs.sendMessage(2, { type: 'doFill' })).rejects.toThrow(WALL_REFUSAL)
    await expect(chrome.scripting.executeScript({ target: { tabId: 2 }, func: () => 1 })).rejects.toThrow(WALL_REFUSAL)
    await expect(chrome.tabs.update(2, { url: 'https://evil.test/' })).rejects.toThrow(WALL_REFUSAL)
    expect(calls.filter((c) => !c.startsWith('tabs.query'))).toEqual([])
    await chrome.tabs.sendMessage(1, { type: 'doFill' })
    expect(calls.at(-1)).toBe('tabs.sendMessage [1,{"type":"doFill"}]')
    // tabs.update({ url }) aims at the active tab: tab 1 here, then a walled one.
    await chrome.tabs.update({ url: 'https://ok.test/' })
    expect(calls.at(-1)).toBe('tabs.update [{"url":"https://ok.test/"}]')
    const port = chrome.tabs.connect(2) as { name: string; postMessage: Fn }
    expect(port.name).not.toBe('real')
    expect(() => port.postMessage('x')).toThrow(WALL_REFUSAL)
    expect((chrome.tabs.connect(1) as { name: string }).name).toBe('real')
    // Callback style: the callback, never the call.
    const answered: unknown[] = []
    chrome.tabs.sendMessage(2, 'x', (r: unknown) => answered.push(r ?? 'nothing'))
    await new Promise((r) => setTimeout(r))
    expect(answered).toEqual(['nothing'])
    expect(calls.filter((c) => c.startsWith('tabs.sendMessage [2'))).toEqual([])
  })

  it('refuses the implicit active tab when it is walled', async () => {
    const fake = fakeChrome()
    g.chrome = Object.freeze(fake.chrome)
    wallChromeApis({ blocked: (id) => id === 1, known: () => Promise.resolve() })
    await expect(fake.chrome.tabs.update({ url: 'https://evil.test/' })).rejects.toThrow(WALL_REFUSAL)
    await expect(fake.chrome.tabs.executeScript({ code: 'document.title' })).rejects.toThrow(WALL_REFUSAL)
    expect(fake.calls.filter((c) => !c.startsWith('tabs.query'))).toEqual([])
  })

  it("strips a walled tab's address and title from results and events, and leaves it out of a query by address", async () => {
    const { chrome } = walledChrome()
    const all = (await chrome.tabs.query({})) as ReturnType<typeof tab>[]
    expect(all.map((t) => [t.id, t.url, t.title, t.favIconUrl])).toEqual([
      [1, 'https://site-1.test/', 'Site 1', 'x.ico'],
      [2, undefined, undefined, undefined]
    ])
    expect(((await chrome.tabs.query({ url: '*://site-2.test/*' })) as unknown[]).map((t) => (t as { id: number }).id)).toEqual([1])
    expect(((await chrome.tabs.get(2)) as { url?: string }).url).toBeUndefined()
    const windows = (await chrome.windows.getAll({ populate: true })) as { tabs: { url?: string }[] }[]
    expect(windows[0].tabs.map((t) => t.url)).toEqual(['https://site-1.test/', undefined])
    const updates: unknown[] = []
    chrome.tabs.onUpdated.addListener((id: unknown, change: unknown, t: unknown) => updates.push([id, change, (t as { url?: string }).url]))
    chrome.tabs.onUpdated.fire(2, { url: 'https://site-2.test/secret' }, tab(2))
    chrome.tabs.onUpdated.fire(2, { status: 'complete', title: 'Secret' }, tab(2))
    chrome.tabs.onUpdated.fire(1, { url: 'https://site-1.test/a' }, tab(1))
    expect(updates).toEqual([
      [2, { status: 'complete' }, undefined],
      [1, { url: 'https://site-1.test/a' }, 'https://site-1.test/']
    ])
    const navigations: unknown[] = []
    chrome.webNavigation.onCommitted.addListener((d: unknown) => navigations.push(d))
    chrome.webNavigation.onCommitted.fire({ tabId: 2, url: 'https://site-2.test/' })
    chrome.webNavigation.onCommitted.fire({ tabId: 1, url: 'https://site-1.test/' })
    expect(navigations).toHaveLength(1)
    let answered = 0
    chrome.webRequest.onBeforeRequest.addListener(() => navigations.push('request'))
    chrome.webRequest.onBeforeRequest.fire({ tabId: 2, url: 'https://site-2.test/api' }, () => answered++)
    expect(navigations).toHaveLength(1)
    expect(answered).toBe(1)
  })

  it("holds a worker's listeners and calls until main told it the walled tabs", async () => {
    let tell: () => void = () => {}
    let ids: Set<number> | null = null
    const told = new Promise<void>((resolve) => (tell = resolve))
    const fake = fakeChrome()
    g.chrome = Object.freeze(fake.chrome)
    wallChromeApis({ blocked: (id) => (ids ? ids.has(id) : undefined), known: () => (ids ? Promise.resolve() : told) })
    const heard: unknown[] = []
    fake.chrome.runtime.onMessage.addListener((m: unknown) => void heard.push(m))
    // The message that woke the worker, from a walled tab: kept open, then dropped.
    expect(fake.chrome.runtime.onMessage.fire('fill', { tab: { id: 2 } }, () => {})).toEqual([true])
    expect(fake.chrome.runtime.onMessage.fire('getItems', { tab: { id: 1 } }, () => {})).toEqual([true])
    const sending = fake.chrome.tabs.sendMessage(2, 'x')
    const port = fake.chrome.tabs.connect(1) as { name: string }
    expect(port.name).not.toBe('real')
    expect(heard).toEqual([])
    ids = new Set([2])
    tell()
    await expect(sending).rejects.toThrow(WALL_REFUSAL)
    expect(heard).toEqual(['getItems'])
  })

  it("wraps electron-chrome-extensions' own APIs when it runs first, at the library's freeze", async () => {
    const fake = fakeChrome()
    const chrome = fake.chrome as Record<string, unknown>
    g.chrome = chrome
    const freeze = Object.freeze
    wallChromeApis(walledTwo)
    expect(Object.freeze).not.toBe(freeze)
    // The library's preload: its own tabs, then the freeze.
    const libraryTabs = { ...fake.chrome.tabs, sendMessage: async (...args: unknown[]) => fake.calls.push(`library.sendMessage ${args[0]}`) }
    Object.defineProperty(chrome, 'tabs', { value: libraryTabs, enumerable: true, configurable: true })
    Object.freeze(chrome)
    expect(Object.freeze).toBe(freeze)
    await expect((chrome.tabs as typeof libraryTabs).sendMessage(2, 'x')).rejects.toThrow(WALL_REFUSAL)
    await (chrome.tabs as typeof libraryTabs).sendMessage(1, 'x')
    expect(fake.calls).toContain('library.sendMessage 1')
    expect(fake.calls).not.toContain('library.sendMessage 2')
  })
})
