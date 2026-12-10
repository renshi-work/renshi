import '@/test-window-api'
import { createElement, type ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'

// The link (its card, favicon and clients) and the settings chip are not what is tested: plain stand-ins.
vi.mock('../../../features/links/renderer', () => ({
  ChatLink: ({ href, children, author }: { href?: string; children: ReactNode; author: string }) => createElement('a', { href, 'data-author': author }, children)
}))
vi.mock('@/settings/SettingsLinkChip', () => ({ SettingsLinkChip: ({ children }: { children: ReactNode }) => createElement('span', null, children) }))

const { MarkdownContent } = await import('./MarkdownContent')
const render = (text: string, images?: boolean) => renderToStaticMarkup(createElement(MarkdownContent, { text, images }))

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
