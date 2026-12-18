import { describe, expect, it, vi } from 'vitest'
import {
  decodeDataUrl,
  MAX_CLIP_PICTURES,
  MAX_CLIP_TEXT,
  MAX_PICTURE_BYTES,
  pictureAddress,
  pictureSize,
  readPicture,
  shapeSelection,
  sniffPicture,
  type PictureResponse,
  type PictureSource
} from './clip-read'

/** A PNG header for a `width` × `height` picture (enough for its type and size). */
function png(width: number, height: number): Buffer {
  const b = Buffer.alloc(33)
  Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex').copy(b)
  b.writeUInt32BE(width, 16)
  b.writeUInt32BE(height, 20)
  return b
}

const gif = (width: number, height: number) => {
  const b = Buffer.alloc(13)
  b.write('GIF89a', 0, 'latin1')
  b.writeUInt16LE(width, 6)
  b.writeUInt16LE(height, 8)
  return b
}

/** A baseline JPEG: SOI, an APP0 segment, then SOF0 with its size. */
const jpeg = (width: number, height: number) => {
  const app0 = Buffer.from([0xff, 0xe0, 0x00, 0x04, 0x00, 0x00])
  const sof = Buffer.from([0xff, 0xc0, 0x00, 0x11, 0x08, 0, 0, 0, 0, 0x03])
  sof.writeUInt16BE(height, 5)
  sof.writeUInt16BE(width, 7)
  return Buffer.concat([Buffer.from([0xff, 0xd8]), app0, sof, Buffer.alloc(16)])
}

const webp = (width: number, height: number) => {
  const b = Buffer.alloc(30)
  b.write('RIFF', 0, 'latin1')
  b.write('WEBPVP8X', 8, 'latin1')
  b.writeUIntLE(width - 1, 24, 3)
  b.writeUIntLE(height - 1, 27, 3)
  return b
}

function response(body: Buffer, headers: Record<string, string> = {}, ok = true): PictureResponse {
  return {
    ok,
    headers: { get: (name) => headers[name.toLowerCase()] ?? null },
    body: new ReadableStream<Uint8Array>({
      start(controller) {
        // In two pieces, as a network gives it.
        const half = Math.floor(body.length / 2)
        controller.enqueue(new Uint8Array(body.subarray(0, half)))
        controller.enqueue(new Uint8Array(body.subarray(half)))
        controller.close()
      }
    }),
    arrayBuffer: async () => body.buffer.slice(body.byteOffset, body.byteOffset + body.length) as ArrayBuffer
  }
}

const source = (over: Partial<PictureSource> = {}): PictureSource => ({
  fetch: vi.fn(async () => response(png(4, 3), { 'content-type': 'image/png' })),
  blob: vi.fn(async () => null),
  ...over
})

describe('shapeSelection', () => {
  it('keeps the text and the readable picture addresses, once each, in order', () => {
    const shaped = shapeSelection({
      text: '\n# Title\r\n\n\n\n- one\n- two\u0007\n',
      images: ['https://a.test/1.png', 'javascript:alert(1)', 'https://a.test/1.png', 'blob:https://a.test/x', 'data:text/html,<p>', 'data:image/png;base64,AA', 'file:///etc/passwd', 42]
    })
    expect(shaped).toEqual({ text: '# Title\n\n- one\n- two', cut: false, images: ['https://a.test/1.png', 'blob:https://a.test/x', 'data:image/png;base64,AA'] })
  })

  it('cuts a long text and keeps at most ten pictures', () => {
    const images = Array.from({ length: 14 }, (_, i) => `https://a.test/${i}.png`)
    const shaped = shapeSelection({ text: 'x'.repeat(MAX_CLIP_TEXT + 50), images })
    expect(shaped?.text).toHaveLength(MAX_CLIP_TEXT)
    expect(shaped?.cut).toBe(true)
    expect(shaped?.images).toEqual(images.slice(0, MAX_CLIP_PICTURES))
    // The page's script already cut it.
    expect(shapeSelection({ text: 'short', images: [], cut: true })?.cut).toBe(true)
  })

  it('is null for an empty selection or anything that is not one', () => {
    expect(shapeSelection(null)).toBeNull()
    expect(shapeSelection('text')).toBeNull()
    expect(shapeSelection({ text: '  \n ', images: [] })).toBeNull()
    expect(shapeSelection({ text: 3, images: 'x' })).toBeNull()
    // Pictures alone make a selection.
    expect(shapeSelection({ text: '', images: ['https://a.test/1.png'] })).toEqual({ text: '', cut: false, images: ['https://a.test/1.png'] })
  })
})

describe('pictureAddress', () => {
  it('takes http(s), blob and image data addresses only', () => {
    expect(pictureAddress('https://a.test/p.png')).toBe(true)
    expect(pictureAddress('http://a.test/p')).toBe(true)
    expect(pictureAddress('blob:https://a.test/1')).toBe(true)
    expect(pictureAddress('data:image/svg+xml,<svg/>')).toBe(true)
    expect(pictureAddress('data:text/plain,hi')).toBe(false)
    expect(pictureAddress('renshi-artifact://file/x')).toBe(false)
    expect(pictureAddress('/relative.png')).toBe(false)
    expect(pictureAddress('')).toBe(false)
  })
})

