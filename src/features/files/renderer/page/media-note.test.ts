import { describe, expect, it } from 'vitest'
import type { WebMedia } from '@/editor'
import type { MediaKind } from '../../../../shared/core/media'
import { addingRefused, dismissed, mediaMessage, NO_NOTE, pasteBrought, savingEnded, savingStarted, type MediaNote } from './media-note'

const web = (href: string, kind: MediaKind = 'image'): WebMedia => ({ href, kind, from: 0, to: 1 })
const [a, b] = [web('a'), web('b')]
const ALL = new Set(['a', 'b', 'v'])
const said = (note: MediaNote, named: ReadonlySet<string> = ALL) => {
  const message = mediaMessage(note, named)
  return message && [message.words, message.save?.label].filter(Boolean)
}

describe('the bar about media', () => {
  it('offers to save what a paste left on the web', () => {
    const note = pasteBrought(NO_NOTE, { web: [a, b], lost: 0 })
    expect(said(note)).toEqual(['2 images here are on the web, so they show as links.', 'Save images here'])
    expect(said(pasteBrought(NO_NOTE, { web: [a], lost: 0 }))).toEqual(['1 image here is on the web, so it shows as a link.', 'Save image here'])
    expect(said(pasteBrought(NO_NOTE, { web: [web('v', 'audio')], lost: 0 }))).toEqual(['1 sound here is on the web, so it shows as a link.', 'Save sound here'])
    expect(said(pasteBrought(NO_NOTE, { web: [a, web('v', 'video')], lost: 0 }))).toEqual(['2 media files here are on the web, so they show as links.', 'Save media files here'])
    // One was taken out of the document since, then the other.
    expect(said(note, new Set(['b']))![0]).toContain('1 image here')
    expect(said(note, new Set())).toBeNull()
    expect(said(dismissed(note))).toBeNull()
  })

  it('says what could not be pasted, and why', () => {
    expect(said(pasteBrought(NO_NOTE, { web: [], lost: 1 }))).toEqual(['1 picture could not be pasted: only the page it was copied from can show it. Copy it by itself to add it.'])
    expect(said(pasteBrought(NO_NOTE, { web: [a], lost: 2 }))).toEqual([
      '1 image here is on the web, so it shows as a link. 2 pictures could not be pasted: only the page they were copied from can show them. Copy each one by itself to add it.',
      'Save image here'
    ])
  })

  it("a paste's pictures being copied, then why some did not come", () => {
    expect(said(pasteBrought(NO_NOTE, { web: [], lost: 2, adding: 3 }))).toEqual(['Adding 3 pictures here…'])
    expect(said(pasteBrought(NO_NOTE, { web: [], lost: 0, adding: 1 }))).toEqual(['Adding the picture here…'])
    expect(said(pasteBrought(NO_NOTE, { web: [], lost: 0, refused: [] }))).toBeNull()
    expect(said(pasteBrought(NO_NOTE, { web: [a], lost: 1, refused: ['x.io answered 403.'] }))).toEqual([
      'x.io answered 403. 1 image here is on the web, so it shows as a link. 1 picture could not be pasted: only the page it was copied from can show it. Copy it by itself to add it.',
      'Save image here'
    ])
    expect(said(pasteBrought(NO_NOTE, { web: [], lost: 0, refused: ['clip_image001.png is no longer there.', 'No.'] }))).toEqual(['2 pictures could not be added. clip_image001.png is no longer there.'])
  })

  it('saving, then why some stay links', () => {
    const saving = savingStarted(pasteBrought(NO_NOTE, { web: [a, b], lost: 0 }), [a, b])
    expect(said(saving)).toEqual(['Saving 2 images here…'])
    expect(said(savingEnded(saving, [a, b], []))).toBeNull()
    expect(said(savingEnded(saving, [a, b], ['x.io answered 404']))).toEqual(['x.io answered 404.'])
    expect(said(savingEnded(saving, [a, b], ['x.io answered 404.', 'No.']))).toEqual(['2 images could not be saved here. x.io answered 404.'])
  })

  it('one saved from its card leaves the offer for the others', () => {
    const offer = pasteBrought(NO_NOTE, { web: [a, b], lost: 0 })
    const saving = savingStarted(offer, [a])
    expect(said(saving)).toEqual(['Saving the image here…'])
    expect(said(savingEnded(saving, [a], []))![0]).toContain('1 image here')
  })

  it('a refusal comes first, and gives way to the offer behind it', () => {
    const note = addingRefused(pasteBrought(NO_NOTE, { web: [a], lost: 0 }), ['a.txt is not a picture, video or sound.'])
    expect(said(note)).toEqual(['a.txt is not a picture, video or sound.'])
    expect(said(dismissed(note))![0]).toContain('on the web')
    expect(said(addingRefused(NO_NOTE, ['One.', 'Two.', 'Three.']))).toEqual(['3 files could not be added. One.'])
  })
})
