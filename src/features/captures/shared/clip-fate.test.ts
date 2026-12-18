import { describe, expect, it } from 'vitest'
import type { BrowserId, ChatId } from '../../../shared/core/ids'
import { clipBrowserFate, type ClipFateInput } from './clip-fate'
import { clipTitle } from './kind'
import type { Clip } from './types'

const b1 = 'b1' as BrowserId
const here = 'c1' as ChatId
const other = 'c2' as ChatId

const clip = (identity?: string): Pick<Clip, 'browser'> => ({ browser: { id: b1, name: 'Tidemail', identity } })
const input = (over: Partial<ClipFateInput> = {}): ClipFateInput => ({
  browsers: [{ id: b1 }],
  chat: { id: here, profile: true },
  projectIdentities: ['work'],
  ...over
})

describe('clipBrowserFate', () => {
  it('gives an open browser nobody drives to the chat', () => {
    expect(clipBrowserFate(clip('work'), input())).toEqual({ fate: 'give' })
    // A Private browser has no identity to be given.
    expect(clipBrowserFate(clip(), input())).toEqual({ fate: 'give' })
  })

  it('names an identity the project was not given', () => {
    expect(clipBrowserFate(clip('admin'), input())).toEqual({ fate: 'give', identityNotGiven: 'admin' })
  })

  it('changes nothing when the chat already drives it', () => {
    expect(clipBrowserFate(clip('admin'), input({ browsers: [{ id: b1, driver: here }] }))).toEqual({ fate: 'has' })
  })

  it('leaves it with another chat that drives it', () => {
    expect(clipBrowserFate(clip('work'), input({ browsers: [{ id: b1, driver: other }] }))).toEqual({ fate: 'kept', driver: other })
  })

  it('says a closed browser goes without', () => {
    expect(clipBrowserFate(clip('work'), input({ browsers: [{ id: 'b9' as BrowserId }] }))).toEqual({ fate: 'closed' })
    expect(clipBrowserFate(clip('work'), input({ browsers: [], chat: { id: here, profile: false } }))).toEqual({ fate: 'closed' })
  })

  it('gives nothing to a chat with No profile', () => {
    expect(clipBrowserFate(clip('admin'), input({ chat: { id: here, profile: false } }))).toEqual({ fate: 'noTools' })
  })
})

describe('clipTitle', () => {
  const page = { title: 'Berth 2: dredging, 11 to 15 January', url: 'https://www.wiki.harbour.example/ops/berth-2' }

  it('quotes a selection’s first words, cut at 40 characters', () => {
    expect(clipTitle({ clip: 'selection', text: { value: 'The dredger   works\nfrom the east end towards the fuel jetty' }, page })).toBe(
      '“The dredger works from the east end towa…”'
    )
    expect(clipTitle({ clip: 'selection', text: { value: ' Free shipping ' }, page })).toBe('“Free shipping”')
  })

  it('names an image by its page’s title, else its host', () => {
    expect(clipTitle({ clip: 'image', page })).toBe('Berth 2: dredging, 11 to 15 January')
    expect(clipTitle({ clip: 'image', page: { title: ' ', url: page.url } })).toBe('wiki.harbour.example')
    expect(clipTitle({ clip: 'image', page: { title: '', url: 'data:image/png;base64,AAA' } })).toBe('Image')
  })

  it('names a selection of pictures only by its page', () => {
    expect(clipTitle({ clip: 'selection', text: { value: '  ' }, page })).toBe('Berth 2: dredging, 11 to 15 January')
    expect(clipTitle({ clip: 'selection', page: { title: '', url: '' } })).toBe('Selection')
  })
})
