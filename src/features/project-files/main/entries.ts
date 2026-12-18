import { randomUUID } from 'node:crypto'
import { lstat, mkdir, rename, writeFile } from 'node:fs/promises'
import type { Stats } from 'node:fs'
import { dirname, join, posix } from 'node:path'
import { insideFolder } from '../../files/main'
import { entryNameError, projectFileHidden } from '../../files/shared'
import { isProtected } from './disk'

/**
 * Creating, renaming and trashing the files and folders of a session's folder (the Files tab), on disk only: the
 * session's checks and marks are the slice's. Every path is relative to `cwd`, "/"-separated; refusals are the
 * sentences the user reads.
 */

export type EntryKind = 'file' | 'folder'

const stat = (path: string) => lstat(path).catch(() => undefined)
const what = (info: Stats) => (info.isDirectory() ? 'folder' : 'file')
const exists = (name: string, info: Stats) => new Error(`A ${what(info)} named ${name} already exists.`)

/** A new name, through the rules the field applies (main is the gate). */
function checkName(name: string, current = '') {
  const error = entryNameError(name, current, [], projectFileHidden)
  if (error !== null) throw new Error(error || 'Type a name.')
}

/** The path's names, refusing the folder itself and `.`, `..` or an empty name anywhere. */
function partsOf(rel: string): string[] {
  if (!rel) throw new Error('That is the folder this session works in.')
  const parts = rel.split('/')
  for (const part of parts) if (!part || part === '.' || part === '..') checkName(part)
  return parts
}

/** The absolute path of `rel`, refusing one leaving the folder or belonging to git or Renshi. */
function guarded(cwd: string, rel: string): string {
  const path = insideFolder(cwd, rel)
  if (isProtected(cwd, path)) throw new Error('This belongs to git or to Renshi.')
  return path
}

/** Makes an empty file or folder at `rel`, and the folders missing on the way; never replaces anything. */
export async function createEntry(cwd: string, rel: string, kind: EntryKind): Promise<void> {
  const parts = partsOf(rel)
  const path = guarded(cwd, rel)
  let at = cwd
  for (const [i, part] of parts.entries()) {
    at = join(at, part)
    const info = await stat(at)
    if (i === parts.length - 1) {
      if (info) throw exists(part, info)
      checkName(part)
    } else if (!info) checkName(part)
    else if (!info.isDirectory()) throw new Error(`${part} is a file.`)
  }
  // A link on the way may lead into git's or Renshi's folder.
  if (isProtected(cwd, dirname(path))) throw new Error('This belongs to git or to Renshi.')
  await mkdir(dirname(path), { recursive: true })
  try {
    if (kind === 'file') await writeFile(path, '', { flag: 'wx' })
    else await mkdir(path)
  } catch (err) {
    const info = (err as NodeJS.ErrnoException).code === 'EEXIST' && (await stat(path))
    if (info) throw exists(parts.at(-1)!, info)
    throw err
  }
}

/** Renames `from` to `to` in the same folder; a change of case alone goes through a temporary name. */
export async function renameEntry(cwd: string, from: string, to: string): Promise<void> {
  const before = partsOf(from)
  const after = partsOf(to)
  if (posix.dirname(from) !== posix.dirname(to)) throw new Error('Moving files is not supported.')
  const current = before.at(-1)!
  const name = after.at(-1)!
  const source = guarded(cwd, from)
  const target = guarded(cwd, to)
  const info = await stat(source)
  if (!info) throw new Error(`${current} is no longer there.`)
  checkName(name, current)
  const there = await stat(target)
  // On macOS and Windows a change of case alone finds the same entry.
  if (there && !(there.ino === info.ino && there.dev === info.dev)) throw exists(name, there)
  if (current.toLowerCase() === name.toLowerCase()) {
    // A case-insensitive disk would take the new name for the old one.
    const step = join(dirname(source), `.renshi-rename-${randomUUID()}`)
    await rename(source, step)
    await rename(step, target)
  } else await rename(source, target)
}

/** Moves `rel` to the system's trash through `trashItem` (Electron's); its refusal comes back as is, nothing is deleted for good. */
export async function trashEntry(cwd: string, rel: string, trashItem: (path: string) => Promise<void>): Promise<void> {
  const parts = partsOf(rel)
  const path = guarded(cwd, rel)
  if (!(await stat(path))) throw new Error(`${parts.at(-1)} is no longer there.`)
  await trashItem(path)
}

/** Whether `rel` is a folder now (telemetry's flag); false when it is not there. */
export async function isFolder(cwd: string, rel: string): Promise<boolean> {
  return (await stat(insideFolder(cwd, rel)))?.isDirectory() ?? false
}
