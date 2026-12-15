import { createHash } from 'node:crypto'
import { constants, statSync, type BigIntStats } from 'node:fs'
import { access, open, stat } from 'node:fs/promises'
import { relative, resolve } from 'node:path'
import { isInside, realTarget } from '../../../main/platform'
import { isFilesFolderName } from '../../../shared/core/legacy-names'
import { MAX_FILE, firstPart, isBinary } from '../../files/main'
import type { ProjectFile, ReadOnlyReason } from '../shared'
import { withLf } from '../../files/shared'

/** Reading a project file as it is on disk: its version, text and shape, and which ones are never edited. */

/** What is at a path now (links followed). */
export type DiskFile =
  | { kind: 'missing'; version: null; stamp: null }
  | { kind: 'binary'; version: string; stamp: string; size: number }
  /** `text`: its first part, when it is text. */
  | { kind: 'too-large'; version: string; stamp: string; size: number; text?: string }
  | {
      kind: 'text'
      version: string
      stamp: string
      size: number
      bytes: Buffer
      /** Decoded, with the file's own line endings, without its byte order mark. */
      text: string
      bom: boolean
      /** Valid UTF-8: its text gives the same bytes back. */
      utf8: boolean
      stat: BigIntStats
    }

const MISSING: DiskFile = { kind: 'missing', version: null, stamp: null }
const isGone = (error: unknown) => ['ENOENT', 'ENOTDIR'].includes((error as NodeJS.ErrnoException).code ?? '')

/** Changes with any write to the file, or another file taking its place; not proof that its contents changed. */
const stampOf = (info: BigIntStats) => `${info.dev}:${info.ino}:${info.size}:${info.mtimeNs}:${info.ctimeNs}`

/** The stamp of what is at `path` now, null when nothing is. Throws when that cannot be told (a lock, a permission). */
export async function stampAt(path: string): Promise<string | null> {
  try {
    return stampOf(await stat(path, { bigint: true }))
  } catch (error) {
    if (isGone(error)) return null
    throw error
  }
}

/** `stampAt` in one go, for the last look before a rename. */
export function stampNow(path: string): string | null {
  try {
    const info = statSync(path, { bigint: true, throwIfNoEntry: false })
    return info ? stampOf(info) : null
  } catch (error) {
    if (isGone(error)) return null
    throw error
  }
}

const hash = (data: Buffer | string) => createHash('sha256').update(data).digest('hex')
export const versionOf = (bytes: Buffer) => hash(bytes)

const BOM = Buffer.from([0xef, 0xbb, 0xbf])

/** Text as bytes of a UTF-8 file. */
export const encode = (text: string, bom: boolean) => (bom ? Buffer.concat([BOM, Buffer.from(text)]) : Buffer.from(text))

export async function readDisk(path: string): Promise<DiskFile> {
  let handle
  try {
    // Never opened before it is known to be a file: opening a named pipe would wait for its writer.
    if (!(await stat(path)).isFile()) throw new Error('That is not a file.')
    handle = await open(path, 'r')
  } catch (error) {
    if (isGone(error)) return MISSING
    throw error
  }
  try {
    const info = await handle.stat({ bigint: true })
    const stamp = stampOf(info)
    const large = async (size: number): Promise<DiskFile> => {
      const text = await firstPart(handle)
      return { kind: 'too-large', version: hash(`${info.size}:${info.mtimeNs}`), stamp, size, ...(text !== undefined && { text: withLf(text) }) }
    }
    if (info.size > MAX_FILE) return await large(Number(info.size))
    const bytes = await handle.readFile()
    if (bytes.length > MAX_FILE) return await large(bytes.length)
    const version = versionOf(bytes)
    if (isBinary(bytes)) return { kind: 'binary', version, stamp, size: bytes.length }
    const bom = bytes.subarray(0, 3).equals(BOM)
    const text = bytes.toString('utf8', bom ? 3 : 0)
    return { kind: 'text', version, stamp, size: bytes.length, bytes, text, bom, utf8: encode(text, bom).equals(bytes), stat: info }
  } finally {
    await handle.close()
  }
}

/** Why a text file is not edited, if so. `path` is as asked, inside `folder`; `real` is where it really is. */
export async function readOnlyReason(folder: string, path: string, real: string, utf8: boolean): Promise<ReadOnlyReason | undefined> {
  if (isProtected(folder, path, real)) return 'protected'
  if (!utf8) return 'encoding'
  return access(real, constants.W_OK).then(
    () => undefined,
    () => 'permission'
  )
}

/** A disk file as the contract gives it. */
export async function projectFile(folder: string, path: string, real: string, disk: DiskFile): Promise<ProjectFile> {
  if (disk.kind === 'missing') return { kind: 'missing' }
  const { version, size } = disk
  if (disk.kind === 'too-large') return { kind: 'too-large', version, size, ...(disk.text !== undefined && { text: disk.text }) }
  if (disk.kind === 'binary') return { kind: 'binary', version, size }
  const readOnly = await readOnlyReason(folder, path, real, disk.utf8)
  return { kind: 'text', text: withLf(disk.text), version, size, ...(readOnly && { readOnly }), ...(!isInside(realTarget(folder) ?? folder, real) && { linkedTo: real }) }
}

/**
 * Git's own data or Renshi's files folder (`.renshi`, its old name), at any depth, by name or through a link: what
 * git or Renshi keeps there is never edited or served as a project file (a hook or a config in `.git` runs code).
 */
export function isProtected(folder: string, path: string, real = realTarget(path) ?? path): boolean {
  const root = resolve(folder)
  return [relative(root, path), relative(realTarget(root) ?? root, real)].some((rel) => rel.split(/[\\/]/).some(isProtectedName))
}

function isProtectedName(segment: string): boolean {
  // As Windows and macOS read it: any case, and on Windows dots and spaces at the end or a stream's name left out.
  const name = segment.split(':')[0].replace(/[. ]+$/, '').toLowerCase()
  return name === '.git' || isFilesFolderName(name)
}

const turns = new Map<string, Promise<unknown>>()

/** Runs `work` once everything asked before for the same file is done, whichever session asked. `real`: where the file really is. */
export function inTurn<T>(real: string, work: () => Promise<T>): Promise<T> {
  const next = (turns.get(real) ?? Promise.resolve()).then(work)
  const settled = next.then(
    () => {},
    () => {}
  )
  turns.set(real, settled)
  void settled.then(() => {
    if (turns.get(real) === settled) turns.delete(real)
  })
  return next
}
