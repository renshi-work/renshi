import { extname, resolve, sep } from 'node:path'
import { containedPath } from '../../../main/platform'
import { isFilesFolderName } from '../../../shared/core/legacy-names'

export { CommentThreads, sentComment } from './comments'
export { anchorBrief, commentsSection } from './comments-text'
export { MAX_ENTRIES, folderEntries } from './folder-entries'
export { MEDIA_MAX_BYTES, addMedia, type MediaHome, type WebGet } from './media'
export { MAX_FILE, firstPart, insideFolder, isBinary, isUtf8, readFileContent } from './read'
export { serveFile } from './serve'
export { UnsavedFiles } from './unsaved'

/** A server-suggested or user-given file name made safe to save: no folders, no hidden files, a sane length. */
export function sanitizeFilename(name: string): string {
  let clean = name.replace(/[/\\:\0]/g, '_').replace(/^[.\s]+/, '').trim()
  if (clean.length > 200) {
    const ext = extname(clean).slice(0, 20)
    clean = clean.slice(0, 200 - ext.length) + ext
  }
  return clean || 'download'
}

/**
 * The name a file is saved under in a folder that also holds the folder's own record
 * (download.json, upload.json): its own, made safe, with a "_" in front when it is the record's
 * name (compared case-insensitively, as macOS and Windows do), so neither overwrites the other.
 */
export function nameBesideRecord(name: string, record: string): string {
  const file = sanitizeFilename(name)
  return file.toLowerCase() === record ? `_${file}` : file
}

/**
 * The path of `file` in a folder the session keeps (under a `.renshi` folder, or its old name: `FILES_FOLDERS`), refusing anything that leads out of it,
 * links included (the agent can write there): session files are read back from disk, so a name in them is never
 * trusted blindly. `what` names the folder in the refusal.
 */
export function keptFile(dir: string, file: string, what = 'the artifact'): string {
  const folder = resolve(dir)
  const path = folder.split(sep).some(isFilesFolderName) ? containedPath(folder, file, { real: true }) : undefined
  if (!path) throw new Error(`That file is not part of ${what}.`)
  return path
}
