import { describe, expect, it } from 'vitest'
import { isPage, mediaTypeOf, whyNotShown } from './media-type'

const bytes = (text: string) => Buffer.from(text, 'latin1')
const iso = (major: string, ...others: string[]) => {
  const brands = bytes(`ftyp${major}\0\0\0\0${others.join('')}`)
  const size = Buffer.alloc(4)
  size.writeUInt32BE(brands.length + 4)
  return Buffer.concat([size, brands, bytes('\0\0\0\x08mdat')])
}
const ebml = (type: string) => Buffer.concat([bytes('\x1a\x45\xdf\xa3\x9f\x42\x86\x81\x01\x42\x82'), Buffer.from([0x80 | type.length]), bytes(`${type}\x42\x87`)])

describe('mediaTypeOf', () => {
  it('knows each format a document shows by its first bytes', () => {
    expect(mediaTypeOf(bytes('\x89PNG\r\n\x1a\n\0\0'))).toBe('png')
    expect(mediaTypeOf(bytes('\xff\xd8\xff\xe0'))).toBe('jpg')
    expect([mediaTypeOf(bytes('GIF89a')), mediaTypeOf(bytes('GIF87a'))]).toEqual(['gif', 'gif'])
    expect([mediaTypeOf(bytes('RIFF\0\0\0\0WEBPVP8 ')), mediaTypeOf(bytes('RIFF\0\0\0\0WAVEfmt '))]).toEqual(['webp', 'wav'])
    expect([iso('isom', 'isom', 'avc1'), iso('mp42'), iso('M4V '), iso('odd ', 'mp41')].map(mediaTypeOf)).toEqual(['mp4', 'mp4', 'mp4', 'mp4'])
    expect([iso('M4A '), iso('M4B ')].map(mediaTypeOf)).toEqual(['m4a', 'm4a'])
    expect(mediaTypeOf(ebml('webm'))).toBe('webm')
    expect([mediaTypeOf(bytes('ID3\x04')), mediaTypeOf(bytes('\xff\xfb\x90\x64')), mediaTypeOf(bytes('\xff\xf3\x40\xc0'))]).toEqual(['mp3', 'mp3', 'mp3'])
    expect(mediaTypeOf(bytes('OggS\0\x02\x01vorbis'))).toBe('ogg')
  })

  it('knows the ones a document does not show, and says what to do', () => {
    expect([iso('qt  '), iso('avif'), iso('mif1', 'avif'), iso('heic', 'mif1'), iso('mif1', 'heic')].map(mediaTypeOf)).toEqual(['mov', 'avif', 'avif', 'heic', 'heic'])
    expect([mediaTypeOf(ebml('matroska')), mediaTypeOf(bytes('OggS\0\x80theora')), mediaTypeOf(bytes('RIFF\0\0\0\0AVI '))]).toEqual(['mkv', 'ogv', 'avi'])
    for (const svg of ['<svg xmlns="x">', '\xef\xbb\xbf<?xml version="1.0"?>\n<!-- a -->\n<svg>', '  <!DOCTYPE svg><svg>']) expect(mediaTypeOf(bytes(svg)), svg).toBe('svg')
    expect(whyNotShown('svg')).toBe('SVG pictures are not shown in documents. Use a PNG.')
    expect(whyNotShown('heic')).toBe('HEIC pictures are not shown in documents. Convert it to a PNG or a JPEG.')
    expect(whyNotShown('mov')).toBe('QuickTime videos are not played in documents. Convert it to an MP4.')
    expect([whyNotShown('png'), whyNotShown('pdf'), whyNotShown('constructor')]).toEqual([undefined, undefined, undefined])
  })

  it('takes nothing else for media, however short or odd', () => {
    // UTF-16 text and AAC both start like an MP3's frame.
    for (const other of ['', '\xff', '%PDF-1.7', 'MZ', '<!doctype html><svg>', 'text <svg>', '\xff\xfeh\0', '\xff\xf1\x50\x80', '\x1a\x45\xdf\xa3', '\x1a\x45\xdf\xa3\x42\x82', '\0\0\0\x18ftyp', 'RIFF', '\0\0\0\0ftypcrx ']) {
      expect(mediaTypeOf(bytes(other)), JSON.stringify(other)).toBeNull()
    }
    expect([isPage(bytes('\n<!DOCTYPE html>')), isPage(bytes('<html lang="en">')), isPage(bytes('<svg>')), isPage(bytes('GIF89a'))]).toEqual([true, true, false, false])
  })
})
