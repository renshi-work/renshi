import type { GitFileStatus } from '../../changes/shared'
import type { DirEntry } from '../shared'

/** The rows of the Files tree and of its search, without React. */

/** A row of the tree: a file or folder of the session's folder. */
export interface FileRow {
  key: string
  entry: DirEntry
  name: string
  /** 1 at the top. */
  level: number
  /** Set on folders. */
  expanded?: boolean
  parent: string | null
  /** Git has it, the disk does not: its row stays until the deletion is committed, and opens nothing. */
  deleted?: boolean
  /** The row of a file or folder being made: its name typed in place (`withDraft`). */
  draft?: true
}

/** A file or folder being made in `parent` ("" at the top). */
export interface Draft {
  parent: string
  kind: 'file' | 'folder'
}

export const DRAFT_KEY = 'draft:'

const byName = (a: DirEntry, b: DirEntry) => (a.dir === b.dir ? a.name.localeCompare(b.name) : a.dir ? -1 : 1)

/**
 * One folder's entries with what git says was deleted from it: the files, and the folders that went with them.
 * `deleted`: the paths git reports so.
 */
export function withDeleted(entries: DirEntry[], dir: string, deleted: readonly string[]): Array<DirEntry & { deleted?: boolean }> {
  const prefix = dir ? `${dir}/` : ''
  const known = new Set(entries.map((e) => e.path))
  const gone: Array<DirEntry & { deleted?: boolean }> = []
  for (const path of deleted) {
    if (!path.startsWith(prefix)) continue
    const [name, ...inside] = path.slice(prefix.length).split('/')
    const entry = { name, path: prefix + name, dir: inside.length > 0, deleted: true }
    if (known.has(entry.path)) continue
    known.add(entry.path)
    gone.push(entry)
  }
  return gone.length ? [...entries, ...gone].sort(byName) : entries
}

/** The rows shown: every folder in `open` with what it holds, as far as it is listed. */
export function fileRows(listed: ReadonlyMap<string, DirEntry[]>, open: ReadonlySet<string>, changes: ReadonlyMap<string, GitFileStatus>): FileRow[] {
  const deleted = [...changes].filter(([, status]) => status === 'deleted').map(([path]) => path)
  const rows: FileRow[] = []
  const walk = (dir: string, level: number, parent: string | null) => {
    const entries = listed.get(dir)
    if (!entries) return
    for (const entry of withDeleted(entries, dir, deleted)) {
      const expanded = entry.dir ? open.has(entry.path) : undefined
      rows.push({ key: entry.path, entry, name: entry.name, level, expanded, parent, deleted: entry.deleted })
      if (expanded) walk(entry.path, level + 1, entry.path)
    }
  }
  walk('', 1, null)
  return rows
}

/** The folders holding a path, the outermost first: "a/b/c.ts" → "a", "a/b". */
export function foldersOf(path: string): string[] {
  const parts = path.split('/').slice(0, -1)
  return parts.map((_, i) => parts.slice(0, i + 1).join('/'))
}

/** Of `ids` (paths), those of `path` itself or inside it (a folder): "a" holds "a" and "a/x", not "ab". */
export const underPath = (ids: readonly string[], path: string): string[] => ids.filter((id) => id === path || id.startsWith(`${path}/`))

/** The folder holding a path, "" at the top. */
export const parentOf = (path: string): string => path.split('/').slice(0, -1).join('/')

/**
 * `rows` with the row of `draft` in its folder (whose rows must be there: the caller opens it first), one level deeper:
 * a folder first among its folders, a file first among its files (after the folders and what they show).
 */
export function withDraft(rows: FileRow[], draft: Draft | null): FileRow[] {
  if (!draft) return rows
  const { parent, kind } = draft
  const at = parent ? rows.findIndex((r) => r.key === parent) : -1
  if (parent && at < 0) return rows
  const level = parent ? rows[at].level + 1 : 1
  // The parent's rows: from after it to the first row back at its level or above.
  let end = at + 1
  while (end < rows.length && rows[end].level >= level) end++
  let index = at + 1
  if (kind === 'file') {
    index = rows.findIndex((r, i) => i > at && i < end && r.level === level && !r.entry.dir)
    if (index < 0) index = end
  }
  const row: FileRow = {
    key: DRAFT_KEY,
    entry: { name: '', path: DRAFT_KEY, dir: kind === 'folder' },
    name: '',
    level,
    parent: parent || null,
    draft: true
  }
  return [...rows.slice(0, index), row, ...rows.slice(index)]
}

/**
 * Where the list's + makes a new entry: in the folder of the row with the keyboard, beside a file, else beside the open
 * file, else at the top; never in a struck folder (git's deleted one, made again by it), but in the nearest one on disk.
 */
export function createFolder(rows: readonly FileRow[], focusKey: string | null, selected: string | null): string {
  return rows.some((r) => r.key === focusKey && !r.draft) ? pasteFolder(rows, focusKey) : selected ? onDisk(rows, parentOf(selected)) : ''
}

/**
 * Where files pasted on the row `key` go: into it when it is a folder, else into the folder holding it; none (the room
 * under the rows), the top. Never into a struck folder: the nearest one on disk.
 */
export function pasteFolder(rows: readonly FileRow[], key: string | null | undefined): string {
  const row = key ? rows.find((r) => r.key === key && !r.draft) : undefined
  return onDisk(rows, row ? (row.entry.dir && !row.deleted ? row.key : parentOf(row.key)) : '')
}

/** `folder`, or the nearest folder holding it that git has not struck. */
function onDisk(rows: readonly FileRow[], folder: string): string {
  while (folder && rows.find((r) => r.key === folder)?.deleted) folder = parentOf(folder)
  return folder
}

/** The selection once `from` became `to`: the same file under its new path, or unchanged (undefined) when not under it. */
export function renamedSelection(selected: string | null, from: string, to: string): string | undefined {
  return selected && underPath([selected], from).length ? to + selected.slice(from.length) : undefined
}
