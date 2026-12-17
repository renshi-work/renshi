import { randomBytes } from 'node:crypto'
import { lstat, mkdir, readdir, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { containedPath } from '../../../../main/platform'
import {
  APP_FILE_MAX_BYTES,
  APP_FILES_MAX,
  APP_FILES_MAX_BYTES,
  NOT_OPENABLE,
  appFileType,
  numberedName,
  openableAppFile,
  safeAppFileName,
  type AppFile
} from '../../shared'

/**
 * SDK 1.4's files from a page (`saveFile`, `saveFiles`, `openFile`) and an item's file going into a chat. The page gives a
 * name and bytes, never a path: the bytes go only where the user picked (the Save dialog's file, the folder's new
 * files) or into Renshi's own folder for the app (a file opened). Main checks everything again here, whatever the
 * renderer let through.
 */

/** What Electron does for them (`electron.ts`): the dialogs over Renshi's window and the computer's app for a file. */
export interface PageFilesHost {
  /** Renshi's Save dialog with `name` proposed: the path picked, null when cancelled. */
  askSavePath(name: string): Promise<string | null>
  /** A folder for `count` files: its path, null when cancelled. */
  askFolder(count: number): Promise<string | null>
  /** Opens a file in the computer's app for its kind; throws its error. */
  openPath(path: string): Promise<void>
}

/** A page's file decoded: its safe name, its media type when it gave one that reads as one, its bytes. */
export interface DecodedAppFile {
  name: string
  type?: string
  bytes: Buffer
}

/** Its bytes, refused over the size or when they are not base64. */
export function decodeAppFile(file: AppFile): DecodedAppFile {
  if (typeof file?.name !== 'string' || typeof file.data !== 'string') throw new Error('A file needs a name and its data, base64.')
  if (file.data.length > Math.ceil(APP_FILE_MAX_BYTES / 3) * 4) throw new Error(`${safeAppFileName(file.name)} is over ${APP_FILE_MAX_BYTES / 1024 / 1024} MB.`)
  if (!/^[A-Za-z0-9+/]*={0,2}$/.test(file.data)) throw new Error(`${safeAppFileName(file.name)}: its data is not base64.`)
  const bytes = Buffer.from(file.data, 'base64')
  if (bytes.byteLength > APP_FILE_MAX_BYTES) throw new Error(`${safeAppFileName(file.name)} is over ${APP_FILE_MAX_BYTES / 1024 / 1024} MB.`)
  const type = appFileType(file.type)
  return { name: safeAppFileName(file.name), ...(type && { type }), bytes }
}

/** `saveFile`: the user picks where in Renshi's Save dialog (which asks before replacing a file); false when they cancel. */
export async function saveAppFile(file: AppFile, host: PageFilesHost): Promise<boolean> {
  const decoded = decodeAppFile(file)
  const path = await host.askSavePath(decoded.name)
  if (!path) return false
  await writeFile(path, decoded.bytes)
  return true
}

/**
 * `saveFiles`: in the folder the user picks, each file under its safe name, numbered when the name is taken ("report
 * 2.pdf"): nothing is written over, nor through a link (an exclusive create refuses one). False when they cancel.
 */
export async function saveAppFiles(files: AppFile[], host: PageFilesHost): Promise<boolean> {
  if (!Array.isArray(files) || !files.length) throw new Error('saveFiles needs a file at least.')
  if (files.length > APP_FILES_MAX) throw new Error(`saveFiles takes ${APP_FILES_MAX} files at most.`)
  const decoded = files.map(decodeAppFile)
  if (decoded.reduce((sum, f) => sum + f.bytes.byteLength, 0) > APP_FILES_MAX_BYTES) throw new Error(`The files are over ${APP_FILES_MAX_BYTES / 1024 / 1024} MB in all.`)
  const folder = await host.askFolder(decoded.length)
  if (!folder) return false
  for (const file of decoded) await writeNew(folder, file.name, file.bytes)
  return true
}

/** Writes `bytes` in `folder` under `name`, or its first free numbered name; the path written. */
export async function writeNew(folder: string, name: string, bytes: Uint8Array): Promise<string> {
  for (let n = 1; n < 1000; n++) {
    const path = containedPath(folder, n === 1 ? name : numberedName(name, n))
    if (!path) throw new Error('That name leads out of the folder.')
    try {
      // `wx`: created here, never an existing file nor a link.
      await writeFile(path, bytes, { flag: 'wx' })
      return path
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== 'EEXIST') throw err
    }
  }
  throw new Error(`${name}: every name is taken in that folder.`)
}

/** A file opened stays this long in the app's `opened/` folder (the computer's app may still read it), then goes. */
export const OPENED_KEPT_MS = 24 * 60 * 60 * 1000

/**
 * `openFile`: a document or a picture (`openableAppFile`), never a program, a script, an archive or an unknown kind,
 * written in a new folder of `dir` (the app's data folder's `opened/`) and opened in the computer's app for its kind.
 * The files opened more than a day ago go first.
 */
export async function openAppFile(file: AppFile, dir: string, host: PageFilesHost, now = Date.now()): Promise<void> {
  const decoded = decodeAppFile(file)
  if (!openableAppFile(decoded.name)) throw new Error(NOT_OPENABLE)
  await mkdir(dir, { recursive: true })
  if (!(await lstat(dir)).isDirectory()) throw new Error('The folder for opened files is not a folder.')
  await sweepOpened(dir, now)
  const folder = join(dir, `${now.toString(36)}-${randomBytes(6).toString('hex')}`)
  await mkdir(folder)
  const path = await writeNew(folder, decoded.name, decoded.bytes)
  await host.openPath(path)
}

/** Removes what was opened more than `OPENED_KEPT_MS` ago (each file has its own folder, named by its time). */
export async function sweepOpened(dir: string, now = Date.now()) {
  const entries = await readdir(dir).catch(() => [] as string[])
  for (const entry of entries) {
    const at = parseInt(entry.split('-')[0], 36)
    if (!Number.isFinite(at) || now - at > OPENED_KEPT_MS) await rm(join(dir, entry), { recursive: true, force: true }).catch(() => {})
  }
}

/** An item's file as the session's upload takes it (`UploadItem`'s bytes): its safe name, type and bytes, no path. */
export function appFileUpload(file: AppFile): { name: string; mimeType: string; data: Uint8Array } {
  const { name, type, bytes } = decodeAppFile(file)
  return { name, mimeType: type ?? '', data: new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength) }
}
