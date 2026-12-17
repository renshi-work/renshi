import '@/test-window-api'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { AppLinksContext, type AppLinkTarget } from '@/lib/app-links'
import { LinkBrowsersContext, type LinkBrowsers, type LinkBrowserTarget } from '@/lib/link-browsers'

const openExternal = vi.hoisted(() => vi.fn(() => Promise.resolve()))
vi.mock('@/lib/clients', async (original) => ({ ...(await original<object>()), systemClient: { openExternal } }))

const { openLink, useOpenChatLink } = await import('./open-link')
const ISSUE = 'https://linear.app/acme/issue/ENG-12'
/** Where links went, in order. */
const went: string[] = []
const app = (id: string): AppLinkTarget => ({ id, app: 'Linear', icon: null, open: (name) => went.push(`app ${id}: ${name ?? '-'}`) })
const on = (name: string): LinkBrowserTarget => ({ id: name, name, icon: null, open: (href) => went.push(`${name}: ${href}`) })
const browsers = (chosen: LinkBrowserTarget | null): LinkBrowsers => ({
  renshi: { chosen, all: [on('Private'), on('Work')], open: (href) => went.push(`at hand: ${href}`) },
  onSettings: () => undefined
})
const NO_PROFILE: LinkBrowsers = { onSettings: () => undefined }

beforeEach(() => {
  went.length = 0
  openExternal.mockReset().mockImplementation(((href: string) => (went.push(`main: ${href}`), Promise.resolve())) as never)
})

describe('openLink: where a click goes', () => {
  // [links open in, an app knows the link, click, ⌘/Ctrl-click]
  it.each([
    ['the main browser', browsers(null), false, 'main', 'at hand'],
    ['the main browser', browsers(null), true, 'app l1', 'at hand'],
    ['Private', browsers(on('Private')), false, 'Private', 'main'],
    ['Private', browsers(on('Private')), true, 'app l1', 'main'],
    ['an identity', browsers(on('Work')), false, 'Work', 'main'],
    ['an identity', browsers(on('Work')), true, 'app l1', 'main'],
    ['nothing: a chat with No profile', NO_PROFILE, false, 'main', 'main'],
    ['nothing: a chat with No profile', NO_PROFILE, true, 'app l1', 'main'],
    ["nothing: an app's page, the Marketplace", null, false, 'main', 'main']
  ] as const)('links open in %s%#', (_, given, known, click, modified) => {
    const apps = known ? [app('l1'), app('l2')] : []
    const end = (place: string) => `${place}: ${place.startsWith('app') ? 'Fix the login' : ISSUE}`
    openLink(ISSUE, { words: 'Fix the login', apps, browsers: given })
    openLink(ISSUE, { words: 'Fix the login', apps, browsers: given, modified: true })
    expect(went).toEqual([end(click), end(modified)])
  })

  it.each([ISSUE, 'linear.app/acme/issue/ENG-12/', '', undefined])('gives an app no name when the words are its address or none (%s)', (words) => {
    openLink(ISSUE, { words, apps: [app('l1')], browsers: null })
    expect(went).toEqual(['app l1: -'])
  })
})

describe('useOpenChatLink: a link that is not a ChatLink (a page shown in the chat)', () => {
  function open(href: string, given: LinkBrowsers | null, known = false) {
    function Page() {
      useOpenChatLink()(href)
      return null
    }
    const page = createElement(LinkBrowsersContext.Provider, { value: given }, createElement(Page))
    renderToStaticMarkup(createElement(AppLinksContext.Provider, { value: { targets: () => (known ? [app('l1')] : []) } }, page))
  }

  it('goes where a plain click goes', () => {
    open(ISSUE, browsers(on('Work')))
    open(ISSUE, browsers(null))
    open(ISSUE, NO_PROFILE)
    open(ISSUE, browsers(on('Work')), true)
    expect(went).toEqual([`Work: ${ISSUE}`, `main: ${ISSUE}`, `main: ${ISSUE}`, 'app l1: -'])
  })

  it('opens nothing but web links', () => {
    for (const href of ['file:///etc/passwd', 'javascript:alert(1)', 'renshi://settings/app/browser', 'mailto:a@b.c', '']) open(href, browsers(on('Work')))
    expect(went).toEqual([])
  })
})
