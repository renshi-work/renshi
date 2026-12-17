import { describe, expect, it } from 'vitest'
import { imageHeader } from './images'

/** The type and size read off an image's first bytes, for a tool's result: nothing is decoded and no name or type is believed. */

const png = (width: number, height: number) => {
  const data = Buffer.alloc(33)
  Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex').copy(data)
  data.writeUInt32BE(width, 16)
  data.writeUInt32BE(height, 20)
  return data
}
/** A JPEG whose frame header comes after an APP0 and a Huffman table (C4, in the frame markers' range but not one). */
const jpeg = (marker: number, width: number, height: number) => {
  const frame = Buffer.from([0xff, marker, 0, 17, 8, 0, 0, 0, 0, 3])
  frame.writeUInt16BE(height, 5)
  frame.writeUInt16BE(width, 7)
  return Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 4, 1, 1, 0xff, 0xc4, 0, 5, 9, 9, 9, 0xff]), frame, Buffer.alloc(20)])
}
const gif = (width: number, height: number) => {
  const data = Buffer.from('GIF89a0000000')
  data.writeUInt16LE(width, 6)
  data.writeUInt16LE(height, 8)
  return data
}
const webp = (width: number, height: number) => {
  const data = Buffer.alloc(30)
  data.write('RIFF0000WEBPVP8X', 'ascii')
  data.writeUIntLE(width - 1, 24, 3)
  data.writeUIntLE(height - 1, 27, 3)
  return data
}

describe('imageHeader', () => {
  it('reads PNG, JPEG (baseline and progressive), GIF and WebP', () => {
    expect(imageHeader(png(1280, 800))).toEqual({ type: 'png', width: 1280, height: 800 })
    expect(imageHeader(jpeg(0xc0, 640, 480))).toEqual({ type: 'jpg', width: 640, height: 480 })
    expect(imageHeader(jpeg(0xc2, 640, 480))).toEqual({ type: 'jpg', width: 640, height: 480 })
    expect(imageHeader(gif(30, 20))).toEqual({ type: 'gif', width: 30, height: 20 })
    expect(imageHeader(webp(300, 200))).toEqual({ type: 'webp', width: 300, height: 200 })
  })

  it('refuses SVG, HTML, text and nothing', () => {
    for (const text of ['<svg xmlns="http://www.w3.org/2000/svg"/>', '<!doctype html>', 'hello', '']) expect(imageHeader(Buffer.from(text)), text).toBeUndefined()
  })

  it('refuses a header cut short, without a size or that never gives one', () => {
    expect(imageHeader(png(10, 10).subarray(0, 20))).toBeUndefined()
    expect(imageHeader(png(0, 10))).toBeUndefined()
    expect(imageHeader(Buffer.from([0xff, 0xd8, 0xff]))).toBeUndefined()
    expect(imageHeader(Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0]), Buffer.alloc(50, 0xff)]))).toBeUndefined()
    expect(imageHeader(webp(10, 10).subarray(0, 20))).toBeUndefined()
  })
})
