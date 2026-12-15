import { describe, expect, it } from 'vitest'
import { agentArtifactFileUrl } from '@/lib/artifacts'
import { documentMediaSrc } from './views'

/** The gate as the Artifacts tab uses it. */
const artifactMediaSrc = (session: string, artifact: string, file: string, src: string) => documentMediaSrc(file, src, (path) => agentArtifactFileUrl(session, artifact, path))

const url = (artifact: string, path: string) => `renshi-artifact://agent/s1/${artifact}/${path}`

describe('documentMediaSrc', () => {
  it('finds an image next to a file of a folder artifact', () => {
    expect(artifactMediaSrc('s1', 'tour', 'README.md', 'images/01-login.png')).toBe(url('tour', 'images/01-login.png'))
    expect(artifactMediaSrc('s1', 'tour', 'docs/page.md', './shot.png')).toBe(url('tour', 'docs/shot.png'))
    expect(artifactMediaSrc('s1', 'tour', 'docs/page.md', '../images/a.png?v=2')).toBe(url('tour', 'images/a.png'))
  })

  it('finds an image beside a top-level document, in the artifacts folder', () => {
    expect(artifactMediaSrc('s1', 'doc', '', 'tour/images/a.png')).toBe(url('doc', 'tour/images/a.png'))
  })

  it('reads percent-encoded names once', () => {
    expect(artifactMediaSrc('s1', 'tour', 'README.md', 'my%20shot.png')).toBe(url('tour', 'my%20shot.png'))
  })

  it('keeps an image written into the file', () => {
    expect(artifactMediaSrc('s1', 'tour', 'README.md', 'data:image/png;base64,AAAA')).toBe('data:image/png;base64,AAAA')
  })

  it.each([
    'https://example.com/a.png',
    'HTTPS://example.com/a.png',
    'http://example.com/a.png',
    ' https://example.com/a.png',
    '\n\thttps://example.com/a.png',
    'https:a.png',
    '//example.com/a.png',
    '\\\\example.com\\a.png',
    '/\\example.com/a.png',
    'blob:https://example.com/1',
    'file:///etc/a.png',
    'javascript:alert(1)',
    'renshi-artifact://agent/s1/other/a.png',
    'vqa-artifact://agent/s1/other/a.png',
    'data:text/html,<p>',
    'data:video/mp4;base64,AAAA'
  ])('never loads %j', (src) => {
    expect(artifactMediaSrc('s1', 'tour', 'README.md', src)).toBe('')
  })

  it.each(['../other/a.png', '/Users/me/a.png', 'C:\\a.png', '', '%2e%2e/other/a.png', '%2e%2e%2fother%2fa.png', 'media/..%2f..%2f..%2fother/a.png', '..%5cother/a.png'])('refuses %j, out of the artifact', (src) => {
    expect(artifactMediaSrc('s1', 'tour', 'README.md', src)).toBe('')
  })

  it('whatever is written, an address it gives stays in the artifact', () => {
    for (const src of ['ht\ntps://example.com/a.png', '\u0000https://example.com/a.png', 'a/%252e%252e/%252e%252e/b.png', 'a?b/../../../c.png', 'x/ /..png']) {
      const given = artifactMediaSrc('s1', 'tour', 'README.md', src)
      if (given) expect(new URL(given).href).toMatch(/^renshi-artifact:\/\/agent\/s1\/tour\//)
    }
  })
})
