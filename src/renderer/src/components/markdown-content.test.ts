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

describe('MarkdownContent: routine links', () => {
  const RoutineLink = ({ id, look = 'card', children }: { id: string; look?: string; children: ReactNode }) => createElement('i', { id, className: look }, children)
  const chat = (text: string) => renderToStaticMarkup(createElement(MarkdownContent, { text, RoutineLink }))
  const link = (id: string) => `[Tests ${id}](renshi://routine/${id})`

  it('alone in a paragraph, a card; in a sentence, a chip', () => {
    expect(chat(`Done.\n\n${link('a')}`)).toContain('<p>Done.</p>\n<i id="a" class="card">Tests a</i>')
    expect(chat(`**${link('a')}**`)).toContain('<i id="a" class="card">Tests a</i>')
    expect(chat(`I paused ${link('a')} for now.`)).toContain('<p>I paused <i id="a" class="chip">Tests a</i> for now.</p>')
  })

  it('a list of nothing but routines is one block of rows, as are links on lines of one paragraph', () => {
    const rows = '<i id="a" class="row">Tests a</i><i id="b" class="row">Tests b</i>'
    for (const text of [`- ${link('a')}\n- ${link('b')}`, `1. ${link('a')}\n\n2. ${link('b')}`, `${link('a')}\n${link('b')}`]) {
      const html = chat(text)
      expect(html).toContain(rows)
      expect(html).not.toMatch(/<[uo]l|<p>/)
    }
  })

  it('a mixed list stays a list', () => {
    const html = chat(`- ${link('a')}\n- ${link('b')}, paused`)
    expect(html).toContain('<li><i id="a" class="card">Tests a</i></li>')
    expect(html).toContain('<li><i id="b" class="chip">Tests b</i>, paused</li>')
  })

  it("where routines are not shown, the link's words, never a link out", () => {
    expect(render(`See ${link('a')}`)).toContain('<p>See Tests a</p>')
  })
})
