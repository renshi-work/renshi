import { constants, existsSync } from 'node:fs'
import { copyFile, mkdtemp, readFile, rm } from 'node:fs/promises'
import { basename, join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'

/**
 * Reading a browser's files without writing to its folder. Its SQLite databases are copied, with their `-wal` and
 * `-journal`, into a temporary folder of ours and read there (opening one in place could write its `-shm` or roll a
 * journal back; the browser also holds them); the copies are deleted however the read ends. JSON files are read as
 * they are: the browser replaces them whole.
 */

/** Runs `read` on a copy of each database (null: missing), then deletes the copies. */
export async function withCopies<T>(tmp: string, files: string[], read: (copies: (string | null)[]) => T | Promise<T>): Promise<T> {
  const folder = await mkdtemp(join(tmp, 'renshi-chrome-'))
  try {
    const copies = await Promise.all(
      files.map(async (file, i) => {
        if (!existsSync(file)) return null
        // Numbered, so two profiles' "Cookies" never meet.
        const target = join(folder, `${i}-${basename(file)}`)
        await copyFile(file, target, constants.COPYFILE_FICLONE)
        for (const suffix of ['-wal', '-journal']) {
          if (existsSync(file + suffix)) await copyFile(file + suffix, target + suffix, constants.COPYFILE_FICLONE)
        }
        return target
      })
    )
    return await read(copies)
  } finally {
    await rm(folder, { recursive: true, force: true })
  }
}

/** Opens a copy (`withCopies`), runs `read`, closes it. */
export function withDb<T>(copy: string, read: (db: DatabaseSync) => T): T {
  const db = new DatabaseSync(copy)
  try {
    return read(db)
  } finally {
    db.close()
  }
}

/** Whether a table has a column (Chromium adds them over versions). */
export function hasColumn(db: DatabaseSync, table: string, column: string): boolean {
  return (db.prepare(`pragma table_info(${table})`).all() as { name: string }[]).some((c) => c.name === column)
}

/** A JSON file, or undefined when it is missing or doesn't parse. */
export async function readJson(file: string): Promise<unknown> {
  try {
    return JSON.parse((await readFile(file, 'utf8')).replace(/^\uFEFF/, '')) as unknown
  } catch {
    return undefined
  }
}

export const obj = (value: unknown): Record<string, unknown> | undefined =>
  value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : undefined
export const str = (value: unknown): string | undefined => (typeof value === 'string' && value.trim() ? value : undefined)

/** Whether an error is the OS refusing to let us read (macOS's file protection, a folder's permissions). */
export function refused(err: unknown): boolean {
  const code = (err as { code?: unknown } | null)?.code
  return code === 'EPERM' || code === 'EACCES'
}
