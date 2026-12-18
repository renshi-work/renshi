import { describe, expect, it } from 'vitest'
import type { BrowserId, ChatId } from '../../../shared/core/ids'
import { clipBrowserLine, type ClipFateLine, clipCutNote, clipHeading, clipPictureCount } from './clip-card'
import { clipNoticeCleared, clipNoticesAfter, clipNoticeText, type ClipNotices } from './clip-notice'

const picture = (n: number) => ({ file: `picture-${n}.png`, width: 1040, height: 400 })
const browser = { id: 'b1' as BrowserId, name: 'Berth 2 · Quayside Wiki', identity: 'work' }
const names = { identity: (id: string) => (id === 'admin' ? 'Admin' : id), chat: (id: ChatId) => (id === 'c2' ? 'Berth planner' : 'Another chat') }
const line = (fate: ClipFateLine | null, given?: true) => clipBrowserLine({ browser, given }, fate, names)

describe('the clip card', () => {
  it('heads an image with its size, a selection with its characters and images', () => {
    expect(clipHeading({ clip: 'image', pictures: [picture(1)] })).toBe('Image · 1040 × 400')
    expect(clipHeading({ clip: 'selection', pictures: [], text: { value: 'x'.repeat(148) } })).toBe('Selection · 148 characters')
    expect(clipHeading({ clip: 'selection', pictures: [picture(1), picture(2)], text: { value: 'x'.repeat(20_000), cut: true } })).toBe(
      'Selection · 20,000 characters, 2 images'
    )
    expect(clipHeading({ clip: 'selection', pictures: [picture(1)], text: { value: 'a' } })).toBe('Selection · 1 character, 1 image')
    expect(clipHeading({ clip: 'selection', pictures: [picture(1)] })).toBe('Selection · 1 image')
  })

  it('counts a selection’s pictures for its pill, not an image’s', () => {
    expect(clipPictureCount({ clip: 'selection', pictures: [picture(1), picture(2)] })).toBe('2 images')
    expect(clipPictureCount({ clip: 'selection', pictures: [] })).toBe('')
    expect(clipPictureCount({ clip: 'image', pictures: [picture(1)] })).toBe('')
  })

  it('says when the text was cut', () => {
    expect(clipCutNote({ text: { value: 'x', cut: true } })).toBe('Cut at 20,000 characters')
    expect(clipCutNote({ text: { value: 'x' } })).toBeNull()
    expect(clipCutNote({})).toBeNull()
  })

  it('says what sending does with the browser', () => {
    const no = { identityNotGiven: false }
    expect(line({ fate: 'given', ...no })).toBe('Sending gives the browser Berth 2 · Quayside Wiki to this chat.')
    expect(clipBrowserLine({ browser: { ...browser, identity: 'admin' } }, { fate: 'given', identityNotGiven: true }, names)).toBe(
      "Sending gives the browser Berth 2 · Quayside Wiki to this chat. Admin isn't given to this project; the agent gets this browser only."
    )
    expect(line({ fate: 'other_chat', ...no, driver: 'c2' as ChatId })).toBe('Berth planner is using Berth 2 · Quayside Wiki: it stays there.')
    expect(line({ fate: 'closed', ...no })).toBe('Berth 2 · Quayside Wiki is closed: the page details go without it.')
    expect(line({ fate: 'no_tools', ...no })).toBe('This chat has no browser tools (No profile).')
    expect(line({ fate: 'already', ...no })).toBeNull()
  })

  it('says, once sent, that it gave the browser, or nothing', () => {
    expect(line(null, true)).toBe('Gave the browser Berth 2 · Quayside Wiki to this chat')
    expect(line(null)).toBeNull()
  })
})

describe('the row of a picture a clip could not read', () => {
  const b1 = 'b1' as BrowserId
  const b2 = 'b2' as BrowserId

  it('starts on a failed image and on a clip with unread pictures', () => {
    const failed = clipNoticesAfter({}, { type: 'failed', browserId: b1 })
    expect(failed).toEqual({ b1: { image: true } })
    expect(clipNoticesAfter(failed, { type: 'added', browserId: b2, unread: 3 })).toEqual({ b1: { image: true }, b2: { unread: 3 } })
  })

  it('ends on a new clip that read everything, on Dismiss or a screenshot', () => {
    const notices: ClipNotices = { [b1]: { image: true } }
    expect(clipNoticesAfter(notices, { type: 'added', browserId: b1, unread: 0 })).toEqual({})
    expect(clipNoticeCleared(notices, b1)).toEqual({})
  })

  it('keeps the same state when nothing changes', () => {
    const notices: ClipNotices = { [b1]: { image: true } }
    expect(clipNoticesAfter(notices, { type: 'added', browserId: b2, unread: 0 })).toBe(notices)
    expect(clipNoticeCleared(notices, b2)).toBe(notices)
  })

  it('words it', () => {
    expect(clipNoticeText({ image: true })).toBe("Couldn't read this picture. Take a screenshot instead?")
    expect(clipNoticeText({ unread: 1 })).toBe("Couldn't read a picture of the selection. Take a screenshot instead?")
    expect(clipNoticeText({ unread: 4 })).toBe("Couldn't read 4 pictures of the selection. Take a screenshot instead?")
  })
})
