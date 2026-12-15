import { describe, expect, it } from 'vitest'
import type { BrowserId, ChatId } from '../../../shared/core/ids'
import type { BrowserState, SessionBrowser } from '../shared'
import { inIdentityOrder, type BrowserChat, type WorkspaceBrowser } from './browsers'
import { type WaitingOn, browserCommandEffect, escapeLeavesFullScreen, browserFindEffect, browserRequestEffect, browserWaiting, pickBrowser } from './strip'

const id = (s: string) => s as BrowserId
const chatId = (s: string) => s as ChatId
const chat = (s: string): BrowserChat => ({ id: chatId(s), slot: 1, name: s })

const state = (patch: Partial<BrowserState> = {}): BrowserState => ({
  tabs: [
    { id: 't1', url: 'https://a.test', title: 'A', loading: false },
    { id: 't2', url: 'https://b.test', title: 'B', loading: false },
    { id: 't3', url: 'https://c.test', title: 'C', loading: false }
  ],
  activeTab: 't1',
  url: 'https://a.test',
  title: 'A',
  loading: false,
  canGoBack: false,
  canGoForward: false,
  viewport: 'fit',
  ...patch
} as BrowserState)

const browser = (name: string, patch: Partial<WorkspaceBrowser> = {}): WorkspaceBrowser => ({
  id: id(name),
  name,
  label: name,
  groupName: 'Private',
  kind: 'private',
  meta: { id: id(name), kind: 'private', ordinal: 1, openedBy: 'user' } as SessionBrowser,
  state: state(),
  ...patch
})

describe('pickBrowser', () => {
  const a = browser('a')
  const b = browser('b', { driver: chat('c2') })
  const c = browser('c')

  it('takes the one looked at last', () => {
    expect(pickBrowser([a, b, c], id('c'), chatId('c2'))).toBe(c)
  })

  it('else one the active chat drives, else the first', () => {
    expect(pickBrowser([a, b, c], id('gone'), chatId('c2'))).toBe(b)
    expect(pickBrowser([a, b, c], undefined, chatId('c9'))).toBe(a)
    expect(pickBrowser([], undefined, chatId('c9'))).toBeUndefined()
  })
})

describe('browserWaiting', () => {
  const ask: WaitingOn = {}
  it('is the driver waiting on an approval, unless it is a bypass chat', () => {
    expect(browserWaiting({ driver: { permissionMode: 'ask' } }, [ask])).toBe(true)
    expect(browserWaiting({ driver: { permissionMode: 'bypass' } }, [ask])).toBe(false)
    expect(browserWaiting({ driver: { permissionMode: 'ask' } }, [])).toBe(false)
    expect(browserWaiting({}, [ask])).toBe(false)
  })

  it('counts questions and app keys in a bypass chat', () => {
    expect(browserWaiting({ driver: { permissionMode: 'bypass' } }, [{ ...ask, questions: [] }])).toBe(true)
    expect(browserWaiting({ driver: { permissionMode: 'bypass' } }, [{ ...ask, appKey: {} }])).toBe(true)
  })
})

