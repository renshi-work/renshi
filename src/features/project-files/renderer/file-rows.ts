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
}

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

/** A piece of text, `hit` where it matches the search. */
export interface TextPart {
  text: string
  hit: boolean
}

/**
 * A search result as it reads: the file's name and its folder, what matches the query marked. In the name when it is
 * there, else along the path (a query with "/" may cross from one to the other); letters merely in order mark nothing.
 */
export function foundParts(path: string, query: string): { name: TextPart[]; folder: TextPart[] } {
  const start = path.lastIndexOf('/') + 1
  const q = query.trim().replace(/\\/g, '/').toLowerCase()
  const text = path.toLowerCase()
  const inName = q ? text.indexOf(q, start) : -1
  const from = inName >= 0 ? inName : q ? text.indexOf(q) : -1
  const to = from + q.length
  const parts = (a: number, b: number): TextPart[] => {
    const [x, y] = from < 0 ? [b, b] : [Math.min(Math.max(from, a), b), Math.min(Math.max(to, a), b)]
    return [
      { text: path.slice(a, x), hit: false },
      { text: path.slice(x, y), hit: true },
      { text: path.slice(y, b), hit: false }
    ].filter((part) => part.text)
  }
  return { name: parts(start, path.length), folder: parts(0, Math.max(start - 1, 0)) }
}
