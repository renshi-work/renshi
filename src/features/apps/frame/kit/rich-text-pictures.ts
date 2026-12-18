import type { RichTextPictures } from '@renshi/app-sdk'
import type { GivenMedia, NoteMedia } from '@/editor'

/*
 * RichTextEditor's `pictures` (SDK 1.6): the picture files pasted, dropped or picked (RichTextToolbar), checked, then
 * handed to the app in base64; the text writes the address the app gives back. Renshi's NoteEditor takes them as any
 * owner's media (`NoteMedia`, editor/media-paste.ts: "Adding…" in their place, refusals reported).
 */

/** What `pictures.accept` is when the app does not say. */
export const PICTURE_TYPES = ['image/png', 'image/jpeg', 'image/gif', 'image/webp']
/** What `pictures.maxBytes` is when the app does not say: 10 MB. */
export const PICTURE_MAX_BYTES = 10 * 1024 * 1024

const TYPE_NAMES: Record<string, string> = { jpeg: 'JPEG', jpg: 'JPEG', webp: 'WebP', 'svg+xml': 'SVG', 'x-icon': 'ICO', 'vnd.microsoft.icon': 'ICO' }

/** "PNG" of "image/png". */
const typeName = (type: string) => {
  const sub = type.split('/')[1]?.toLowerCase() ?? type
  return TYPE_NAMES[sub] ?? sub.toUpperCase()
}

