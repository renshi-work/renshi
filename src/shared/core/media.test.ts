import { describe, expect, it } from 'vitest'
import { mediaKind, servedMediaType } from './media'

describe('mediaKind', () => {
  it('goes by the extension, whatever its case and what follows the path', () => {
    expect(mediaKind('media/login.PNG')).toBe('image')
    expect(mediaKind('run.webm?v=2')).toBe('video')
    expect(mediaKind('https://cdn.example.com/a/call.mp3#t=4')).toBe('audio')
    expect([mediaKind('flow.svg'), mediaKind('run.mov'), mediaKind('a.flac')]).toEqual(['image', 'video', 'audio'])
  })

  it('does not guess', () => {
    for (const path of ['', 'README.md', 'https://example.com/photo?name=a.png', 'data:image/png;base64,AA.mp4', 'a.constructor']) expect(mediaKind(path)).toBeNull()
  })
})

describe('servedMediaType', () => {
  it('serves the formats the window plays, never SVG', () => {
    expect(servedMediaType('a/b.JPG')).toBe('image/jpeg')
    expect(servedMediaType('call.m4a')).toBe('audio/mp4')
    for (const path of ['flow.svg', 'run.mov', 'page.html', 'png']) expect(servedMediaType(path)).toBeNull()
  })
})
