import { constants, copyFileSync, cpSync, existsSync, mkdirSync, statSync } from 'node:fs'
import { extname, join } from 'node:path'
import { mediaKind, servedMediaType } from '../../../../shared/core/media'
import { retryLocked } from '../../../../main/platform'
import { sanitizeFilename } from '../../../files/main'
import type { AppItem, AppItemData } from '../../shared'
import { existingAppFile, type AppFileRoots } from './app-files'

/**
 * The files and the picture an app's item brings (`AppItemData.files`, `image`): copied beside its item.json in
 * `files/` as it is attached, so the agent reads them where the session's files are and they stay what they were when the
 * app cleans up. The item then names its copies, relative to its folder. A file that cannot come (gone, too big, not
 * the app's) is left out and said so: the user still gets the item.
 */

const MB = 1024 * 1024
export const ITEM_FILES = { count: 10, bytes: 50 * MB, total: 100 * MB, image: 8 * MB } as const

const FOLDER = 'files'

/** What will be copied: checked before anything is written. */
export interface ItemFilesPlan {
  copies: { from: string; name: string }[]
  files: string[]
  image?: string
  /** One line per file left out: its name, then why. */
  leftOut: string[]
}

const baseName = (path: string) => path.split(/[/\\]/).pop() || path
/** A name of its own in the folder, on one line; names are compared without case, as macOS and Windows do. */
function freeName(path: string, taken: Set<string>): string {
  const name = sanitizeFilename(baseName(path).replace(/[\p{Cc}\p{Zl}\p{Zp}]+/gu, ' '))
  const ext = extname(name)
  let free = name
  for (let n = 2; taken.has(free.toLowerCase()); n++) free = `${name.slice(0, name.length - ext.length)}-${n}${ext}`
  taken.add(free.toLowerCase())
  return free
}

/** `places`: the app's folders where the item comes from, then where it goes (a path may be of either session). */
export function planItemFiles(item: Pick<AppItemData, 'files' | 'image'>, places: AppFileRoots[]): ItemFilesPlan {
  const plan: ItemFilesPlan = { copies: [], files: [], leftOut: [] }
  const taken = new Set<string>()
  const copied = new Map<string, string>()
  let total = 0
  const find = (path: string): string => {
    let first: unknown
    for (const roots of places) {
      try {
        return existingAppFile(roots, path)
      } catch (err) {
        first ??= err
      }
    }
    throw first
  }
  const take = (path: string, max: number): string => {
    const from = find(path)
    const before = copied.get(from)
    if (before) return before
    const { size } = statSync(from)
    if (size > max) throw new Error(`it is over ${max / MB} MB.`)
    if (total + size > ITEM_FILES.total) throw new Error(`the files are over ${ITEM_FILES.total / MB} MB together.`)
    total += size
    const name = freeName(path, taken)
    plan.copies.push({ from, name })
    const kept = `${FOLDER}/${name}`
    copied.set(from, kept)
    return kept
  }
  const leave = (path: string, err: unknown) => plan.leftOut.push(`${freeName(path, new Set())}: ${(err instanceof Error ? err.message : String(err)).replace(/\s+/g, ' ')}`)

  const { files = [], image } = item
  for (const path of files.slice(0, ITEM_FILES.count)) {
    try {
      const kept = take(path, ITEM_FILES.bytes)
      if (!plan.files.includes(kept)) plan.files.push(kept)
    } catch (err) {
      leave(path, err)
    }
  }
  for (const path of files.slice(ITEM_FILES.count)) leave(path, `an item brings ${ITEM_FILES.count} files at most.`)
  if (image) {
    try {
      const from = find(image)
      if (mediaKind(from) !== 'image' || !servedMediaType(from)) throw new Error('its picture is a png, a jpeg, a gif or a webp.')
      if (statSync(from).size > ITEM_FILES.image) throw new Error(`its picture is ${ITEM_FILES.image / MB} MB at most.`)
      plan.image = take(image, ITEM_FILES.image)
    } catch (err) {
      leave(image, err)
    }
  }
  return plan
}

/** Copies them into the item's folder (a clone where the disk can), and names them as the item keeps them. */
export function copyItemFiles(dir: string, { copies, files, image, leftOut }: ItemFilesPlan): Pick<AppItem, 'leftOut'> & { kept: Pick<AppItemData, 'files' | 'image'> } {
  if (copies.length) retryLocked(() => mkdirSync(join(dir, FOLDER), { recursive: true }))
  for (const { from, name } of copies) copyFileSync(from, join(dir, FOLDER, name), constants.COPYFILE_FICLONE)
  return { kept: { ...(files.length && { files }), ...(image && { image }) }, ...(leftOut.length && { leftOut }) }
}

/** An item taken to another session's folder brings its copies. */
export function moveItemFiles(from: string, to: string) {
  if (existsSync(join(from, FOLDER))) cpSync(join(from, FOLDER), join(to, FOLDER), { recursive: true })
}
