import type { ArtifactEntry } from './types'

/** A name beside the one being renamed, in the same folder: a file, a folder, or a deleted file's row (`gone`, its history kept). */
export interface EntrySibling {
  name: string
  type: 'file' | 'dir'
}

/** Names the list never shows (`store.ts` walks past them), so a file renamed to one would vanish. */
const HIDDEN = new Set(['node_modules', '.git'])
/** Names Windows keeps for devices, with or without an extension. */
const RESERVED = /^(con|prn|aux|nul|com[0-9¹²³]|lpt[0-9¹²³])(\..*)?$/i
// eslint-disable-next-line no-control-regex
const NOT_ON_WINDOWS = /[<>:"|?*\u0000-\u001f]/

/**
 * Why `name` cannot be the new name of the file or folder now called `current`, beside `siblings` (the other names of
 * its folder, the gone rows included), as the rename dialog shows it under the field; main checks again.
 * - `''`: empty or unchanged: Rename is off, with no message;
 * - a message: Rename is off, the message under the field;
 * - `null`: the name is fine.
 * A name that differs from `current` only by case is fine (on its own: renamed through a temporary name).
 */
export function entryNameError(name: string, current: string, siblings: readonly EntrySibling[]): string | null {
  if (!name.trim() || name === current) return ''
  if (/[\\/]/.test(name)) return 'A name cannot contain / or \\.'
  if (name.startsWith('.') || HIDDEN.has(name)) return 'This name would hide it from the list.'
  if (RESERVED.test(name) || /[. ]$/.test(name) || NOT_ON_WINDOWS.test(name)) return 'This name is not allowed on Windows.'
  // macOS and Windows see "Plan.md" and "plan.md" as one name.
  const taken = siblings.find((s) => s.name.toLowerCase() === name.toLowerCase() && s.name !== current)
  if (taken) return `A ${taken.type === 'dir' ? 'folder' : 'file'} named ${taken.name} already exists.`
  return null
}

/**
 * The other names in `file`'s folder, from a folder artifact's `entries` ("/"-separated paths), the gone rows included:
 * a gone row deeper down counts its folder as taken.
 */
export function entrySiblings(entries: readonly Pick<ArtifactEntry, 'path' | 'type'>[], file: string): EntrySibling[] {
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