describe('the pictures kept as they are', () => {
  it('knows PNG, JPEG, GIF and WebP by their bytes, with their size', () => {
    expect([sniffPicture(png(1, 1)), sniffPicture(jpeg(1, 1)), sniffPicture(gif(1, 1)), sniffPicture(webp(1, 1))]).toEqual([
      'image/png',
      'image/jpeg',
      'image/gif',
      'image/webp'
    ])
    expect(sniffPicture(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>'))).toBeUndefined()
    expect(pictureSize(png(640, 480))).toEqual({ width: 640, height: 480 })
    expect(pictureSize(jpeg(1040, 400))).toEqual({ width: 1040, height: 400 })
    expect(pictureSize(gif(16, 9))).toEqual({ width: 16, height: 9 })
    expect(pictureSize(webp(300, 200))).toEqual({ width: 300, height: 200 })
    expect(pictureSize(Buffer.from('nothing'))).toBeUndefined()
  })

  it('decodes image data addresses, base64 or not', () => {
    const bytes = png(2, 2)
    expect(decodeDataUrl(`data:image/png;base64,${bytes.toString('base64')}`)).toEqual({ bytes, type: 'image/png' })
    expect(decodeDataUrl('data:image/svg+xml;charset=utf-8,%3Csvg%2F%3E')).toEqual({ bytes: Buffer.from('<svg/>'), type: 'image/svg+xml' })
    expect(decodeDataUrl('data:,hello')).toBeNull()
  })
})

describe('readPicture', () => {
  it('fetches http(s) pictures through the browser, its type from its bytes', async () => {
    const s = source({ fetch: vi.fn(async () => response(png(4, 3), { 'content-type': 'application/octet-stream' })) })
    await expect(readPicture('https://a.test/p', s)).resolves.toEqual({ bytes: png(4, 3), type: 'image/png' })
    expect(s.fetch).toHaveBeenCalledWith('https://a.test/p')
  })

  it('keeps another image type for the writer to convert, and refuses what is not an image', async () => {
    const svg = Buffer.from('<svg/>')
    await expect(readPicture('https://a.test/s', source({ fetch: async () => response(svg, { 'content-type': 'image/svg+xml; charset=utf-8' }) }))).resolves.toEqual({
      bytes: svg,
      type: 'image/svg+xml'
    })
    await expect(readPicture('https://a.test/h', source({ fetch: async () => response(Buffer.from('<html>'), { 'content-type': 'text/html' }) }))).resolves.toBeNull()
  })

  it('gives up on a failed answer, a network error or an address it does not read', async () => {
    await expect(readPicture('https://a.test/403', source({ fetch: async () => response(png(1, 1), {}, false) }))).resolves.toBeNull()
    await expect(readPicture('https://a.test/x', source({ fetch: async () => Promise.reject(new Error('offline')) }))).resolves.toBeNull()
    const s = source()
    await expect(readPicture('file:///etc/hosts', s)).resolves.toBeNull()
    expect(s.fetch).not.toHaveBeenCalled()
  })

  it('refuses a picture over 10 MB, by its length or while reading it', async () => {
    const big = Buffer.alloc(MAX_PICTURE_BYTES + 1)
    png(1, 1).copy(big)
    const said = source({ fetch: async () => response(png(1, 1), { 'content-length': String(MAX_PICTURE_BYTES + 1) }) })
    await expect(readPicture('https://a.test/said', said)).resolves.toBeNull()
    await expect(readPicture('https://a.test/big', source({ fetch: async () => response(big) }))).resolves.toBeNull()
    const exact = Buffer.alloc(MAX_PICTURE_BYTES)
    png(1, 1).copy(exact)
    await expect(readPicture('https://a.test/exact', source({ fetch: async () => response(exact) }))).resolves.toMatchObject({ type: 'image/png' })
  })

  it('decodes data: addresses itself, and reads blob: ones in the page', async () => {
    const bytes = gif(3, 3)
    const s = source({ blob: vi.fn(async () => `data:image/gif;base64,${bytes.toString('base64')}`) })
    await expect(readPicture(`data:image/gif;base64,${bytes.toString('base64')}`, s)).resolves.toEqual({ bytes, type: 'image/gif' })
    await expect(readPicture('blob:https://a.test/1', s)).resolves.toEqual({ bytes, type: 'image/gif' })
    expect(s.blob).toHaveBeenCalledWith('blob:https://a.test/1')
    expect(s.fetch).not.toHaveBeenCalled()
    await expect(readPicture('blob:https://a.test/2', source({ blob: async () => 'data:text/html,<p>' }))).resolves.toBeNull()
    await expect(readPicture('blob:https://a.test/3', source())).resolves.toBeNull()
  })
})
