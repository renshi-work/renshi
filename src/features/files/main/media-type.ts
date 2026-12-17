import type { MediaKind } from '../../../shared/core/media'

/** The formats a document shows, each by the extension its files are saved with. */
export type MediaExtension = 'png' | 'jpg' | 'gif' | 'webp' | 'mp4' | 'webm' | 'mp3' | 'm4a' | 'wav' | 'ogg'

/** Enough of a file to tell what it is. */
export const HEAD_BYTES = 4096

/** Formats a document does not show, by extension: what each is called in the refusal. */
const OTHERS: Readonly<Record<string, readonly [string, MediaKind]>> = {
  heic: ['HEIC', 'image'],
  heif: ['HEIC', 'image'],
  avif: ['AVIF', 'image'],
  bmp: ['BMP', 'image'],
  tif: ['TIFF', 'image'],
  tiff: ['TIFF', 'image'],
  ico: ['Icon', 'image'],
  jxl: ['JPEG XL', 'image'],
  mov: ['QuickTime', 'video'],
  mkv: ['Matroska', 'video'],
  avi: ['AVI', 'video'],
  wmv: ['Windows Media', 'video'],
  mpg: ['MPEG', 'video'],
  mpeg: ['MPEG', 'video'],
  ogv: ['Ogg', 'video'],
  flac: ['FLAC', 'audio'],
  aac: ['AAC', 'audio'],
  aif: ['AIFF', 'audio'],
  aiff: ['AIFF', 'audio'],
  wma: ['Windows Media', 'audio']
}

const INSTEAD: Record<MediaKind, string> = {
  image: 'pictures are not shown in documents. Convert it to a PNG or a JPEG.',
  video: 'videos are not played in documents. Convert it to an MP4.',
  audio: 'sounds are not played in documents. Convert it to an MP3.'
}

/** Why a document does not show a format, by its extension; undefined for one nobody would take for media. */
export function whyNotShown(extension: string): string | undefined {
  if (extension === 'svg' || extension === 'svgz') return 'SVG pictures are not shown in documents. Use a PNG.'
  const other = Object.hasOwn(OTHERS, extension) ? OTHERS[extension] : undefined
  return other && `${other[0]} ${INSTEAD[other[1]]}`
}

const VIDEO_BRAND = /^(iso[\dm]|mp4\d|avc1|hvc1|hev1|av01|dash|cmf.|M4V.|MSNV|3g[p2].|mmp4|f4v |XAVC|NDS.)$/
const AUDIO_BRAND = /^M4[AB] $/
const HEIC_BRAND = /^(hei[cxms]|hev[cxms]|mif1|msf1)$/

/** The ISO container (MP4 and its relatives): its brands say which one. */
function isoType(head: Buffer): MediaExtension | 'mov' | 'avif' | 'heic' | null {
  const text = head.toString('latin1', 0, Math.min(head.length, Math.max(16, head.readUInt32BE(0))))
  const brands = [text.slice(8, 12)]
  for (let at = 16; at + 4 <= text.length; at += 4) brands.push(text.slice(at, at + 4))
  const [major] = brands
  if (major === 'qt  ') return 'mov'
  if (major === 'avif' || major === 'avis') return 'avif'
  if (HEIC_BRAND.test(major)) return brands.some((brand) => brand === 'avif' || brand === 'avis') ? 'avif' : 'heic'
  if (AUDIO_BRAND.test(major)) return 'm4a'
  return brands.some((brand) => VIDEO_BRAND.test(brand)) ? 'mp4' : null
}

/** The DocType in the header WebM and Matroska files share. */
function ebmlType(head: Buffer): 'webm' | 'mkv' | null {
  const at = head.indexOf(Buffer.from([0x42, 0x82]))
  if (at < 0 || at + 3 > head.length) return null
  const type = head.toString('latin1', at + 3, at + 3 + (head[at + 2] & 0x7f)).replaceAll('\0', '')
  return type === 'webm' ? 'webm' : type === 'matroska' ? 'mkv' : null
}

/** The first frame header of an MP3 without tags: the sync, MPEG's layer III, and a version, bit rate and sample rate that exist. */
const isMp3Frame = ([a, b, c]: Buffer) => a === 0xff && (b & 0xe6) === 0xe2 && (b & 0x18) !== 0x08 && (c & 0xf0) !== 0xf0 && (c & 0xf0) !== 0 && (c & 0x0c) !== 0x0c

/**
 * What a file is, by its first bytes (`HEAD_BYTES`) and never by its name or what a server says: the extension of a format a
 * document shows, or of one it does not (`whyNotShown`); null when it is neither.
 */
export function mediaTypeOf(bytes: Uint8Array): MediaExtension | 'svg' | 'heic' | 'avif' | 'bmp' | 'tiff' | 'mov' | 'mkv' | 'avi' | 'ogv' | 'flac' | null {
  const head = Buffer.from(bytes.buffer, bytes.byteOffset, Math.min(bytes.byteLength, HEAD_BYTES))
  const at = (start: number, end: number) => head.toString('latin1', start, end)
  if (at(0, 8) === '\x89PNG\r\n\x1a\n') return 'png'
  if (at(0, 3) === '\xff\xd8\xff') return 'jpg'
  if (at(0, 6) === 'GIF87a' || at(0, 6) === 'GIF89a') return 'gif'
  if (at(0, 4) === 'RIFF') return ({ WEBP: 'webp', WAVE: 'wav', 'AVI ': 'avi' } as const)[at(8, 12)] ?? null
  if (head.length >= 12 && at(4, 8) === 'ftyp') return isoType(head)
  // QuickTime files from before brands start with one of their other parts.
  if (['moov', 'mdat', 'wide'].includes(at(4, 8))) return 'mov'
  if (at(0, 4) === '\x1a\x45\xdf\xa3') return ebmlType(head)
  if (at(0, 4) === 'OggS') return head.includes('\x80theora', 0, 'latin1') ? 'ogv' : 'ogg'
  if (at(0, 3) === 'ID3' || isMp3Frame(head)) return 'mp3'
  if (at(0, 4) === 'fLaC') return 'flac'
  if (at(0, 4) === 'II*\0' || at(0, 4) === 'MM\0*') return 'tiff'
  if (at(0, 2) === 'BM' && head.length > 14 && head.readUInt32LE(6) === 0) return 'bmp'
  return !isPage(head) && startsAsMarkup(head) && /<svg[\s>]/i.test(head.toString('utf8')) ? 'svg' : null
}

const startsAsMarkup = (head: Buffer) => /^\s*</.test(head.toString('utf8'))

/** A web page, where a picture was asked for. */
export const isPage = (bytes: Uint8Array) =>
  /^\s*<(!doctype\s+html|html|head|body)\b/i.test(Buffer.from(bytes.buffer, bytes.byteOffset, Math.min(bytes.byteLength, HEAD_BYTES)).toString('utf8'))
