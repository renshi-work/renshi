import { describe, expect, it } from 'vitest'
import { documentMediaSrc, fileView } from './views'

describe('fileView', () => {
  it('goes by the extension, then the MIME type', () => {
    expect(['a.md', 'a.MARKDOWN', 'a.csv', 'a.tsv', 'a.ts', 'Makefile', '.env', 'a.png', 'a.pdf', 'a.mp4', 'a.wav'].map((n) => fileView(n))).toEqual([
      'markdown', 'markdown', 'csv', 'csv', 'text', 'text', 'text', 'image', 'pdf', 'video', 'audio'
    ])
    expect(fileView('export', 'application/pdf')).toBe('pdf')
    expect(fileView('export', 'text/csv')).toBe('csv')
    expect(fileView('report.pdf', 'application/octet-stream')).toBe('pdf')
  })

  it('never renders SVG or HTML, nor what the window does not play', () => {
    expect(['a.svg', 'a.html', 'a.mov', 'a.avif'].map((n) => fileView(n, 'image/svg+xml'))).toEqual(['text', 'text', 'text', 'text'])
  })
})

it('documentMediaSrc asks for paths inside the folder only', () => {
  const url = (path: string) => `local:${path}`
  expect(documentMediaSrc('docs/page.md', '../img/a.png?v=1', url)).toBe('local:img/a.png')
  for (const src of ['https://x.test/a.png', '//x.test/a.png', '/etc/a.png', '../../a.png', 'file:a.png', '..%2f..%2fa.png']) expect(documentMediaSrc('docs/page.md', src, url), src).toBe('')
})
