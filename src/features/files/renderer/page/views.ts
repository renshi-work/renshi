import { mediaKind, servedMediaType } from '../../../../shared/core/media'
import { fileExtension } from '../../shared'
import { isImageFile } from '../preview'

/** How a file shows, by its name: `text` covers all that is none of the others, text or not (its reading says). */
export type FileView = 'markdown' | 'csv' | 'text' | 'image' | 'pdf' | 'video' | 'audio'

/** Views read as text; the others load their bytes into the page by address. */
export const isTextView = (view: FileView) => view === 'markdown' || view === 'csv' || view === 'text'

/** The extension first (servers often send application/octet-stream), the MIME type for a name that says nothing. SVG and HTML are text, never rendered. */
export function fileView(name: string, mimeType = ''): FileView {
  const ext = fileExtension(name)
  if (ext === 'md' || ext === 'markdown') return 'markdown'
  if (ext === 'csv' || ext === 'tsv') return 'csv'
  if (ext === 'pdf') return 'pdf'
  if (isImageFile(name)) return 'image'
  // A format the window does not play is looked at like any file: "Not a text file".
  const player = mediaKind(name)
  if (player && player !== 'image' && servedMediaType(name)) return player
  if (ext) return 'text'
  if (mimeType === 'application/pdf') return 'pdf'
  return mimeType === 'text/csv' ? 'csv' : 'text'
}

/** "apply-promo.ts" from a path with "/". */
export const nameOf = (path: string) => path.slice(path.lastIndexOf('/') + 1)

/**
 * The one gate for what a document loads by itself (images, video, audio, posters): where `src` loads from, or "" when
 * it must not. An allow list: a path relative to the document stays inside the folder it is served from (`urlOf`, given a
 * path from that folder), and an image written into the file (`data:image/…`) as written. Never the web: the agent may
 * have been made to write an address that carries the user's data, and opening the document would send it.
 * `document`: the document's own path in that folder.
 */
export function documentMediaSrc(document: string, src: string, urlOf: (path: string) => string): string {
  const address = src.trim()
  if (/^data:image\//i.test(address)) return address
  if (/^[a-z][a-z\d+.-]*:/i.test(address) || /^[/\\]/.test(address)) return ''
  const parts = document.split('/').slice(0, -1)
  for (const written of address.split(/[?#]/)[0].split('/')) {
    const segment = safeDecode(written)
    if (segment === '' || segment === '.') continue
    // An encoded separator would make a path of its own out of one name.
    if (/[/\\]/.test(segment)) return ''
    if (segment !== '..') parts.push(segment)
    else if (!parts.pop()) return ''
  }
  return parts.length ? urlOf(parts.join('/')) : ''
}

function safeDecode(segment: string): string {
  try {
    return decodeURIComponent(segment)
  } catch {
    return segment
  }
}
