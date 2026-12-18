import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { BrowserWindow } from 'electron'
import type { BrowserId } from '../../../shared/core/ids'
import type { BrowserExtensions } from './extensions'
import type { SessionBrowsers } from './session-browsers'
import type { WorkspaceBrowser } from './workspace-browser'

const electron = vi.hoisted(() => ({ focused: null as unknown, cleared: [] as string[] }))
vi.mock('./electron', () => ({
  focusedContents: () => electron.focused,
  clearPartition: vi.fn(async (partition: string) => void electron.cleared.push(partition))
}))
const history = vi.hoisted(() => ({ dropped: [] as string[] }))
vi.mock('./history/store', () => ({ dropHistory: (key: string) => history.dropped.push(key) }))

const { WindowBrowsers } = await import('./window-browsers')

type Contents = { id: string; zoom: number; setZoomLevel: (z: number) => void; getZoomLevel: () => number }
const contents = (id: string): Contents => {
  const c: Contents = { id, zoom: 0, setZoomLevel: (z) => void (c.zoom = z), getZoomLevel: () => c.zoom }
  return c
}

function fakeTab(name: string) {
  const view = { webContents: contents(name), setVisible: vi.fn(), setBounds: vi.fn() }
  const devtools = { webContents: contents(`${name}-devtools`), setVisible: vi.fn(), setBounds: vi.fn() }
  return { view, devtoolsView: devtools, zoom: vi.fn(), reload: vi.fn(async () => {}) }
}

function fakeBrowser(id: string, sessionId: string, identity?: string) {
  const tab = fakeTab(id)
  return {
    id: id as BrowserId,
    sessionId,
    meta: { id, kind: identity ? 'identity' : 'private', identity },
    tab,
    tabsIfOpen: { all: [tab], active: tab },
    current: () => tab,
    state: () => ({ url: `https://${id}.test` })
  }
}
type FakeBrowser = ReturnType<typeof fakeBrowser>

function fakeSession(id: string, browsers: FakeBrowser[]) {
  const list = [...browsers]
  return {
    id,
    list,
    browsers: {
      list: () => list,
      has: (b: BrowserId) => list.some((x) => x.id === b),
      get: (b: BrowserId) => list.find((x) => x.id === b),
      closeOrphans: vi.fn((known: Set<string>) => {
        for (const b of [...list]) if (b.meta.identity && !known.has(b.meta.identity)) list.splice(list.indexOf(b), 1)
      })
    } as unknown as SessionBrowsers & { closeOrphans: ReturnType<typeof vi.fn> }
  }
}

function setup(extensions?: unknown) {
  const a1 = fakeBrowser('a1', 's1')
  const a2 = fakeBrowser('a2', 's1', 'admin')
  const b1 = fakeBrowser('b1', 's2', 'admin')
  const sessions = [fakeSession('s1', [a1, a2]), fakeSession('s2', [b1])]
  let active: string | null = 's1'
  const settings = { browserIdentities: [{ id: 'admin', name: 'Admin', createdAt: 0 }], projects: {} }
  const win = {
    isDestroyed: () => false,
    contentView: { addChildView: vi.fn(), removeChildView: vi.fn() },
    webContents: { getZoomFactor: () => 1 }
  }
  const host = {
    sessions: () => sessions,
    activeSessionId: () => active,
    emitState: vi.fn(),
    menuChanged: vi.fn(),
    settings: () => settings,
    ...(extensions ? { extensions: extensions as BrowserExtensions } : {})
  }
  const browsers = new WindowBrowsers(win as unknown as BrowserWindow, host)
  const asBrowser = (b: FakeBrowser) => b as unknown as WorkspaceBrowser
  return { browsers, host, win, sessions, a1, a2, b1, asBrowser, setActive: (id: string | null) => (active = id) }
}

beforeEach(() => {
  electron.focused = null
  electron.cleared = []
  history.dropped = []
})

