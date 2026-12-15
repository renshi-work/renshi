import '@/test-window-api'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { AppLinksContext, type AppLinks } from '@/lib/app-links'

const useFavicon = vi.fn(() => null)
vi.mock('./use-favicon', () => ({ useFavicon }))
vi.mock('@/hooks/use-overlay-open', () => ({ useOverlayHold: () => undefined }))

const { ChatLink } = await import('./ChatLink')
const ISSUE = 'https://linear.app/acme/issue/ENG-12'
const links: AppLinks = {
  targets: (href) => (href === ISSUE ? [{ id: 'l1', app: 'Linear', icon: createElement('img', { src: 'logo.svg' }), open: () => undefined }] : [])
}
const render = (href: string, value: AppLinks | null) =>
  renderToStaticMarkup(createElement(AppLinksContext.Provider, { value }, createElement(ChatLink, { href, author: 'user', children: 'ENG-12' })))

describe('ChatLink: the icon', () => {
  beforeEach(() => useFavicon.mockClear())

  it("is the app's logo on a link an app knows, its site never asked", () => {
    const html = render(ISSUE, links)
    expect(html).toContain('src="logo.svg"')
    expect(html).not.toContain('lucide-globe')
    expect(useFavicon).not.toHaveBeenCalled()
  })

  it("is the site's on any other, and where no app is given", () => {
    expect(render('https://linear.app/acme/inbox', links)).toContain('lucide-globe')
    expect(render(ISSUE, null)).toContain('lucide-globe')
    expect(useFavicon).toHaveBeenCalledTimes(2)
  })
})
