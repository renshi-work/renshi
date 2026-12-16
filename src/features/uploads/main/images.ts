import { readFile, rename, writeFile } from 'node:fs/promises'
import { extname, join } from 'node:path'
import { fileExtension } from '../../files/shared'
import { IMAGE_MAX_BYTES, IMAGE_MAX_SIDE, type Upload } from '../shared'

/** A decoded picture: as much of Electron's `NativeImage` as uploads use. */
export interface DecodedImage {
  getSize(): { width: number; height: number }
  resize(options: { width: number; height: number; quality: 'best' }): DecodedImage
  toPNG(): Buffer
  toJPEG(quality: number): Buffer
}

/** Decodes PNG and JPEG bytes (Electron's `nativeImage`, which exists in main only); null for bytes it cannot read. */
export interface ImageCodec {
  decode(data: Buffer): DecodedImage | null
}

export type ImageType = 'png' | 'jpg' | 'gif' | 'webp'

/** The image type the bytes really hold (an extension can lie: a WebP saved as .jpg); undefined when none of the four. */
export function sniffImage(data: Buffer): ImageType | undefined {
  if (data.length >= 8 && data.readUInt32BE(0) === 0x89504e47 && data.readUInt32BE(4) === 0x0d0a1a0a) return 'png'
  if (data.length >= 3 && data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff) return 'jpg'
  if (data.length >= 6 && /^GIF8[79]a$/.test(data.toString('ascii', 0, 6))) return 'gif'
  if (data.length >= 12 && data.toString('ascii', 0, 4) === 'RIFF' && data.toString('ascii', 8, 12) === 'WEBP') return 'webp'
  return undefined
}

const IMAGE_MEDIA_TYPES: Record<ImageType, 'image/png' | 'image/jpeg' | 'image/gif' | 'image/webp'> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp'
}

/** Width and height from a GIF or WebP header (nativeImage only decodes PNG and JPEG). */
function headerSize(data: Buffer, type: ImageType): { width: number; height: number } | undefined {
  if (type === 'gif' && data.length >= 10) return { width: data.readUInt16LE(6), height: data.readUInt16LE(8) }
  if (type !== 'webp' || data.length < 30) return undefined
  const chunk = data.toString('ascii', 12, 16)
  if (chunk === 'VP8X') return { width: 1 + data.readUIntLE(24, 3), height: 1 + data.readUIntLE(27, 3) }
  if (chunk === 'VP8L') {
    const bits = data.readUInt32LE(21)
    return { width: 1 + (bits & 0x3fff), height: 1 + ((bits >> 14) & 0x3fff) }
  }
  if (chunk === 'VP8 ') return { width: data.readUInt16LE(26) & 0x3fff, height: data.readUInt16LE(28) & 0x3fff }
  return undefined
}

/** Width and height of a JPEG, from its first frame header (SOF0 to SOF15, less the three markers of that range that are none). */
function jpegSize(data: Buffer): { width: number; height: number } | undefined {
  let at = 2
  while (at + 9 <= data.length && data[at] === 0xff) {
    const marker = data[at + 1]
    if (marker === 0xff) at++
    else if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) return { width: data.readUInt16BE(at + 7), height: data.readUInt16BE(at + 5) }
    else at += 2 + data.readUInt16BE(at + 2)
  }
  return undefined
}

/**
 * The type and size of an image's bytes from its header alone, for bytes nobody vouches for (a tool's result): nothing is
 * decoded. Undefined for anything but the four types, and for a header that gives no size.
 */
export function imageHeader(data: Buffer): { type: ImageType; width: number; height: number } | undefined {
  const type = sniffImage(data)
  if (!type) return undefined
  const png = type === 'png' && data.length >= 24 && data.toString('ascii', 12, 16) === 'IHDR'
  const size = png ? { width: data.readUInt32BE(16), height: data.readUInt32BE(20) } : type === 'jpg' ? jpegSize(data) : headerSize(data, type)
  return size?.width && size.height ? { type, ...size } : undefined
}

/** The decoded picture of PNG or JPEG bytes; null for the other types and for bytes the codec cannot read. */
const decode = (data: Buffer, type: ImageType, codec: ImageCodec) => (type === 'png' || type === 'jpg' ? codec.decode(data) : null)

/** Lets the main process answer IPC and paint between two encodes of a large image. */
const yieldToEventLoop = () => new Promise<void>((resolve) => setImmediate(resolve))

/**
 * The image scaled to fit `maxSide` and IMAGE_MAX_BYTES: PNG when it fits at the first size, else
 * JPEG. Encoding runs on the main process (nativeImage exists nowhere else), so it encodes as
 * little as it can: PNG once, then each JPEG pass aims straight at the byte limit, yielding between.
 */