describe('browserCommandEffect', () => {
  const shown = { id: id('a'), state: state({ devtools: true }) }
  const picked = { id: id('b'), state: state() }

  it('opens a private browser when there is none, for Open browser, New tab and DevTools only', () => {
    const none = { shown: null, picked: undefined }
    expect(browserCommandEffect({ type: 'show-browser' }, none)).toEqual([{ type: 'open-private' }])
    expect(browserCommandEffect({ type: 'new-browser-tab' }, none)).toEqual([{ type: 'open-private', then: 'focus-address' }])
    expect(browserCommandEffect({ type: 'toggle-devtools' }, none)).toEqual([{ type: 'open-private', then: 'devtools' }])
    expect(browserCommandEffect({ type: 'close-browser-tab' }, none)).toEqual([])
    expect(browserCommandEffect({ type: 'print-page' }, none)).toEqual([])
  })

  it('shows the picked browser (its pill, the workspace with it) for Open browser, New tab and DevTools', () => {
    const show = [{ type: 'show', id: id('b') }]
    expect(browserCommandEffect({ type: 'show-browser' }, { shown: null, picked })).toEqual(show)
    expect(browserCommandEffect({ type: 'new-browser-tab' }, { shown: null, picked })).toEqual([...show, { type: 'new-tab', id: id('b'), focus: true }])
    // From another tab, DevTools open rather than closing them out of sight.
    expect(browserCommandEffect({ type: 'toggle-devtools' }, { shown: null, picked: { ...picked, state: state({ devtools: true }) } })).toEqual([
      ...show,
      { type: 'devtools', id: id('b'), open: true }
    ])
  })

  it('toggles DevTools of the browser on screen', () => {
    expect(browserCommandEffect({ type: 'toggle-devtools' }, { shown, picked })).toEqual([
      { type: 'show', id: id('a') },
      { type: 'devtools', id: id('a'), open: false }
    ])
  })

  it('acts only on the browser on screen for ⌘W, ⌘P, ⌘Y, ⌘L, ⌘D and ⌥⌘←/→', () => {
    for (const type of ['close-browser-tab', 'print-page', 'browser-history', 'focus-address', 'bookmark-page'] as const) {
      expect(browserCommandEffect({ type }, { shown: null, picked })).toEqual([])
    }
    expect(browserCommandEffect({ type: 'cycle-browser-tab', offset: 1 }, { shown: null, picked })).toEqual([])
    expect(browserCommandEffect({ type: 'close-browser-tab' }, { shown, picked })).toEqual([{ type: 'close-tab', id: id('a'), tab: 't1' }])
    expect(browserCommandEffect({ type: 'print-page' }, { shown, picked })).toEqual([{ type: 'print', id: id('a') }])
    expect(browserCommandEffect({ type: 'browser-history' }, { shown, picked })).toEqual([{ type: 'history', id: id('a') }])
    expect(browserCommandEffect({ type: 'focus-address' }, { shown, picked })).toEqual([{ type: 'focus-address' }])
    expect(browserCommandEffect({ type: 'bookmark-page' }, { shown, picked })).toEqual([{ type: 'bookmark', id: id('a') }])
  })

  it('does not print, bookmark or close a tab without a page', () => {
    const blank = { id: id('a'), state: state({ url: '', activeTab: null }) }
    expect(browserCommandEffect({ type: 'print-page' }, { shown: blank, picked })).toEqual([])
    expect(browserCommandEffect({ type: 'bookmark-page' }, { shown: blank, picked })).toEqual([])
    expect(browserCommandEffect({ type: 'close-browser-tab' }, { shown: blank, picked })).toEqual([])
  })

  it('cycles the page tabs, wrapping round, only with two or more', () => {
    expect(browserCommandEffect({ type: 'cycle-browser-tab', offset: -1 }, { shown, picked })).toEqual([{ type: 'select-tab', id: id('a'), tab: 't3' }])
    expect(browserCommandEffect({ type: 'cycle-browser-tab', offset: 1 }, { shown, picked })).toEqual([{ type: 'select-tab', id: id('a'), tab: 't2' }])
    const one = { id: id('a'), state: state({ tabs: state().tabs.slice(0, 1) }) }
    expect(browserCommandEffect({ type: 'cycle-browser-tab', offset: 1 }, { shown: one, picked })).toEqual([])
  })
})

describe('browser full screen', () => {
  const shown = { id: id('a'), state: state() }
  const picked = { id: id('b'), state: state() }

  it('from the menu: the browser on screen only', () => {
    expect(browserCommandEffect({ type: 'browser-full-screen' }, { shown, picked })).toEqual([{ type: 'full-screen', id: id('a') }])
    expect(browserCommandEffect({ type: 'browser-full-screen' }, { shown: null, picked })).toEqual([])
    expect(browserCommandEffect({ type: 'browser-full-screen' }, { shown: null, picked: undefined })).toEqual([])
  })

  it('from the palette: the browser on screen, else the one looked at last, shown first; none without a browser', () => {
    expect(browserRequestEffect({ kind: 'browser-full-screen' }, { shown, picked })).toEqual([
      { type: 'show', id: id('a') },
      { type: 'full-screen', id: id('a') }
    ])
    expect(browserRequestEffect({ kind: 'browser-full-screen' }, { shown: null, picked })).toEqual([
      { type: 'show', id: id('b') },
      { type: 'full-screen', id: id('b') }
    ])
    expect(browserRequestEffect({ kind: 'browser-full-screen' }, { shown: null, picked: undefined })).toEqual([])
  })
})

describe('escapeLeavesFullScreen', () => {
  const rest = { defaultPrevented: false, overlay: false, textField: false, picking: false, shot: false, history: false }
  it('leaves when nothing else wants Esc', () => expect(escapeLeavesFullScreen(rest)).toBe(true))
  it('stays for anything that takes Esc first', () => {
    for (const key of ['defaultPrevented', 'overlay', 'textField', 'picking', 'shot', 'history'] as const) {
      expect(escapeLeavesFullScreen({ ...rest, [key]: true })).toBe(false)
    }
  })
})

