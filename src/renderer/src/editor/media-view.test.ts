import { describe, expect, it } from 'vitest'
import { LOADING_SRC, mediaLook } from './media-view'

/** A gate that lets through what has no scheme, as an artifact's does. */
const gate = (src: string) => (/^([a-z]+:|\/|\.\.)/i.test(src) ? '' : `app://${src}`)

describe('mediaLook', () => {
  it('shows what the gate lets through, by its extension or its tag', () => {
    expect(mediaLook({ src: 'a.png' }, gate)).toEqual({ as: 'media', kind: 'image', urls: ['app://a.png'] })
    expect(mediaLook({ src: 'run.webm' }, gate)).toMatchObject({ as: 'media', kind: 'video' })
    expect(mediaLook({ src: 'call.mp3' }, gate)).toMatchObject({ as: 'media', kind: 'audio' })
    expect(mediaLook({ kind: 'audio', src: 'call.webm' }, gate)).toMatchObject({ kind: 'audio' })
  })

  it("keeps a player's other files, without those refused", () => {
    expect(mediaLook({ kind: 'video', src: 'a.webm', sources: ['a.webm', 'https://example.com/a.mp4', 'a.mp4'] }, gate)).toMatchObject({ urls: ['app://a.webm', 'app://a.mp4'] })
  })

  it('reads a web address as a link, by its description or else its address', () => {
    expect(mediaLook({ src: 'https://example.com/a.png?run=42', alt: 'Dashboard' }, gate)).toEqual({ as: 'link', kind: 'image', href: 'https://example.com/a.png?run=42', words: 'Dashboard' })
    expect(mediaLook({ src: 'HTTPS://example.com/a.mp4' }, gate)).toMatchObject({ as: 'link', kind: 'video', words: 'HTTPS://example.com/a.mp4' })
  })

  it('puts a placeholder for the rest, named by its description or else its path', () => {
    expect(mediaLook({ src: '../uploads/a.png' }, gate)).toEqual({ as: 'missing', kind: 'image', path: '../uploads/a.png', name: '../uploads/a.png, not shown' })
    expect(mediaLook({ src: '//example.com/a.mp4', alt: 'The run' }, gate)).toEqual({ as: 'missing', kind: 'video', path: '//example.com/a.mp4', name: 'The run, not shown' })
    expect(mediaLook({ kind: 'audio', src: 'data:audio/mpeg;base64,AAAA' }, gate)).toMatchObject({ path: 'data:audio/mpeg' })
    expect(mediaLook({ kind: 'video' }, gate)).toMatchObject({ as: 'missing', path: 'video' })
  })
})

describe('mediaLook while the owner finds an address', () => {
  it('waits, as a placeholder, for what the gate says is loading', () => {
    expect(mediaLook({ src: 'cid:a' }, () => LOADING_SRC)).toEqual({ as: 'loading', kind: 'image' })
  })
})