/** "A, B and C". */
const listed = (names: string[]) => (names.length < 2 ? (names[0] ?? '') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`)

/** "10 MB", "2.5 MB", "500 KB". */
export function sizeWords(bytes: number): string {
  const mb = bytes / (1024 * 1024)
  if (mb >= 1) return `${Math.round(mb * 10) / 10} MB`
  return `${Math.max(1, Math.round(bytes / 1024))} KB`
}

/** Why a picture is not taken, in words for the user; null when it is. */
export function pictureRefusal(file: { type: string; size: number }, accept: readonly string[] = PICTURE_TYPES, maxBytes = PICTURE_MAX_BYTES): string | null {
  const types = accept.map((t) => t.toLowerCase())
  if (!types.includes(file.type.toLowerCase())) return `Only ${listed([...new Set(types.map(typeName))])} pictures.`
  if (file.size > maxBytes) return `This picture is larger than ${sizeWords(maxBytes)}.`
  return null
}

/** Bytes in base64, in slices (one string of a whole picture's bytes as arguments would overflow the stack). */
export function toBase64(bytes: Uint8Array): string {
  let binary = ''
  for (let at = 0; at < bytes.length; at += 0x8000) binary += String.fromCharCode(...bytes.subarray(at, at + 0x8000))
  return btoa(binary)
}

/** What a paste or a drop holds, as far as pictures go. */
export type GivenData = Pick<DataTransfer, 'types' | 'getData'> & { files: ArrayLike<File> }

const TAG = /<(?:"[^"]*"|'[^']*'|[^'">])*>/g

/**
 * The picture files a paste or a drop brings, or null when it is not one of pictures (left to the editor, or to the
 * app's own drop zone: a drop holding any other file is the app's). Copied rich text whose markup carries words (an
 * office app adds a picture of the selection) is the text; a browser's "Copy image" (one `<img>`, no words) is the picture.
 */
export function givenPictures(data: GivenData): File[] | null {
  const files = Array.from(data.files)
  if (!files.length || !files.every((file) => file.type.toLowerCase().startsWith('image/'))) return null
  const html = data.getData('text/html')
  // A piece of a document (this one's, cut and pasted): its pictures say themselves what they are.
  if (/\sdata-pm-slice\s*=/i.test(html)) return null
  const words = html.replace(/<!--[^]*?-->/g, '').replace(/<(style|script|title)\b[^]*?<\/\1\s*>/gi, '').replace(TAG, '').replace(/&nbsp;/g, ' ').trim()
  if (words || (!html && data.types.includes('text/rtf') && data.getData('text/plain').trim())) return null
  return files
}

/** A picture's description in the text: its name without the extension, none for a screenshot's "image.png". */
const altOf = (name: string) => (!name || /^image\.\w+$/i.test(name) ? '' : name.replace(/(?<=.)\.[^.\s]+$/, ''))

/** Several reasons in one line: how many, then each reason once. */
export function refusedWords(reasons: readonly string[]): string {
  if (reasons.length === 1) return reasons[0]
  return `${reasons.length} pictures were not added. ${[...new Set(reasons)].join(' ')}`
}

export interface PictureMediaHost {
  /** Resolves once the app said where a picture added loads from (`PictureSources.ask`): it shows at once. */
  shown: (src: string) => Promise<unknown>
  /** Tells the user, in words (a refusal, a picture left out). */
  tell: (words: string, tone: 'refused' | 'note') => void
}

/** The editor's `NoteMedia` for an app's `pictures`, and the way its picture button adds the files picked. */
export function pictureMedia(pictures: RichTextPictures, host: PictureMediaHost): { media: NoteMedia; given: (files: File[]) => Promise<GivenMedia[]> } {
  const accept = pictures.accept?.length ? pictures.accept : PICTURE_TYPES
  const maxBytes = pictures.maxBytes ?? PICTURE_MAX_BYTES
  /** Each picture's MIME type, by what the editor hands back to `add`. */
  const types = new WeakMap<object, string>()

  /** The pictures taken, read; those refused told at once, before any is added. */
  const given = async (files: File[]): Promise<GivenMedia[]> => {
    const refused: string[] = []
    const taken: GivenMedia[] = []
    for (const file of files) {
      const refusal = pictureRefusal(file, accept, maxBytes)
      if (refusal) {
        refused.push(refusal)
        continue
      }
      const name = file.name || 'picture'
      const media = { name, data: new Uint8Array(await file.arrayBuffer()) }
      types.set(media, file.type)
      taken.push({ media, name, alt: altOf(file.name) })
    }
    if (refused.length) host.tell(refusedWords(refused), 'refused')
    return taken
  }

  const media: NoteMedia = {
    read: (data) => {
      const files = givenPictures(data)
      return files && given(files)
    },
    add: async (picture) => {
      if (!('data' in picture)) throw new Error('Only pictures from this computer can be added.')
      const name = picture.name ?? 'picture'
      const { src } = await pictures.add({ name, type: types.get(picture) ?? '', data: toBase64(picture.data) })
      if (typeof src !== 'string' || !src) throw new Error('The picture could not be added.')
      await host.shown(src)
      return { src }
    },
    onRefused: (reasons) => host.tell(refusedWords(reasons), 'refused'),
    onBrought: ({ lost }) => {
      if (lost) host.tell(lost === 1 ? '1 picture could not be pasted. Copy it by itself to add it.' : `${lost} pictures could not be pasted. Copy each one by itself to add it.`, 'note')
    },
    // Only a link's card offers to save a picture of the web, and an app's editor has none.
    onSave: () => {}
  }
  return { media, given }
}

const IMG = /<img\b(?:"[^"]*"|'[^']*'|[^'">])*>/gi
const PICTURE = /<picture\b[^]*?<\/picture\s*>/gi
/** An address on the web (or `//host/…`): a picture the app would only link to. */
const REMOTE_SRC = /\ssrc\s*=\s*["']?\s*(?:https?:)?\/\//i

/**
 * A mail editor with `pictures`: the pictures of the web a paste brings are left out (an email carries the pictures it
 * holds; one of the web shows to nobody who blocks them), and how many there were. A piece of a document (this one's,
 * cut and pasted) keeps them.
 */
export function withoutWebPictures(html: string): { html: string; left: number } {
  if (/\sdata-pm-slice\s*=/i.test(html)) return { html, left: 0 }
  let left = 0
  const out = html
    .replace(PICTURE, (tag) => (REMOTE_SRC.test(tag) || /\ssrcset\s*=\s*["']?\s*(?:https?:)?\/\//i.test(tag) ? (left++, '') : tag))
    .replace(IMG, (tag) => (REMOTE_SRC.test(tag) ? (left++, '') : tag))
  return { html: out, left }
}

export const WEB_PICTURES_LEFT_OUT = 'Pictures from the web were left out: paste or drop the picture itself.'
