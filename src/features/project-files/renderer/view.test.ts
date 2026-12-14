import { describe, expect, it } from 'vitest'
import { HIGHLIGHT_LIMIT } from '@/components/CodeLines'
import { canRenderMarkdown, markdownPage } from './view'

const text = (size: number) => ({ kind: 'text' as const, text: '', size })

describe('canRenderMarkdown', () => {
  it('renders Markdown files, whatever the case of their extension', () => {
    for (const path of ['README.md', 'docs/guide.markdown', 'NOTES.MD']) expect(canRenderMarkdown(path, text(10))).toBe(true)
  })

  it('leaves other files as source', () => {
    for (const path of ['notes.txt', 'package.json', 'md', 'README.md.bak']) expect(canRenderMarkdown(path, text(10))).toBe(false)
  })

  it('renders up to the highlighting limit, not over it', () => {
    expect(canRenderMarkdown('a.md', text(HIGHLIGHT_LIMIT))).toBe(true)
    expect(canRenderMarkdown('a.md', text(HIGHLIGHT_LIMIT + 1))).toBe(false)
  })

  it('needs text', () => {
    expect(canRenderMarkdown('a.md', { kind: 'binary', size: 10 })).toBe(false)
    expect(canRenderMarkdown('a.md', { kind: 'too-large', size: 2_000_000 })).toBe(false)
  })
})

describe('markdownPage', () => {
  it('leaves a page without front matter as it is', () => {
    expect(markdownPage('# Title\n\nText')).toBe('# Title\n\nText')
    expect(markdownPage('')).toBe('')
  })

  it('turns front matter into a yaml block', () => {
    expect(markdownPage('---\nname: x\n---\n# Title\n')).toBe('```yaml\nname: x\n```\n\n# Title\n')
  })

  it('reads CRLF front matter', () => {
    expect(markdownPage('---\r\nname: x\r\n---\r\n# Title')).toBe('```yaml\nname: x\n```\n\n# Title')
  })

  it('reads front matter that is the whole file', () => {
    expect(markdownPage('---\nname: x\n---')).toBe('```yaml\nname: x\n```\n\n')
  })

  it('leaves a rule further down alone', () => {
    const page = '# Title\n\n---\nname: x\n---\n'
    expect(markdownPage(page)).toBe(page)
  })

  it('fences past backticks inside the yaml', () => {
    expect(markdownPage('---\nrun: ````x````\n---\nBody')).toBe('`````yaml\nrun: ````x````\n`````\n\nBody')
  })
})
