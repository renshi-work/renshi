import { filePath } from '@/lib/clients'
import { mediaFromHtml, nameWithoutExtension, type GivenMedia } from '@/editor'
import { isWebUrl } from '../../../shared/core/links'
import { SERVED_MEDIA } from '../../../shared/core/media'
import { fileExtension, screenshotName } from '../shared'
import { uploadsClient } from './client'

/*
 * The files of a paste or a drop, for the message box (features/uploads) and for documents. A page is given files; only
 * Electron knows the path of one from the disk, and only main those copied in the file manager.
 */

/** A file as it can be handed to main: where it is on disk, else what is in it. */
export type GivenFile = { path: string } | { name: string; mimeType: string; data: Uint8Array }

/** Chromium calls every pasted picture "image.png": those get an OS-style screenshot name instead. */
const unnamed = (file: File) => !file.name || /^image\.\w+$/i.test(file.name)

/** The extension of what a file holds: its type first, since a browser's copy is a PNG whatever it was. */
const typeOf = (file: File) =>
  Object.entries(SERVED_MEDIA.image).find(([, type]) => type === file.type)?.[0] ?? (fileExtension(file.name) || 'png')

/** Files from a drop or a paste: their paths when they have one (from disk), else their bytes. */
export async function givenFiles(files: File[]): Promise<GivenFile[]> {
  const now = new Date()
  return Promise.all(
    files.map(async (file): Promise<GivenFile> => {
      const path = filePath(file)
      if (path) return { path }
      return { name: unnamed(file) ? screenshotName(now, typeOf(file)) : file.name, mimeType: file.type, data: new Uint8Array(await file.arrayBuffer()) }
    })
  )
}

/** Files copied in the OS file manager: their paths. */
export const copiedFiles = async (): Promise<GivenFile[]> => (await uploadsClient.clipboardPaths()).map((path) => ({ path }))

/**
 * Text with its markup. Office apps (Excel, Word, Numbers, Keynote…) put a picture of the selection next to it: what was
 * copied is the text. A file manager's copy carries no markup.
 */
const isRichText = (data: DataTransfer) => !!data.getData('text/plain').trim() && (data.types.includes('text/html') || data.types.includes('text/rtf'))

/** The files a paste brings; null when what was copied is not files. */
export function pastedFiles(data: DataTransfer): Promise<GivenFile[]> | null {
  const files = [...data.files]
  if (!files.length || isRichText(data)) return null
  // A file copied in the file manager may reach the page as its icon: its real paths come first,
  // unless main found fewer than the page got (Windows only gives main the first file).
  return copiedFiles().then((copied) => (copied.length && copied.length >= files.length ? copied : givenFiles(files)))
}

// ---- for a document ---------------------------------------------------------------------------

const TAG = /<(?:"[^"]*"|'[^']*'|[^'">])*>/g

/**
 * A browser's "Copy image" gives the picture and, as markup, the `<img>` it was: its description and the file it is called
 * after. Null when the markup says anything else.
 */
export function copiedImage(html: string, text: string): { alt: string; src: string } | null {
  const body = html.replace(/<!--[^]*?-->/g, '').replace(/<(style|script|title)\b[^]*?<\/\1\s*>/gi, '')
  const images = (body.match(TAG) ?? []).filter((tag) => /^<img\b/i.test(tag))
  if (images.length !== 1 || body.replace(TAG, '').replace(/&nbsp;/g, ' ').trim()) return null
  const { alt, src } = mediaFromHtml(images[0]) ?? {}
  const words = text.trim()
  return words && !isWebUrl(words) && words !== alt ? null : { alt: alt ?? '', src: src ?? '' }
}

/** "photo" of the web address of "photo.jpg"; "" for an address that names no file. */
function namedBy(src: string): string {
  if (!/^(?:https?|file):/i.test(src) || !URL.canParse(src)) return ''
  return nameWithoutExtension(new URL(src).pathname)
}

function forDocument(file: GivenFile): GivenMedia {
  const name = 'path' in file ? (file.path.split(/[\\/]/).filter(Boolean).at(-1) ?? file.path) : file.name
  // A `#` or a `?` is part of a file's name here.
  return { media: 'path' in file ? file : { name, data: file.data }, name, alt: name.replace(/(?<=.)\.[^.\s]+$/, '') }
}

/** The files a paste or a drop brings to a document, `NoteMedia.read`. Main says which of them a document can show. */
export function mediaGiven(data: DataTransfer, way: 'paste' | 'drop'): Promise<GivenMedia[]> | null {
  const html = data.getData('text/html')
  // A piece of a document, whose media say themselves what they are.
  if (/\sdata-pm-slice\s*=/i.test(html)) return null
  const files = [...data.files]
  const image = files.length === 1 ? copiedImage(html, data.getData('text/plain')) : null
  if (image) {
    const name = namedBy(image.src)
    const extension = typeOf(files[0])
    return givenFiles(files).then(([file]) => {
      const given = forDocument('path' in file || !name ? file : { ...file, name: `${name}.${extension}` })
      return [{ ...given, alt: image.alt || given.alt }]
    })
  }
  if (way === 'drop') return files.length && !isRichText(data) ? givenFiles(files).then((given) => given.map(forDocument)) : null
  const given = pastedFiles(data)
  if (given) return given.then((all) => all.map(forDocument))
  // Nothing a page can read: maybe files copied in the file manager. ProseMirror would have done nothing with it.
  if (files.length || data.types.some((type) => type.startsWith('text/'))) return null
  return copiedFiles().then((all) => all.map(forDocument))
}
