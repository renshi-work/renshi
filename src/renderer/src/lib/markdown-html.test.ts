import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import Markdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { describe, expect, it } from 'vitest'
import { RAW_HTML_PLUGINS } from './markdown-html'

const render = (md: string) => renderToStaticMarkup(createElement(Markdown, { rehypePlugins: RAW_HTML_PLUGINS, remarkPlugins: [remarkGfm] }, md))

describe('RAW_HTML_PLUGINS', () => {
  it('drops scripts, event handlers, styles, iframes and comments', () => {
    const html = render(
      [
        '<script>alert(1)</script>',
        '',
        '<p onclick="steal()" style="color:red">Hello</p>',
        '',
        '<iframe src="https://evil.test"></iframe>',
        '',
        '<!-- a hidden note -->',
        '',
        '<a href="javascript:alert(1)">bad</a>'
      ].join('\n')
    )
    expect(html).not.toContain('<script')
    expect(html).not.toContain('alert(1)')
    expect(html).not.toContain('onclick')
    expect(html).not.toContain('style=')
    expect(html).not.toContain('<iframe')
    expect(html).not.toContain('hidden note')
    expect(html).not.toContain('javascript:')
    expect(html).toContain('Hello')
  })

  it("keeps a README's centred header, emphasis, links and headings", () => {
    const html = render('<p align="center"><strong>Renshi</strong> <a href="https://example.com">site</a></p>\n\n<h1>Title</h1>')
    expect(html).toContain('<p align="center">')
    expect(html).toContain('<strong>Renshi</strong>')
    expect(html).toContain('<a href="https://example.com">site</a>')
    expect(html).toContain('<h1>Title</h1>')
  })

  it("keeps a fenced block's language and Markdown around the HTML", () => {
    const html = render('# Heading\n\n```ts\nconst a = 1\n```\n\n| a | b |\n|---|---|\n| 1 | 2 |')
    expect(html).toContain('class="language-ts"')
    expect(html).toContain('<h1>Heading</h1>')
    expect(html).toContain('<table>')
  })
})
