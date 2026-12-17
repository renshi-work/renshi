import { closeSync, copyFileSync, existsSync, fchmodSync, fsyncSync, mkdirSync, openSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { basename, dirname, join } from 'node:path'

/**
 * JSON files whose loss is the user's data (settings, projects, secrets, transcripts, notes…). Writes go to a temp
 * file, flushed to disk, then renamed over the file: a crash or a power cut leaves the old file or the new one,
 * never half of one. A file that will not parse, or has the wrong shape, is renamed aside to
 * `<name>.corrupt-<time>` before anything can overwrite it (the newest 3 per file are kept), and the caller gets
 * its fallback: Renshi always launches, and the user's data is never written over.
 */

/** A file kept aside because it could not be read. `aside` is unset when even a copy failed. */
export interface CorruptFile {
  file: string
  aside?: string
  error: unknown
}

let onCorrupt: (problem: CorruptFile) => void = () => {}

/** Who hears about a file kept aside (main's index.ts: the launch dialog and the crash reports). */
export function setCorruptListener(listener: (problem: CorruptFile) => void): void {
  onCorrupt = listener
}

const KEEP_ASIDE = 3

/**
 * Renames `file` aside as `<file>.corrupt-<time>` (a copy when the rename is refused) and tells the listener. Used
 * by `readJson`, and by callers whose own reading of a parsed file failed (a settings migration that throws).
 * Returns the copy's path; undefined when the file is missing or nothing could be kept.
 */
export function keepAside(file: string, error: unknown): string | undefined {
  if (!existsSync(file)) return undefined
  let aside: string | undefined = `${file}.corrupt-${Date.now()}`
  for (let n = 2; existsSync(aside); n++) aside = `${file}.corrupt-${Date.now()}-${n}`
  try {
    renameSync(file, aside)
  } catch {
    try {
      copyFileSync(file, aside)
    } catch (err) {
      console.error(`Could not keep a copy of ${file}:`, err)
      aside = undefined
    }
  }
  console.error(`Unreadable ${file}${aside ? `, kept as ${basename(aside)}` : ''}:`, error)
  pruneAside(file)
  onCorrupt({ file, aside, error })
  return aside
}

/** Only the newest copies of one file stay. */
function pruneAside(file: string) {
  const prefix = `${basename(file)}.corrupt-`
  const time = (name: string) => Number(name.slice(prefix.length).split('-')[0]) || 0
  try {
    const copies = readdirSync(dirname(file))
      .filter((name) => name.startsWith(prefix))
      .sort((a, b) => time(b) - time(a) || b.localeCompare(a))
    for (const old of copies.slice(KEEP_ASIDE)) rmSync(join(dirname(file), old), { force: true })
  } catch (err) {
    console.error(`Could not prune the copies of ${file}:`, err)
  }
}

export interface ReadJsonOptions<T> {
  /** What a missing or unreadable file reads as. */
  fallback: T
  /** The shape the file must have (a shape check only, never a full schema: a newer Renshi's file must still pass). */
  guard: (value: unknown) => boolean
  /** A cache whose loss costs nothing: an unreadable file is only logged, never kept aside or reported. */
  cache?: boolean
}

/** The parsed file, or `fallback` when it is missing or unreadable (then kept aside, unless it is a cache). */
export function readJson<T>(file: string, { fallback, guard, cache }: ReadJsonOptions<T>): T {
  let text: string
  try {
    text = readFileSync(file, 'utf8')
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return fallback
    console.error(`Could not read ${file}:`, err)
    return fallback
  }
  let error: unknown
  try {
    const value: unknown = JSON.parse(text)
    if (guard(value)) return value as T
    error = new Error('Unexpected shape')
  } catch (err) {
    error = err
  }
  if (cache) console.error(`Unreadable cache ${file}, starting afresh:`, error)
  else keepAside(file, error)
  return fallback
}

export interface WriteOptions {
  /** POSIX permissions, given to the file on every save (secrets: 0o600). */
  mode?: number
  /** Indentation, for files people may open. */
  space?: number
  /** Windows' in-place fallback when the rename is refused; tests set it, others leave the OS's. */
  windows?: boolean
}

/** Writes `data` next to the file, flushes it, then renames it over the file. */
export function writeFileAtomic(file: string, data: string | Uint8Array, { mode, windows = process.platform === 'win32' }: WriteOptions = {}): void {
  mkdirSync(dirname(file), { recursive: true })
  const temp = `${file}.${process.pid}.tmp`
  const fd = openSync(temp, 'w', mode)
  try {
    if (mode !== undefined && !windows) fchmodSync(fd, mode)
    // Not writeSync: it may write a part of a large one.
    writeFileSync(fd, data)
    fsyncSync(fd)
  } finally {
    closeSync(fd)
  }
  try {
    renameSync(temp, file)
  } catch (err) {
    // Windows refuses to replace a file another process (an antivirus, a search indexer) holds open.
    if (!windows) {
      rmSync(temp, { force: true })
      throw err
    }
    writeFileSync(file, data, { mode })
    rmSync(temp, { force: true })
  }
}

/** `writeFileAtomic` of the value as JSON. */
export function writeJsonAtomic(file: string, value: unknown, options: WriteOptions = {}): void {
  writeFileAtomic(file, JSON.stringify(value, null, options.space), options)
}

/** Shape guards for `readJson`. */
export const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)
export const isArray = (value: unknown): value is unknown[] => Array.isArray(value)
