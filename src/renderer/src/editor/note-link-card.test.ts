import '@/test-window-api'
import { createElement, type ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { AppLinksContext, type AppLinks, type AppLinkTarget } from '@/lib/app-links'
import { LinkBrowsersContext, type LinkBrowsers, type LinkBrowserTarget } from '@/lib/link-browsers'

/** The real NoteLinkCard on a page of one link. Its effects, where it listens, run as it renders: there is no DOM here. */
const mocks = vi.hoisted(() => ({ openExternal: vi.fn(() => Promise.resolve()), cardLink: null as unknown, card: vi.fn(), setLinkApps: vi.fn() }))
vi.mock('react', async (original) => ({ ...(await original<object>()), useEffect: (effect: () => void) => void effect() }))
vi.mock('@/lib/clients', async (original) => ({ ...(await original<object>()), systemClient: { openExternal: mocks.openExternal } }))
vi.mock('../../../features/links/renderer', async (original) => ({
  ...(await original<object>()),
  useLinkCard: () => ({ link: mocks.cardLink, close: vi.fn(), rest: vi.fn(), leave: vi.fn(), keepOpen: vi.fn(), openMenu: vi.fn() }),
  LinkCardPopover: (props: { apps: AppLinkTarget[]; children: ReactNode }) => (mocks.card(props.apps), null)
}))
vi.mock('./note-links', () => ({ setLinkApps: mocks.setLinkApps, linkAt: vi.fn(), linkFrom: () => ({ from: 1, to: 14, href: ISSUE, words: 'Fix the login' }) }))

const ISSUE = 'https://linear.app/acme/issue/ENG-12'
class FakeElement {
  classList = { contains: () => false }
  closest = () => this
  getBoundingClientRect = () => ({ x: 0, y: 0, width: 0, height: 0 })
}
vi.stubGlobal('Element', FakeElement)
vi.stubGlobal('HTMLMediaElement', class {})

const { NoteLinkCard } = await import('./NoteLinkCard')
vi.stubGlobal('document', { getSelection: () => null })

const openApp = vi.fn()
const atHand = vi.fn()
const onWork = vi.fn()
const work: LinkBrowserTarget = { id: 'work', name: 'Work', icon: null, open: onWork }
const linear: AppLinkTarget = { id: 'l1', app: 'Linear', icon: null, open: openApp }
const apps: AppLinks = { targets: (href) => (href === ISSUE ? [linear] : []) }

function page({ value = apps, commented = false, chosen = null }: { value?: AppLinks | null; commented?: boolean; chosen?: LinkBrowserTarget | null } = {}) {
  const listeners = new Map<string, (e: object) => void>()
  const dom = { addEventListener: (type: string, listener: (e: object) => void) => listeners.set(type, listener), removeEventListener: () => undefined }
  const editor = { view: { dom, state: {}, posAtDOM: () => 1 }, on: () => undefined, off: () => undefined }
  const card = createElement(NoteLinkCard, { editor: editor as never, editable: true, claimsClick: () => commented })
  const browsers: LinkBrowsers = { renshi: { chosen, all: [work], open: atHand }, onSettings: () => undefined }
  renderToStaticMarkup(createElement(AppLinksContext.Provider, { value }, createElement(LinkBrowsersContext.Provider, { value: browsers }, card)))
  return { view: editor.view, click: (keys: object = {}) => listeners.get('click')!({ target: new FakeElement(), detail: 1, button: 0, clientX: 0, clientY: 0, preventDefault: () => undefined, ...keys }) }
}
const opened = () => ({ app: openApp.mock.calls, renshi: atHand.mock.calls, browser: mocks.openExternal.mock.calls })

describe('a click on a link of a document or the notes', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.cardLink = null
  })

  it('opens the installed app that knows it', () => {
    page().click()
    expect(opened()).toEqual({ app: [['Fix the login']], renshi: [], browser: [] })
  })

  it('opens the default browser without one', () => {
    page({ value: null }).click()
    expect(opened()).toEqual({ app: [], renshi: [], browser: [[ISSUE]] })
  })

  it.each([{ ctrlKey: true }, { metaKey: true }])("opens Renshi's browser with %o, over the app and the comment", (keys) => {
    page({ commented: true }).click(keys)
    expect(opened()).toEqual({ app: [], renshi: [[ISSUE]], browser: [] })
  })

  it('follows the setting: a click opens the identity, ⌘-click the main browser', () => {
    page({ value: null, chosen: work }).click()
    expect(onWork.mock.calls).toEqual([[ISSUE]])
    expect(opened()).toEqual({ app: [], renshi: [], browser: [] })
    page({ value: null, chosen: work }).click({ metaKey: true })
    expect(opened()).toEqual({ app: [], renshi: [], browser: [[ISSUE]] })
    expect(onWork).toHaveBeenCalledTimes(1)
  })

  it("is the comment's on commented words", () => {
    page({ commented: true }).click()
    expect(opened()).toEqual({ app: [], renshi: [], browser: [] })
  })

  it('gives the apps to the editor, for the icons of its links', () => {
    const { view } = page()
    expect(mocks.setLinkApps).toHaveBeenCalledWith(view, apps)
  })

  it('gives its card the same apps', () => {
    mocks.cardLink = { element: new FakeElement(), href: ISSUE, words: 'Fix the login' }
    page()
    expect(mocks.card).toHaveBeenCalledWith([linear])
  })
})
