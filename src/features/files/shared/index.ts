/**
 * General helpers for the files a session keeps (downloads, uploads, artifacts), in every process.
 */

export type * from './types'
export type * from './comments'
export type * from './media'
export { lineEdits, lineEnding, mergeEdits, withEndingsOf, withLf, type LineEdit } from './merge'
export { anchorLabel, isPending, isUnresolved } from './comments'
export {
  artifactsHidden,
  entryNameError,
  entrySiblings,
  newEntryPathError,
  projectFileHidden,
  type EntrySibling
} from './entry-name'

/**
 * Document, data and image types a file the session keeps may be opened with the default app.
 * Anything else (programs, scripts, installers…) only gets "Show in Finder": such a file is never
 * executed by us.
 */
export const OPENABLE_EXTENSIONS = new Set([
  'pdf',
  'png',
  'jpg',
  'jpeg',
  'gif',
  'webp',
  'txt',
  'csv',
  'tsv',
  'json',
  'xml',
  'md',
  'log',
  'xlsx',
  'xls',
  'docx',
  'doc',
  'pptx',
  'ppt',
  'zip'
])

/** "csv" from "report.CSV"; empty without one. */
export function fileExtension(name: string): string {
  const dot = name.lastIndexOf('.')
  return dot > 0 ? name.slice(dot + 1).toLowerCase() : ''
}

/** A file Renshi may open with the default app (OPENABLE_EXTENSIONS). */
export const isOpenableFile = (name: string) => OPENABLE_EXTENSIONS.has(fileExtension(name))

export function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)} MB`
  return `${(bytes / 1024 / 1024 / 1024).toFixed(1)} GB`
}

/** "Screenshot 2026-11-23 at 09.14.png", in local time, like the OS names screenshots. */
export function screenshotName(at: Date, ext = 'png'): string {
  const pad = (n: number) => String(n).padStart(2, '0')
  return `Screenshot ${at.getFullYear()}-${pad(at.getMonth() + 1)}-${pad(at.getDate())} at ${pad(at.getHours())}.${pad(at.getMinutes())}.${ext}`
}
