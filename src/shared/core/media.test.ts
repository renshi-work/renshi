import { describe, expect, it } from 'vitest'
import { mediaKind, mediaKindOfAddress, servedMediaType } from './media'

describe('mediaKind', () => {
  it('goes by the extension, whatever its case', () => {
    expect(mediaKind('media/login.PNG')).toBe('image')
    expect([mediaKind('flow.svg'), mediaKind('run.mov'), mediaKind('a.flac')]).toEqual(['image', 'video', 'audio'])
  })

  it('does not guess', () => {
    for (const path of ['', 'README.md', '.png', 'a/.png', 'a.constructor']) expect(mediaKind(path)).toBeNull()
  })

  it('takes # and ? as part of a name', () => {
    expect([mediaKind('C# app/run.webm'), mediaKind('shot #2.png'), mediaKind('why?.mp3')]).toEqual(['video', 'image', 'audio'])
    expect(mediaKind('a.png#old')).toBeNull()
  })
})

describe('mediaKindOfAddress', () => {
  it('goes by the path, not what follows it', () => {
    expect(mediaKindOfAddress('run.webm?v=2')).toBe('video')
    expect(mediaKindOfAddress('https://cdn.example.com/a/call.mp3#t=4')).toBe('audio')
    for (const address of ['https://example.com/photo?name=a.png', 'data:image/png;base64,AA.mp4']) expect(mediaKindOfAddress(address)).toBeNull()
  })
})

describe('servedMediaType', () => {
  it('serves the formats the window plays, never SVG', () => {
    expect(servedMediaType('a/b.JPG')).toBe('image/jpeg')
    expect(servedMediaType('call.m4a')).toBe('audio/mp4')
    expect([servedMediaType('C# app/a.png'), servedMediaType('run #2.webm')]).toEqual(['image/png', 'video/webm'])
    for (const path of ['flow.svg', 'run.mov', 'page.html', 'png', 'page.html#a.svg']) expect(servedMediaType(path)).toBeNull()
  })
})
