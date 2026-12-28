import { chmod, cp, lstat, mkdir, readdir, realpath, rm, stat, utimes } from 'node:fs/promises'
import type { Stats } from 'node:fs'
import { basename, extname, isAbsolute, join, posix } from 'node:path'
import { isInside } from '../../../main/platform'
import { errorMessage } from '../../../shared/core/errors'
import { insideFolder } from '../../files/main'
import { entryNameError, projectFileHidden } from '../../files/shared'
import { UPLOAD_FOLDER_MAX_BYTES, UPLOAD_FOLDER_MAX_FILES } from '../../uploads/shared'
import { isProtected } from './disk'

/**
 * Pasting files and folders copied elsewhere (the file manager, the Files tab itself) into a folder of the session's
 * folder: copies, never moves, never replaces. A name taken gets Finder's "copy" (`freeName`).
 */

/** How much one paste may copy, over all its files and folders. */
export interface PasteLimits {
  files: number
  bytes: number
}

const UPLOAD_LIMITS: PasteLimits = { files: UPLOAD_FOLDER_MAX_FILES, bytes: UPLOAD_FOLDER_MAX_BYTES }

const lstatOf = (path: string) => lstat(path).catch(() => undefined)

/** `name` with "copy" (then "copy 2", "copy 3"…) before its last extension; a folder or a dotfile keeps its name whole. */
export function copyName(name: string, folder: boolean, n: number): string {
  const ext = folder ? '' : extname(name)
  // "report copy.pdf" pasted again gives "report copy 2.pdf", not "report copy copy.pdf".
  const stem = name.slice(0, name.length - ext.length).replace(/ copy( \d+)?$/, '')
  return `${stem} copy${n > 1 ? ` ${n}` : ''}${ext}`
}

/** The first of `name`, "name copy", "name copy 2"… that nothing in `dir` has (`lstat`: a case-insensitive disk finds the other case). */
export async function freeName(dir: string, name: string, folder: boolean, from = 0): Promise<{ name: string; n: number }> {
  for (let n = from; ; n++) {
    const candidate = n === 0 ? name : copyName(name, folder, n)
    if (!(await lstatOf(join(dir, candidate)))) return { name: candidate, n }
  }
}

/**
 * Names left out of a pasted folder at any depth: git's (a `.git` would make it another repository, its files gone from
 * the session's changes) and Renshi's own folders, which the Files tab does not show.
 */
export const leftOut = (name: string) => projectFileHidden(name) || name.toLowerCase() === '.context'

/** A paste that failed after copying some of its sources: `made`, the relative paths those got, which stay. */
export class PasteError extends Error {
  constructor(
    message: string,
    readonly made: string[],
    options?: ErrorOptions
  ) {
    super(message, options)
  }
}

/** Adds up the files (anything not a folder, links included, never followed) and their bytes under `path`, stopping past `limits`. */
async function addUp(path: string, info: Stats, total: { files: number; bytes: number }, limits: PasteLimits): Promise<boolean> {
  if (!info.isDirectory()) {
    total.files++
    total.bytes += info.size
    return total.files <= limits.files && total.bytes <= limits.bytes
  }
  for (const entry of await readdir(path)) {
    if (leftOut(entry)) continue
    const child = join(path, entry)
    const childInfo = await lstatOf(child)
    if (childInfo && !(await addUp(child, childInfo, total, limits))) return false
  }
  return true
}

const megabytes = (bytes: number) => `${Math.round(bytes / (1024 * 1024)).toLocaleString('en-US')} MB`

/**
 * Copies `sources` (absolute paths) into `folder` (relative to `cwd`, "" for the top): the relative paths made, in order.
 * Refused as a whole, nothing copied, for a destination outside the folder, not a folder or git's or Renshi's; a source
 * not there, with a name the Files tab would not show, a folder pasted inside itself; more than `limits` over all of
 * them. Inside a pasted folder, `leftOut` names are not copied. A source failing midway has its new copy removed; the ones
 * done before stay, named by the `PasteError` thrown.
 */