describe('WindowBrowsers', () => {
  it('keeps the full screen for the menu, telling it only of a change', () => {
    const { browsers, host } = setup()
    expect(browsers.fullScreen).toBe(false)
    browsers.setFullScreen(true)
    browsers.setFullScreen(true)
    expect(browsers.fullScreen).toBe(true)
    expect(host.menuChanged).toHaveBeenCalledTimes(1)
    browsers.setFullScreen(false)
    expect(browsers.fullScreen).toBe(false)
    expect(host.menuChanged).toHaveBeenCalledTimes(2)
  })

  it('shows a browser: raises its page, tells the renderer and the menu, and only it is on screen', () => {
    const { browsers, host, win, a1, a2, asBrowser } = setup()
    browsers.show(a1.id)
    expect(win.contentView.addChildView).toHaveBeenCalledWith(a1.tab.view)
    expect(host.emitState).toHaveBeenCalledWith('s1', a1.id, { url: 'https://a1.test' })
    expect(host.menuChanged).toHaveBeenCalled()
    expect(browsers.onScreen(asBrowser(a1))).toBe(true)
    expect(browsers.onScreen(asBrowser(a2))).toBe(false)
    expect(browsers.pageOnScreen()).toBe(true)
  })

  it('a shown browser is not on screen while another session (or none) is', () => {
    const { browsers, a1, asBrowser, setActive } = setup()
    browsers.show(a1.id)
    setActive('s2')
    expect(browsers.onScreen(asBrowser(a1))).toBe(false)
    expect(browsers.pageOnScreen()).toBe(false)
    setActive(null)
    expect(browsers.pageOnScreen()).toBe(false)
  })

  it('shownIn gives the browser a session shows while that session is on screen, never another session\'s', () => {
    const { browsers, a1, setActive } = setup()
    expect(browsers.shownIn('s1')).toBeUndefined()
    browsers.show(a1.id)
    expect(browsers.shownIn('s1')).toBe(a1)
    expect(browsers.shownIn('s2')).toBeUndefined()
    setActive('s2')
    expect(browsers.shownIn('s1')).toBeUndefined()
    setActive('s1')
    browsers.show(null)
    expect(browsers.shownIn('s1')).toBeUndefined()
  })

  it('show(null) or an unknown id shows none and only lays the views out', () => {
    const { browsers, host, win, a1 } = setup()
    browsers.show(a1.id)
    browsers.show(null)
    expect(browsers.pageOnScreen()).toBe(false)
    browsers.show('gone' as BrowserId)
    expect(browsers.pageOnScreen()).toBe(false)
    expect(host.emitState).toHaveBeenCalledTimes(1)
    expect(win.contentView.addChildView).toHaveBeenCalledTimes(1)
    expect(host.menuChanged).toHaveBeenCalledTimes(3)
  })

  it('lays every tab out: hidden with no bounds or no session on screen, shown with bounds', () => {
    const { browsers, a1, b1, setActive } = setup()
    browsers.views.setBounds({ x: 10, y: 20, width: 300, height: 200 })
    expect(a1.tab.view.setVisible).toHaveBeenLastCalledWith(true)
    expect(b1.tab.view.setBounds).toHaveBeenLastCalledWith({ x: 10, y: 20, width: 300, height: 200 })
    setActive(null)
    browsers.views.layout()
    expect(a1.tab.view.setVisible).toHaveBeenLastCalledWith(false)
  })

  it('only the shown browser of the session on screen shows its DevTools', () => {
    const { browsers, a1, a2 } = setup()
    browsers.views.setBounds({ x: 0, y: 0, width: 300, height: 200 })
    browsers.views.setDevtoolsBounds({ x: 0, y: 200, width: 300, height: 100 })
    browsers.show(a2.id)
    expect(a2.tab.devtoolsView.setVisible).toHaveBeenLastCalledWith(true)
    expect(a1.tab.devtoolsView.setVisible).toHaveBeenLastCalledWith(false)
  })

  it('a reloaded interface starts with no view over it, nor over a session opened next, until its panel places one', () => {
    const { browsers, host, a1, a2, b1, asBrowser, setActive } = setup()
    const rect = { x: 10, y: 20, width: 300, height: 200 }
    const visible = () => [a1, a2, b1].flatMap((b) => [b.tab.view, b.tab.devtoolsView]).filter((v) => v.setVisible.mock.lastCall?.[0])
    browsers.views.setBounds(rect)
    browsers.views.setDevtoolsBounds(rect)
    browsers.show(a1.id)
    browsers.setFullScreen(true)
    expect(visible()).toContain(a1.tab.view)
    expect(visible()).toContain(a1.tab.devtoolsView)
    // An overlay hid the page as the interface reloaded.
    browsers.views.setHidden(true)
    host.menuChanged.mockClear()

    browsers.reset()
    expect(visible()).toEqual([])
    expect(browsers.fullScreen).toBe(false)
    expect(browsers.onScreen(asBrowser(a1))).toBe(false)
    expect(host.menuChanged).toHaveBeenCalled()

    setActive('s2')
    browsers.views.layout()
    expect(visible()).toEqual([])

    setActive('s1')
    browsers.show(a1.id)
    expect(visible()).toEqual([])
    browsers.views.setBounds(rect)
    expect(visible()).toContain(a1.tab.view)
    // Its DevTools wait for their own bounds.
    expect(visible()).not.toContain(a1.tab.devtoolsView)
  })

  it('zooms the focused page, else its DevTools, else reports that no page has focus', () => {
    const { browsers, a2, b1 } = setup()
    expect(browsers.zoomFocused('in')).toBe(false)
    electron.focused = b1.tab.view.webContents
    expect(browsers.zoomFocused('in')).toBe(true)
    expect(b1.tab.zoom).toHaveBeenCalledWith('in')
    electron.focused = a2.tab.devtoolsView.webContents
    expect(browsers.zoomFocused('in')).toBe(true)
    expect(browsers.zoomFocused('in')).toBe(true)
    expect(a2.tab.devtoolsView.webContents.zoom).toBe(1)
    expect(browsers.zoomFocused('out')).toBe(true)
    expect(a2.tab.devtoolsView.webContents.zoom).toBe(0.5)
    expect(browsers.zoomFocused('reset')).toBe(true)
    expect(a2.tab.devtoolsView.webContents.zoom).toBe(0)
    electron.focused = contents('the app')
    expect(browsers.zoomFocused('in')).toBe(false)
  })

  it('a deleted identity closes its browsers in every session and drops its sign-ins and history', () => {
    const { browsers, sessions } = setup()
    browsers.identitiesChanged({ browserIdentities: [{ id: 'admin', name: 'Admin', createdAt: 0 }], projects: {} })
    expect(sessions[0].browsers.closeOrphans).not.toHaveBeenCalled()
    browsers.identitiesChanged({ browserIdentities: [], projects: {} })
    for (const s of sessions) expect(s.browsers.closeOrphans).toHaveBeenCalledWith(new Set())
    expect(sessions.map((s) => s.list.map((b) => b.id))).toEqual([['a1'], []])
    expect(electron.cleared).toEqual(['persist:renshi-identity-admin'])
    expect(history.dropped).toEqual(['admin'])
    // Known once: the next change does not delete it again.
    browsers.identitiesChanged({ browserIdentities: [], projects: {} })
    expect(history.dropped).toEqual(['admin'])
  })

  it('clearing an identity clears its partition, then reloads its open browsers in every session', async () => {
    const { browsers, a1, a2, b1 } = setup()
    await browsers.clearIdentity('admin')
    expect(electron.cleared).toEqual(['persist:renshi-identity-admin'])
    expect(a2.tab.reload).toHaveBeenCalled()
    expect(b1.tab.reload).toHaveBeenCalled()
    expect(a1.tab.reload).not.toHaveBeenCalled()
  })

  it('closes an extension’s popup once its tab’s page leaves the screen: another browser, no session, the views hidden', () => {
    let popupTab: unknown = null
    const runtime = { popupTab: () => popupTab, closePopup: vi.fn(() => void (popupTab = null)) }
    const { browsers, a1, a2, setActive } = setup({ runtime, settingsChanged: vi.fn(), identitiesGone: vi.fn() })
    browsers.views.setBounds({ x: 0, y: 0, width: 300, height: 200 })
    browsers.show(a2.id)
    popupTab = a2.tab.view.webContents
    browsers.views.layout()
    expect(runtime.closePopup).not.toHaveBeenCalled()
    browsers.show(a1.id)
    expect(runtime.closePopup).toHaveBeenCalledOnce()

    for (const leave of [() => setActive(null), () => browsers.views.setHidden(true)]) {
      runtime.closePopup.mockClear()
      setActive('s1')
      browsers.views.setHidden(false)
      browsers.show(a2.id)
      popupTab = a2.tab.view.webContents
      leave()
      browsers.views.layout()
      expect(runtime.closePopup).toHaveBeenCalled()
    }
  })
})
