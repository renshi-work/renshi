import { describe, expect, it } from 'vitest'
import { artifactImageSrc } from './lib'

const url = (artifact: string, path: string) => `renshi-artifact://agent/s1/${artifact}/${path}`

describe('artifactImageSrc', () => {
  it('finds an image next to a file of a folder artifact', () => {
    expect(artifactImageSrc('s1', 'tour', 'README.md', 'images/01-login.png')).toBe(url('tour', 'images/01-login.png'))
    expect(artifactImageSrc('s1', 'tour', 'docs/page.md', './shot.png')).toBe(url('tour', 'docs/shot.png'))
    expect(artifactImageSrc('s1', 'tour', 'docs/page.md', '../images/a.png?v=2')).toBe(url('tour', 'images/a.png'))
  })

  it('finds an image beside a top-level document, in the artifacts folder', () => {
    expect(artifactImageSrc('s1', 'doc', '', 'tour/images/a.png')).toBe(url('doc', 'tour/images/a.png'))
  })

  it('reads percent-encoded names once', () => {
    expect(artifactImageSrc('s1', 'tour', 'README.md', 'my%20shot.png')).toBe(url('tour', 'my%20shot.png'))
  })

  it('keeps URLs and refuses paths out of the artifact', () => {
    expect(artifactImageSrc('s1', 'tour', 'README.md', 'https://example.com/a.png')).toBe('https://example.com/a.png')
    expect(artifactImageSrc('s1', 'tour', 'README.md', 'data:image/png;base64,AAAA')).toBe('data:image/png;base64,AAAA')
    expect(artifactImageSrc('s1', 'tour', 'README.md', '../other/a.png')).toBe('')
    expect(artifactImageSrc('s1', 'tour', 'README.md', '/Users/me/a.png')).toBe('')
    expect(artifactImageSrc('s1', 'tour', 'README.md', '')).toBe('')
  })
})