describe('browserRequestEffect', () => {
  const shown = { id: id('a'), state: state() }
  const picked = { id: id('b'), state: state() }

  it('shows the browser asked for, with a new tab on a link’s URL', () => {
    expect(browserRequestEffect({ kind: 'show-browser', id: id('c') }, { shown, picked })).toEqual([{ type: 'show', id: id('c') }])
    expect(browserRequestEffect({ kind: 'show-browser', id: id('c'), url: 'https://x.test' }, { shown: null, picked: undefined })).toEqual([
      { type: 'show', id: id('c') },
      { type: 'new-tab', id: id('c'), url: 'https://x.test' }
    ])
  })

  it('acts on the browser on screen, else the one looked at last, which it shows', () => {
    expect(browserRequestEffect({ kind: 'find-in-page' }, { shown, picked })).toEqual([{ type: 'show', id: id('a') }, { type: 'find', id: id('a') }])
    const show = [{ type: 'show', id: id('b') }]
    expect(browserRequestEffect({ kind: 'find-in-page' }, { shown: null, picked })).toEqual([...show, { type: 'find', id: id('b') }])
    expect(browserRequestEffect({ kind: 'print-page' }, { shown: null, picked })).toEqual([...show, { type: 'print', id: id('b') }])
    expect(browserRequestEffect({ kind: 'browser-history' }, { shown: null, picked })).toEqual([...show, { type: 'history', id: id('b') }])
    expect(browserRequestEffect({ kind: 'bookmark-page' }, { shown: null, picked })).toEqual([...show, { type: 'bookmark', id: id('b') }])
    expect(browserRequestEffect({ kind: 'browser-tool', tool: 'record' }, { shown: null, picked })).toEqual([...show, { type: 'tool', id: id('b'), tool: 'record' }])
    expect(browserRequestEffect({ kind: 'reload-browser' }, { shown: null, picked })).toEqual([...show, { type: 'reload', id: id('b') }])
  })

  it('bookmarks only a page', () => {
    const blank = { id: id('b'), state: state({ url: '' }) }
    expect(browserRequestEffect({ kind: 'bookmark-page' }, { shown: null, picked: blank })).toEqual([{ type: 'show', id: id('b') }])
  })

  it('does nothing without a browser', () => {
    for (const request of [{ kind: 'reload-browser' }, { kind: 'find-in-page' }, { kind: 'print-page' }, { kind: 'browser-tool', tool: 'comment' }] as const) {
      expect(browserRequestEffect(request, { shown: null, picked: undefined })).toEqual([])
    }
  })
})

describe('browserFindEffect', () => {
  it('opens find, or steps through the search the page has', () => {
    const shown = { id: id('a'), state: state() }
    expect(browserFindEffect({ type: 'find' }, shown)).toEqual([{ type: 'find', id: id('a') }])
    expect(browserFindEffect({ type: 'find-step', offset: 1 }, shown)).toEqual([{ type: 'find', id: id('a') }])
    const searching = { id: id('a'), state: state({ find: { query: 'cart', active: 1, matches: 3 } }) }
    expect(browserFindEffect({ type: 'find-step', offset: -1 }, searching)).toEqual([{ type: 'find-step', id: id('a'), query: 'cart', step: 'previous' }])
    expect(browserFindEffect({ type: 'find-use-selection' }, searching)).toEqual([])
    expect(browserFindEffect({ type: 'find' }, null)).toEqual([])
  })
})

describe('inIdentityOrder', () => {
  const on = (name: string, identity?: string) =>
    browser(name, identity ? { kind: 'identity', meta: { id: id(name), kind: 'identity', identity, ordinal: 1, openedBy: 'user' } as SessionBrowser } : {})
  it("puts the project's identities first in its order, then the others, Private last, keeping opening order within one", () => {
    const settings = { projects: { '/p': { browserIdentities: [{ identity: 'admin' }] } }, browserIdentities: [{ id: 'shop' }, { id: 'admin' }] } as never
    const list = [on('p1'), on('s1', 'shop'), on('a1', 'admin'), on('p2'), on('a2', 'admin'), on('x1', 'gone')]
    expect(inIdentityOrder(list, settings, '/p').map((b) => b.id)).toEqual(['a1', 'a2', 's1', 'x1', 'p1', 'p2'])
  })
})
