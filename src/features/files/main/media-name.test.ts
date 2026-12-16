import { describe, expect, it } from 'vitest'
import { safeMediaName } from './media-name'
import type { MediaExtension } from './media-type'

const named = (name: string, extension: MediaExtension = 'png') => {
  const safe = safeMediaName(name, extension, 'picture')
  return safe.stem + safe.extension
}

describe('safeMediaName', () => {
  it('keeps a name readable, in any language', () => {
    expect(named('login page.png')).toBe('login-page.png')
    expect(named('Capture d’écran 2026-12-16 à 09.14.22.png')).toBe('Capture-d’écran-2026-12-16-à-09.14.22.png')
    expect(named('e\u0301te\u0301.png')).toBe('\u00e9t\u00e9.png')
    expect(named('スクリーンショット 1.png')).toBe('スクリーンショット-1.png')
    // macOS puts a narrow space before AM and PM.
    expect(named('Screenshot at 9.14.22\u202fAM.png')).toBe('Screenshot-at-9.14.22-AM.png')
  })

  it('drops what an address, a URL, a shell or Windows would read as something else', () => {
    expect(named('a(1)[2]{3} #4 50% <b>"c"|d*e?f&g\'h`i.png')).toBe('a123-4-50-bcdefghi.png')
    expect(named('a\u0000b\u202ec\u200bd\ud800.png')).toBe('abcd.png')
    for (const name of ['../../etc/x.png', '..\\..\\x.png', '/x.png', 'C:\\x.png', '.x.png', '-x.png', '~$x.png', 'x.png.', ' x.png ']) {
      expect(named(name), name).toMatch(/^(etc|C|\$)?x\.png$/)
    }
  })

  it('gives the extension of the type, unless the name already says it', () => {
    expect([named('a.JPG', 'jpg'), named('a.jpeg', 'jpg'), named('a.png', 'jpg'), named('a.heic', 'png'), named('a.jfif', 'jpg')]).toEqual(['a.JPG', 'a.jpeg', 'a.jpg', 'a.png', 'a.jpg'])
    expect([named('v1.2'), named('picture.php', 'gif'), named('page'), named('clip.mov', 'mp4')]).toEqual(['v1.2.png', 'picture.gif', 'page.png', 'clip.mp4'])
  })

  it('never gives a name Windows keeps, a hidden one, or one the artifacts list takes for a leftover', () => {
    expect([named('con.png'), named('LPT1.a.png'), named('nul'), named('console.png')]).toEqual(['_con.png', '_LPT1.a.png', '_nul.png', 'console.png'])
    expect([named('a.part.png'), named('a.tmp.b.png'), named('a.tmp'), named('a.swp.part.png')]).toEqual(['a-part.png', 'a-tmp.b.png', 'a-tmp.png', 'a-swp-part.png'])
    for (const name of ['', '.png', '...', '###.png', '- -', '\u0000']) expect(named(name), JSON.stringify(name)).toBe('picture.png')
  })

  it('cuts a long one, by character and within what a disk takes, keeping its extension', () => {
    expect(named(`${'a'.repeat(300)}.jpeg`, 'jpg')).toBe(`${'a'.repeat(95)}.jpeg`)
    const emoji = named(`${'🙂'.repeat(300)}.png`)
    expect(emoji).toMatch(/^(🙂)+\.png$/u)
    expect(Buffer.byteLength(emoji)).toBeLessThanOrEqual(210)
    const started = performance.now()
    for (const piece of ['.', '-', ' ', '.part', '\u0301']) named(piece.repeat(1_000_000))
    expect(performance.now() - started).toBeLessThan(1000)
  })
})
