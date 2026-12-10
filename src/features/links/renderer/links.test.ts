import { describe, expect, it } from 'vitest'
import { linkify } from './links'

const urls = (text: string) => linkify(text).filter((s) => s.kind === 'url').map((s) => s.text)

describe('linkify', () => {
  it('splits text and http(s) URLs', () => {
    expect(linkify('see https://shop.test/a and http://x.io')).toEqual([
      { kind: 'text', text: 'see ' },
      { kind: 'url', text: 'https://shop.test/a' },
      { kind: 'text', text: ' and ' },
      { kind: 'url', text: 'http://x.io' }
    ])
  })

  it('leaves trailing punctuation, emphasis and unopened brackets out of a URL', () => {
    expect(urls('Go to https://x.io/a.')).toEqual(['https://x.io/a'])
    expect(urls('**https://x.io**')).toEqual(['https://x.io'])
    expect(urls('(see https://x.io/a)')).toEqual(['https://x.io/a'])
    expect(urls('https://en.wikipedia.org/wiki/Foo_(bar)')).toEqual(['https://en.wikipedia.org/wiki/Foo_(bar)'])
    expect(urls('「https://x.io/日本」です')).toEqual(['https://x.io/日本'])
  })

  it('finds nothing in text without a web URL', () => {
    expect(linkify('ftp://x.io and https:// alone')).toEqual([{ kind: 'text', text: 'ftp://x.io and https:// alone' }])
  })
})