export async function pasteEntries(cwd: string, folder: string, sources: readonly string[], limits: PasteLimits = UPLOAD_LIMITS): Promise<string[]> {
  const dest = insideFolder(cwd, folder)
  const destInfo = await stat(dest).catch(() => undefined)
  if (!destInfo) throw new Error(`${folder ? posix.basename(folder) : 'The folder'} is no longer there.`)
  if (!destInfo.isDirectory()) throw new Error(`${posix.basename(folder)} is a file.`)
  const realDest = await realpath(dest)
  if (isProtected(cwd, dest, realDest)) throw new Error('This belongs to git or to Renshi.')

  const items: { source: string; name: string; info: Stats }[] = []
  for (const source of sources) {
    const name = basename(source)
    if (!isAbsolute(source)) throw new Error(`${name} is no longer there.`)
    const info = await lstatOf(source)
    if (!info) throw new Error(`${name} is no longer there.`)
    const error = entryNameError(name, '', [], projectFileHidden)
    if (error !== null) throw new Error(error || 'Type a name.')
    if (info.isDirectory()) {
      const real = await realpath(source)
      if (real === realDest || isInside(real, realDest)) throw new Error('A folder cannot be pasted inside itself.')
    }
    items.push({ source, name, info })
  }

  const total = { files: 0, bytes: 0 }
  for (const { source, info } of items) {
    if (!(await addUp(source, info, total, limits))) {
      throw new Error(`That is more than ${limits.files.toLocaleString('en-US')} files or ${megabytes(limits.bytes)}.`)
    }
  }

  const made: string[] = []
  for (const { source, name, info } of items) {
    try {
      made.push(posix.join(folder, await copyOne(source, name, info, dest)))
    } catch (err) {
      throw new PasteError(errorMessage(err), made, { cause: err })
    }
  }
  return made
}

/** `fs.cp`'s options for copying `root`: `leftOut` names are skipped under it, never `root` itself (the top-level rules judge it). */
const cpOptions = (root: string) =>
  ({
    recursive: true,
    errorOnExist: true,
    force: false,
    verbatimSymlinks: true,
    preserveTimestamps: true,
    filter: (source: string) => source === root || !leftOut(basename(source))
  }) as const

const taken = (err: unknown) => ['EEXIST', 'ERR_FS_CP_EEXIST'].includes((err as NodeJS.ErrnoException).code ?? '')

/** Copies one source into `dest` under its first free name: that name. */
async function copyOne(source: string, name: string, info: Stats, dest: string): Promise<string> {
  const folder = info.isDirectory()
  for (let from = 0; ; ) {
    const free = await freeName(dest, name, folder, from)
    const target = join(dest, free.name)
    // A folder's name is taken first (mkdir fails when it is there), never merged into one made meanwhile.
    if (folder) {
      try {
        await mkdir(target)
      } catch (err) {
        if (!taken(err)) throw new Error(`Could not paste ${name}: ${errorMessage(err)}`, { cause: err })
        from = free.n + 1
        continue
      }
    }
    try {
      if (folder) {
        // Into the empty folder just made: what it holds, then its own mode and times.
        for (const entry of await readdir(source)) if (!leftOut(entry)) await cp(join(source, entry), join(target, entry), cpOptions(join(source, entry)))
        await chmod(target, info.mode & 0o7777)
        await utimes(target, info.atime, info.mtime)
      } else await cp(source, target, cpOptions(source))
      return free.name
    } catch (err) {
      if (!folder && taken(err)) {
        from = free.n + 1
        continue
      }
      // Only the copy this paste made goes, never what was there.
      await rm(target, { recursive: true, force: true }).catch(() => {})
      throw new Error(`Could not paste ${name}: ${errorMessage(err)}`, { cause: err })
    }
  }
}