async function encodeFitting(image: DecodedImage, maxSide: number, keepPng: boolean): Promise<{ data: Buffer; ext: 'png' | 'jpg'; width: number; height: number }> {
  const { width, height } = image.getSize()
  let scale = Math.min(1, maxSide / Math.max(width, height))
  let tryPng = keepPng
  for (;;) {
    const w = Math.max(1, Math.round(width * scale))
    const h = Math.max(1, Math.round(height * scale))
    const scaled = scale < 1 ? image.resize({ width: w, height: h, quality: 'best' }) : image
    if (tryPng) {
      tryPng = false
      const png = scaled.toPNG()
      if (png.length <= IMAGE_MAX_BYTES) return { data: png, ext: 'png', width: w, height: h }
      await yieldToEventLoop()
    }
    const jpeg = scaled.toJPEG(85)
    if (jpeg.length <= IMAGE_MAX_BYTES || Math.max(w, h) <= 1000) return { data: jpeg, ext: 'jpg', width: w, height: h }
    // Bytes grow with the area: scale by the square root of the overshoot, with a margin.
    scale *= Math.min(0.9, 0.95 * Math.sqrt(IMAGE_MAX_BYTES / jpeg.length))
    await yieldToEventLoop()
  }
}

/** Gives the upload's copy the extension `ext` (renamed on disk); the name the chip shows follows the copy the agent reads. */
async function setCopyExtension(upload: Upload, ext: ImageType) {
  if (!upload.file) return
  const stem = (name: string) => name.slice(0, name.length - extname(name).length)
  const file = `${stem(upload.file)}.${ext}`
  if (file === upload.file) return
  await rename(join(upload.dir, upload.file), join(upload.dir, file))
  upload.file = file
  upload.path = join(upload.dir, file)
  upload.name = `${stem(upload.name)}.${ext}`
  upload.mimeType = IMAGE_MEDIA_TYPES[ext]
}

const extensionType = (file: string): string => (fileExtension(file) === 'jpeg' ? 'jpg' : fileExtension(file))

/**
 * Checks an image copy's bytes and measures it: the extension is corrected to the type the bytes
 * hold (agents refuse an image whose declared type does not match), and an image larger than an
 * agent takes (IMAGE_MAX_SIDE, IMAGE_MAX_BYTES) is replaced with a scaled-down one. Bytes that are
 * no image, and a GIF or WebP that large (nativeImage cannot decode them), stay unmeasured or too
 * large: `sendsAsImage` then sends them as a path only.
 */
export async function fitImage(upload: Upload, codec: ImageCodec) {
  if (!upload.file) return
  const data = await readFile(join(upload.dir, upload.file))
  const type = sniffImage(data)
  if (!type) return
  if (type !== extensionType(upload.file)) await setCopyExtension(upload, type)
  const image = decode(data, type, codec)
  const size = image ? image.getSize() : headerSize(data, type)
  if (!size) return
  upload.image = { width: size.width, height: size.height }
  if (!image || (Math.max(size.width, size.height) <= IMAGE_MAX_SIDE && data.length <= IMAGE_MAX_BYTES)) return
  const fitted = await encodeFitting(image, IMAGE_MAX_SIDE, type === 'png')
  await setCopyExtension(upload, fitted.ext)
  await writeFile(join(upload.dir, upload.file), fitted.data)
  upload.image = { width: fitted.width, height: fitted.height, resizedFrom: { width: size.width, height: size.height, size: data.length } }
  upload.size = fitted.data.length
}

/** An image as an agent takes it inline. */
export interface AgentImage {
  data: Buffer
  type: ImageType
  mediaType: (typeof IMAGE_MEDIA_TYPES)[ImageType]
}

/**
 * An image as an agent takes it inline: its bytes and their real type, scaled down when it is larger
 * than `maxSide` or IMAGE_MAX_BYTES (in memory, nothing written). Null when it cannot be sent so
 * (no image, unreadable, or a GIF or WebP that large): the message names its path anyway.
 */
export async function fitForAgent(path: string, maxSide: number, codec: ImageCodec): Promise<AgentImage | null> {
  const data = await readFile(path).catch(() => null)
  const type = data && sniffImage(data)
  if (!data || !type) return null
  const image = decode(data, type, codec)
  const size = image ? image.getSize() : headerSize(data, type)
  if (!size) return null
  if (Math.max(size.width, size.height) <= maxSide && data.length <= IMAGE_MAX_BYTES) return { data, type, mediaType: IMAGE_MEDIA_TYPES[type] }
  if (!image) return null
  const fitted = await encodeFitting(image, maxSide, type === 'png')
  return fitted.data.length <= IMAGE_MAX_BYTES ? { data: fitted.data, type: fitted.ext, mediaType: IMAGE_MEDIA_TYPES[fitted.ext] } : null
}
