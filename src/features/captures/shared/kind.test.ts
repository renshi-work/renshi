import { describe, expect, it } from 'vitest'
import { clipTitle } from './kind'

describe('clipTitle', () => {
  const page = { title: 'Berth 2: dredging, 11 to 15 January', url: 'https://www.wiki.harbour.example/ops/berth-2' }

  it('quotes a selection’s first words, cut at 40 characters', () => {
    expect(clipTitle({ clip: 'selection', text: { value: 'The dredger   works\nfrom the east end towards the fuel jetty' }, page })).toBe(
      '“The dredger works from the east end towa…”'
    )
    expect(clipTitle({ clip: 'selection', text: { value: ' Free shipping ' }, page })).toBe('“Free shipping”')
  })

  it('names an image by its page’s title, else its host, else its alternative text', () => {
    expect(clipTitle({ clip: 'image', page, alt: 'The berth' })).toBe('Berth 2: dredging, 11 to 15 January')
    expect(clipTitle({ clip: 'image', page: { title: ' ', url: page.url } })).toBe('wiki.harbour.example')
    expect(clipTitle({ clip: 'image', page: { title: '', url: 'data:image/png;base64,AAA' }, alt: 'A map  of the berth' })).toBe('A map of the berth')
    expect(clipTitle({ clip: 'image', page: { title: '', url: 'data:image/png;base64,AAA' } })).toBe('Image')
  })

  it('names a selection of pictures only by its page', () => {
    expect(clipTitle({ clip: 'selection', text: { value: '  ' }, page })).toBe('Berth 2: dredging, 11 to 15 January')
    expect(clipTitle({ clip: 'selection', page: { title: '', url: '' } })).toBe('Selection')
  })
})
