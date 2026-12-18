import { isFilesFolderName } from '../../../shared/core/legacy-names'
import type { FolderEntry } from './types'

/** A name beside the one being renamed, in the same folder: a file, a folder, or a deleted file's row (`gone`, its history kept). */
export interface EntrySibling {
  name: string
  type: 'file' | 'dir'
}

/** Names Artifacts' list never shows (its store walks past them), so a file renamed to one would vanish. */
const ARTIFACTS_HIDDEN = new Set(['node_modules', '.git'])
/** Artifacts' rule: a dot file, `node_modules` or `.git` would leave the list. */
export const artifactsHidden = (name: string) => name.startsWith('.') || ARTIFACTS_HIDDEN.has(name)
/** The Files tab's rule: it lists dot files and `node_modules`, never `.git`, `.DS_Store` or Renshi's own folder. */
export function projectFileHidden(name: string): boolean {
  const lower = name.toLowerCase()
  return lower === '.git' || lower === '.ds_store' || isFilesFolderName(lower)
}

/** Names Windows keeps for devices, with or without an extension. */
const RESERVED = /^(con|prn|aux|nul|com[0-9¹²³]|lpt[0-9¹²³])(\..*)?$/i
// eslint-disable-next-line no-control-regex
const NOT_ON_WINDOWS = /[<>:"|?*\u0000-\u001f]/
const SLASH = 'A name cannot contain / or \\.'

/** The rules on one name alone (no clash): `''` when empty, else a message, else null. */
function segmentError(name: string, hidden: (name: string) => boolean): string | null {
  if (!name.trim()) return ''
  if (/[\\/]/.test(name)) return SLASH
  // "." and ".." end with a dot: refused as Windows does, unless the rule hides them first.
  if (hidden(name)) return 'This name would hide it from the list.'
  if (RESERVED.test(name) || /[. ]$/.test(name) || NOT_ON_WINDOWS.test(name)) return 'This name is not allowed on Windows.'
  return null
}

const clash = (name: string, siblings: readonly EntrySibling[], current?: string) => {
  // macOS and Windows see "Plan.md" and "plan.md" as one name.
  const taken = siblings.find((s) => s.name.toLowerCase() === name.toLowerCase() && s.name !== current)
  return taken ? `A ${taken.type === 'dir' ? 'folder' : 'file'} named ${taken.name} already exists.` : null
}

/**
 * Why `name` cannot be the new name of the file or folder now called `current`, beside `siblings` (the other names of
 * its folder, the gone rows included), as the name field shows it under itself; main checks again.
 * - `''`: empty or unchanged: Enter is off, with no message;
 * - a message: Enter is off, the message under the field;
 * - `null`: the name is fine.
 * A name that differs from `current` only by case is fine (on its own: renamed through a temporary name). `hidden` is
 * the list's rule (`artifactsHidden` by default, `projectFileHidden` for the Files tab).
 */
export function entryNameError(
  name: string,
  current: string,
  siblings: readonly EntrySibling[],
  hidden: (name: string) => boolean = artifactsHidden
): string | null {
  if (name === current) return ''
  return segmentError(name, hidden) ?? clash(name, siblings, current)
}

/**
 * Why `value`, typed to create a file or folder in a folder holding `siblings`, cannot be made: it may be a path
 * (`base/reset.css`), whose missing folders are made. Each part goes through the rules of `entryNameError`; an empty
 * part (a leading, trailing or double `/`) gives `''`. The first part clashes only when it is the last one or names a
 * file: an existing folder is gone into. Deeper clashes are main's to report.
 */
export function newEntryPathError(value: string, siblings: readonly EntrySibling[], hidden: (name: string) => boolean): string | null {
  if (!value.trim()) return ''
  if (value.includes('\\')) return SLASH
  const parts = value.split('/')
  for (const part of parts) {
    const error = segmentError(part, hidden)
    if (error !== null) return error
  }
  if (parts.length === 1) return clash(parts[0], siblings)
  const file = siblings.find((s) => s.type === 'file' && s.name.toLowerCase() === parts[0].toLowerCase())
  return file ? clash(parts[0], [file]) : null
}

/**
 * The other names in `file`'s folder, from a folder's `entries` ("/"-separated paths), the gone rows included:
 * a gone row deeper down counts its folder as taken.
 */
export function entrySiblings(entries: readonly Pick<FolderEntry, 'path' | 'type'>[], file: string): EntrySibling[] {
  const slash = file.lastIndexOf('/')
  const prefix = slash < 0 ? '' : file.slice(0, slash + 1)
  const own = file.slice(slash + 1)
  const siblings = new Map<string, EntrySibling>()
  for (const e of entries) {
    if (!e.path.startsWith(prefix)) continue
    const rest = e.path.slice(prefix.length)
    const name = rest.split('/')[0]
    if (!name || name === own || siblings.has(name)) continue
    siblings.set(name, { name, type: rest.includes('/') ? 'dir' : e.type })
  }
  return [...siblings.values()]
}
