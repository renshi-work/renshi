import { describe, expect, it, vi } from 'vitest'
import type { WebContents } from 'electron'
import type { BrowserExtensionsState } from '../shared'
import type { BrowserTabsHost } from './browser-tabs'
import type { TabExtensions } from './extensions/types'

/** A tab: its page is blank until it navigates; `navigated` lists what it was sent to. */
class FakeController {
  static made: FakeController[] = []
  navigated: string[] = []
  url = ''
  view = { webContents: { isDestroyed: () => false, getURL: () => this.url } }
  captures = { cancelPick: () => {} }
  constructor(readonly id: string) {
    FakeController.made.push(this)
  }
  async navigate(url: string) {
    this.navigated.push(url)
    this.url = url
  }
  async navigateTyped(url: string) {
    return this.navigate(url)
  }
  setAgent() {}
  state() {
    return { url: this.url, title: '' }
  }
  tab() {
    return { id: this.id, title: '', url: this.url }
  }
  dispose() {}
}
vi.mock('./browser', () => ({ BrowserController: FakeController }))

const { BrowserTabs } = await import('./browser-tabs')

function extensions(ready: Promise<void> | null) {
  const listeners = new Set<() => void>()
  const state: BrowserExtensionsState = { items: [] }
  return {
    ready,
    tabOpened: vi.fn(),
    tabSelected: vi.fn(),
    controlled: vi.fn(),
    state: vi.fn(() => state),
    menuItems: vi.fn(() => []),
    onChange: vi.fn((listener: () => void) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    }),
    fire: () => listeners.forEach((l) => l())
  } satisfies TabExtensions & { fire(): void }
}

function setup(ext: ReturnType<typeof extensions> | null) {
  const host = {
    extensions: ext,
    onState: vi.fn(),
    attach: () => {},
    detach: () => {},
    raise: () => {},
    onDevtools: () => {},
    onTabOpened: () => {},
    httpCredentials: () => null,
    pageSettings: () => ({}),
    contextMenu: () => {},
    onVisit: () => null,
    onVisitTitle: () => {},
    onFavicon: () => {}
  }
  return { tabs: new BrowserTabs('persist:renshi-identity-work', host as unknown as BrowserTabsHost), host }
}

const deferred = () => {
  let resolve!: () => void
  const promise = new Promise<void>((r) => (resolve = r))
  return { promise, resolve }
}
const contentsOf = (tab: { view: { webContents: unknown } }) => tab.view.webContents as WebContents

describe('a browser’s tabs and its identity’s extensions', () => {
  it('opens at once with no extensions to wait for', () => {
    const { tabs } = setup(extensions(null))
    const tab = tabs.open('https://github.com') as unknown as FakeController
    expect(tab.navigated).toEqual(['https://github.com'])
  })

  it('holds a tab’s first page until the extensions are loaded', async () => {
    const wait = deferred()
    const { tabs } = setup(extensions(wait.promise))
    const tab = tabs.open('https://github.com/login') as unknown as FakeController
    expect(tab.navigated).toEqual([])
    wait.resolve()
    await wait.promise
    await Promise.resolve()
    expect(tab.navigated).toEqual(['https://github.com/login'])
  })

  it('lets a navigation made meanwhile win', async () => {
    const wait = deferred()
    const { tabs } = setup(extensions(wait.promise))
    const tab = tabs.open('https://github.com/login') as unknown as FakeController
    await tab.navigate('https://typed.test')
    wait.resolve()
    await wait.promise
    await Promise.resolve()
    expect(tab.navigated).toEqual(['https://typed.test'])
  })

  it('tells the extensions each tab opened and selected', () => {
    const ext = extensions(null)
    const { tabs } = setup(ext)
    const first = tabs.open('https://a.test')
    const second = tabs.open('https://b.test', { background: true })
    expect(ext.tabOpened.mock.calls.map(([wc]) => wc)).toEqual([contentsOf(first), contentsOf(second)])
    expect(ext.tabSelected).toHaveBeenLastCalledWith(contentsOf(first))
    // `select`, given with the tab, brings it to the front (chrome.tabs.update({ active: true })).
    ext.tabOpened.mock.calls[1][1]()
    expect(tabs.active).toBe(second)
    expect(ext.tabSelected).toHaveBeenLastCalledWith(contentsOf(second))
  })

  it('walls every tab while a chat controls the browser, new ones too, and lowers them when taken back', () => {
    const ext = extensions(null)
    const { tabs } = setup(ext)
    const first = tabs.open('https://a.test')
    tabs.setControlled(true)
    expect(ext.controlled).toHaveBeenCalledWith(contentsOf(first), true)
    const second = tabs.open('https://b.test')
    expect(ext.controlled).toHaveBeenCalledWith(contentsOf(second), true)
    expect(ext.state).toHaveBeenLastCalledWith(contentsOf(second), true)
    ext.controlled.mockClear()
    tabs.setControlled(false)
    expect(ext.controlled.mock.calls).toEqual([
      [contentsOf(first), false],
      [contentsOf(second), false]
    ])
  })

  it('sends its state again on every change of the toolbar’s extensions, until disposed', () => {
    const ext = extensions(null)
    const { tabs, host } = setup(ext)
    tabs.open('https://a.test')
    host.onState.mockClear()
    ext.fire()
    expect(host.onState).toHaveBeenCalledOnce()
    expect(host.onState.mock.calls[0][0].extensions).toEqual({ items: [] })
    tabs.dispose()
    ext.fire()
    expect(host.onState).toHaveBeenCalledOnce()
  })

  it('has no extensions on a Private browser', () => {
    const { tabs } = setup(null)
    tabs.open('https://a.test')
    expect(tabs.state().extensions).toBeUndefined()
  })
})
