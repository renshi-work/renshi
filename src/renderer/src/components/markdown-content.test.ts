import '@/test-window-api'
import { createElement, type ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'

// The link (its card, favicon and clients) and the settings chip are not what is tested: plain stand-ins.
// What each link was given as its children: ChatLink reads their text (its card leaves out a URL the words repeat).
const linkChildren: ReactNode[] = []
vi.mock('../../../features/links/renderer', () => ({
  ChatLink: ({ href, children, author }: { href?: string; children: ReactNode; author: string }) => {
    linkChildren.push(children)
    return createElement('a', { href, 'data-author': author }, children)
  }
}))
vi.mock('@/settings/SettingsLinkChip', () => ({ SettingsLinkChip: ({ children }: { children: ReactNode }) => createElement('span', null, children) }))

const { MarkdownContent } = await import('./MarkdownContent')
const render = (text: string, images?: boolean, html?: boolean) => renderToStaticMarkup(createElement(MarkdownContent, { text, images, html }))

describe('MarkdownContent: images', () => {
  it("an agent's image is a link to it, nothing fetched as the answer renders", () => {
    const html = render('See ![the chart](https://evil.test/?d=secret) here')
    expect(html).not.toContain('<img')
    expect(html).toContain('href="https://evil.test/?d=secret"')
    expect(html).toContain('data-author="agent"')
    expect(html).toContain('the chart')
  })

  it('without alt text, the link reads the address', () => {
    expect(render('![](https://evil.test/x.png)')).toContain('>https://evil.test/x.png</a>')
  })

  it('callers that render their own authors\' text (apps, a README) keep images', () => {
    const html = render('![logo](https://example.com/logo.png)', true)
    expect(html).toContain('<img')
    expect(html).toContain('src="https://example.com/logo.png"')
  })
})

describe('MarkdownContent: raw HTML', () => {
  it("an agent's raw HTML stays text", () => {
    const html = render('<p align="center"><b>Hi</b></p>')
    expect(html).not.toContain('<b>')
    expect(html).toContain('&lt;b&gt;')
  })

  it('with `html`, a sanitised subset renders and an <img> is still only a link', () => {
    const html = render('<p align="center"><b>Hi</b><img src="https://evil.test/x.png" alt="badge"><script>x()</script></p>', false, true)
    expect(html).toContain('<p align="center">')
    expect(html).toContain('<b>Hi</b>')
    expect(html).not.toContain('<img')
    expect(html).not.toContain('<script')
    expect(html).toContain('href="https://evil.test/x.png"')
    expect(html).toContain('badge')
  })
})

describe('MarkdownContent: an image inside a link', () => {
  const links = (html: string) => html.match(/<a /g)?.length ?? 0

  it('a linked badge in raw HTML is one link, to its destination', () => {
    const html = render('<a href="https://a.test"><img src="https://b.test/x.svg" alt="CI"></a>', false, true)
    expect(links(html)).toBe(1)
    expect(html).toContain('href="https://a.test"')
    expect(html).not.toContain('b.test')
    expect(html).toContain('CI')
  })

  it('a linked image in Markdown is one link, to its destination', () => {
    const html = render('[![CI](https://b.test/x.svg)](https://a.test)')
    expect(links(html)).toBe(1)
    expect(html).toContain('href="https://a.test"')
    expect(html).toContain('CI')
  })

  it('an image outside a link is still a link to it', () => {
    expect(render('![CI](https://b.test/x.svg)')).toContain('href="https://b.test/x.svg"')
  })
})

describe('MarkdownContent: what a link is given', () => {
  it('a bare URL and a labelled link reach the link as plain text', () => {
    linkChildren.length = 0
    render('<https://a.test> and [site](https://a.test)')
    expect(linkChildren).toEqual(['https://a.test', 'site'])
  })

  it('an image inside a settings link is no web link of its own', () => {
    linkChildren.length = 0
    const html = render('[![CI](https://b.test/x.svg)](renshi://settings/app/browser)')
    expect(linkChildren).toEqual([])
    expect(html).not.toContain('href="https://b.test/x.svg"')
    expect(html).toContain('CI')
  })
})
