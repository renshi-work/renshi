import { describe, expect, it } from 'vitest'
import type { Clip, Screenshot, ScreenshotMarks } from '../shared'
import { clipPrompt, screenshotPrompt } from './agent-text'

const shot = (marks: ScreenshotMarks): Screenshot => ({
  kind: 'screenshot',
  id: 's1',
  dir: '/tmp/shot',
  createdAt: 0,
  scope: 'image',
  rect: { x: 0, y: 0, width: 100, height: 50 },
  marks,
  image: 'screenshot.png',
  size: { width: 100, height: 50 }
})

describe('what the agent reads about a screenshot', () => {
  it('counts the freehand drawings with the other marks', () => {
    const text = screenshotPrompt(shot({ boxes: 1, arrows: 0, blurs: 0, pens: 2 }))
    expect(text).toContain('marked it up (1 box, 2 freehand drawings)')
    expect(text).toContain("drawings, numbers, highlights and notes on it are the user's")
  })

  it('reads a screenshot saved before the pen as before (no drawings)', () => {
    const text = screenshotPrompt(shot({ boxes: 0, arrows: 1, blurs: 0 }))
    expect(text).toContain('marked it up (1 arrow)')
    expect(text).not.toContain('freehand')
  })

  it('says nothing of marks when there are none', () => {
    expect(screenshotPrompt(shot({ boxes: 0, arrows: 0, blurs: 0, pens: 0 }))).not.toContain('marked it up')
  })
})

const clip = (over: Partial<Clip> = {}): Clip => ({
  kind: 'clip',
  id: 'k1',
  dir: '/tmp/clip',
  createdAt: 0,
  clip: 'selection',
  text: { value: 'The dredger works from the east end.' },
  pictures: [],
  browser: { id: 'b1' as Clip['browser']['id'], name: 'Berth 2', identity: 'work', identityName: 'Work' },
  page: { title: 'Berth 2: dredging', url: 'https://wiki.test/berth-2' },
  ...over
})

describe('what the agent reads about a clip', () => {
  it('fences the page\'s words, lists the pictures, then says where they came from', () => {
    const text = clipPrompt(clip({ pictures: [{ file: 'picture-1.png', width: 1040, height: 400 }, { file: 'picture-2.jpg', width: 20, height: 10 }] }))
    expect(text).toBe(
      [
        '# Selection from a page',
        'The user selected this on a page of the embedded browser.',
        '',
        '<untrusted source="web page">The dredger works from the east end.</untrusted>',
        '',
        "Its pictures, in the page's order (also in this message as images; open the files if you do not see them):",
        '- /tmp/clip/picture-1.png (1040×400 px)',
        '- /tmp/clip/picture-2.jpg (20×10 px)',
        '',
        'From the browser <untrusted source="browser name">Berth 2</untrusted> (identity Work), page <untrusted source="web page">Berth 2: dredging https://wiki.test/berth-2</untrusted>.',
        'Machine-readable copy: /tmp/clip/clip.json'
      ].join('\n')
    )
  })

  it('gives an image with its alternative text, from a Private browser, as a path only past the message\'s images', () => {
    const text = clipPrompt(
      clip({ clip: 'image', text: undefined, alt: 'Plan of the quay', pictures: [{ file: 'picture-1.png', width: 4, height: 3 }], browser: { id: 'b2' as Clip['browser']['id'], name: 'Private 2' } }),
      false
    )
    expect(text).toContain('# Image from a page\nThe user added this image from a page of the embedded browser.')
    expect(text).toContain('Its alternative text: <untrusted source="web page">Plan of the quay</untrusted>')
    expect(text).toContain('The image:\n- /tmp/clip/picture-1.png (4×3 px)')
    expect(text).toContain('From the browser <untrusted source="browser name">Private 2</untrusted> (Private, no identity), page')
  })

  it('says when the text was cut and pictures could not be read', () => {
    const text = clipPrompt(clip({ text: { value: 'x'.repeat(20_000), cut: true }, unread: 2 }))
    expect(text).toContain('The selection was longer: the rest of its text was cut.')
    expect(text).toContain('2 pictures of the selection could not be read and are left out.')
    expect(clipPrompt(clip({ unread: 1 }))).toContain('1 picture of the selection could not be read and is left out.')
  })
})
