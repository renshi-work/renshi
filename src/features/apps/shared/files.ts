import { z } from 'zod'
import type { AppFile } from '@renshi/app-sdk'
import { fileExtension, OPENABLE_EXTENSIONS } from '../../files/shared'

/**
 * The files a page hands Renshi (SDK 1.4, `AppFile`): to save where the user picks (`saveFile`, `saveFiles`), to open in
 * the computer's app for its kind (`openFile`), or as an item that is a file (`AppItemData.file`, an Upload of the
 * session). The page names a file and gives its bytes, never a path: where it goes is the user's choice or Renshi's.
 */

export type { AppFile }

/** At most this many bytes a file. */
export const APP_FILE_MAX_BYTES = 50 * 1024 * 1024
/** `saveFiles`: at most this many files, and bytes in all. */
export const APP_FILES_MAX = 100
export const APP_FILES_MAX_BYTES = 200 * 1024 * 1024

/** The base64 length of `bytes` bytes, padded. */
const base64Length = (bytes: number) => Math.ceil(bytes / 3) * 4
const BASE64 = /^[A-Za-z0-9+/]*={0,2}$/

/** A file as a page sends it: a name, a media type, its bytes as base64 (checked again in main as they are decoded). */
export const appFileSchema = z.object({
  name: z.string().max(1_000),
  type: z.string().max(200).optional(),
  data: z
    .string()
    .max(base64Length(APP_FILE_MAX_BYTES), `is over ${APP_FILE_MAX_BYTES / 1024 / 1024} MB`)
    .refine((data) => BASE64.test(data) && data.length % 4 !== 1, 'is not base64')
})

/** `saveFiles`' files: one at least, under the count and the bytes in all. */
export const appFilesSchema = z
  .array(appFileSchema)
  .min(1)
  .max(APP_FILES_MAX)
  .refine((files) => files.reduce((sum, f) => sum + f.data.length, 0) <= base64Length(APP_FILES_MAX_BYTES), `are over ${APP_FILES_MAX_BYTES / 1024 / 1024} MB in all`)

/** A name's longest form, in UTF-8 bytes: file systems take 255. */
const NAME_BYTES = 240
/** A kept extension's longest form. */
const EXTENSION_CHARS = 20
/** Control characters, and the marks that turn text around ("invoice<U+202E>fdp.exe" shows as "invoiceexe.pdf"). */
// eslint-disable-next-line no-control-regex
const HIDDEN = /[\u0000-\u001f\u007f-\u009f\u061c\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g
/** Path separators and what Windows refuses in a name. */
const RESERVED = /[/\\:*?"<>|]/g
/** Windows' device names, refused as a file's name whatever its extension. */
const DEVICE = /^(con|prn|aux|nul|com\d|lpt\d)(\..*)?$/i

const utf8 = (text: string) => new TextEncoder().encode(text).length

/** Cut to `bytes` UTF-8 bytes, never in the middle of a character. */
function cutTo(text: string, bytes: number): string {
  let out = ''
  let used = 0
  for (const char of text) {
    used += utf8(char)
    if (used > bytes) break
    out += char
  }
  return out
}

/**
 * A page's name for a file made safe to write: no folder in it (separators and `..` become plain characters), no hidden
 * file (leading dots go), none of the characters that hide or turn text around, nothing Windows refuses (its device
 * names, a trailing dot or space), at most 240 bytes with its extension kept. "file" when nothing is left.
 */
export function safeAppFileName(name: string): string {
  let clean = name.normalize('NFC').replace(HIDDEN, '').replace(RESERVED, '_').trim()
  clean = clean.replace(/^[.\s]+/, '').replace(/[.\s]+$/, '')
  if (DEVICE.test(clean)) clean = `_${clean}`
  if (utf8(clean) > NAME_BYTES) {
    const dot = clean.lastIndexOf('.')
    const ext = dot > 0 && clean.length - dot <= EXTENSION_CHARS + 1 ? clean.slice(dot) : ''
    clean = cutTo(clean.slice(0, clean.length - ext.length), NAME_BYTES - utf8(ext)).trimEnd() + ext
  }
  return clean || 'file'
}

/** The n-th name for a file whose name is taken in a folder: "report 2.pdf", "report 3.pdf"… */
export function numberedName(name: string, n: number): string {
  const dot = name.lastIndexOf('.')
  return dot > 0 ? `${name.slice(0, dot)} ${n}${name.slice(dot)}` : `${name} ${n}`
}

/** What a page may open in the computer's app: documents and pictures of `OPENABLE_EXTENSIONS`, never an archive (it may hold a program). */
export function openableAppFile(name: string): boolean {
  const ext = fileExtension(safeAppFileName(name))
  return ext !== 'zip' && OPENABLE_EXTENSIONS.has(ext)
}

/** `openFile`'s refusal of another kind, a sentence the page can show. */
export const NOT_OPENABLE = 'Renshi opens only documents and pictures from an app. Save it to open it.'

/** A media type as people write them (`application/pdf`), else undefined: what an item's file is uploaded as. */
export function appFileType(type: string | undefined): string | undefined {
  const clean = type?.trim().toLowerCase()
  return clean && /^[a-z0-9][\w.+-]*\/[a-z0-9][\w.+-]*$/.test(clean) && clean.length <= 100 ? clean : undefined
}
