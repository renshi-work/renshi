import { readdirSync } from 'node:fs'
import { basename, join, relative, sep } from 'node:path'
import { git } from '../../../main/platform/git'
import { mentionRank } from '../../../shared/core/mentions'
import { FILES_FOLDERS } from '../../../shared/core/legacy-names'
import type { FileMatch, FoundFiles } from '../shared'
import { listed } from './list'

/** How long a folder's file list is reused while the user types. */
const CACHE_MS = 10_000
/** A folder outside git is walked to at most this many entries. */
const WALK_MAX = 20_000
/** Never offered by the @ menu: Renshi's own folders, and what a folder outside git certainly does not want mentioned. */
const SKIPPED = new Set(['.git', ...FILES_FOLDERS, '.context', 'node_modules', '.DS_Store'])
/** Never walked, outside git (the Files tab lists a `.context`). */
const UNWALKED = new Set([...SKIPPED].filter((name) => name !== '.context'))
/** The Files tab's search shows at most this many files. */
const FOUND_MAX = 200

interface Listing {
  at: number
  /** Every file git does not ignore, "/"-separated. */
  files: Promise<string[]>
  /** What the @ menu offers of them, with the folders holding it. */
  entries: Promise<Array<Omit<FileMatch, 'path'>>>
}

const listings = new Map<string, Listing>()

/** Every file of `root` git does not ignore (new, uncommitted files included), "/"-separated. */
async function gitEntries(root: string): Promise<string[] | null> {
  try {
    const out = await git(root, ['ls-files', '--cached', '--others', '--exclude-standard', '-z'], 15_000)
    return out.split('\0').filter(Boolean)
  } catch {
    return null
  }
}

/** A folder outside git: walked breadth-first, links not followed. */
function walk(root: string): string[] {
  const files: string[] = []
  const queue = ['']
  while (queue.length && files.length < WALK_MAX) {
    const dir = queue.shift()!
    let entries
    try {
      entries = readdirSync(join(root, dir), { withFileTypes: true })
    } catch {
      continue
    }
    for (const e of entries) {
      if (UNWALKED.has(e.name)) continue
      const rel = dir ? `${dir}/${e.name}` : e.name
      if (e.isDirectory()) queue.push(rel)
      else if (e.isFile()) files.push(rel)
    }
  }
  return files
}

/** Files and the folders holding them. */
function withFolders(files: string[]): Array<Omit<FileMatch, 'path'>> {
  const folders = new Set<string>()
  const entries: Array<Omit<FileMatch, 'path'>> = []
  for (const file of files) {
    if (file.split('/').some((part) => SKIPPED.has(part))) continue
    entries.push({ file, type: 'file' })
    let dir = file.lastIndexOf('/')
    while (dir > 0) {
      const folder = file.slice(0, dir)
      if (folders.has(folder)) break
      folders.add(folder)
      dir = folder.lastIndexOf('/')
    }
  }
  for (const folder of folders) entries.push({ file: folder, type: 'dir' })
  return entries
}

function list(root: string): Listing {
  const cached = listings.get(root)
  if (cached && Date.now() - cached.at < CACHE_MS) return cached
  const files = gitEntries(root).then((found) => found ?? walk(root))
  const listing = { at: Date.now(), files, entries: files.then(withFolders) }
  listings.set(root, listing)
  return listing
}

/**
 * The Files tab's search: the files of the session's folder whose path matches `query`, best first as in the @ menu.
 * The files its tree lists (`listed`), but the ones git ignores. Letters merely in order along a path (`mentionRank` 3)
 * only count when nothing holds the query itself.
 */
export async function findProjectFiles(cwd: string, query: string, limit = FOUND_MAX): Promise<FoundFiles> {
  const q = query.trim().replace(/\\/g, '/')
  if (!q) return { files: [], more: false }
  const ranked = (await list(cwd).files)
    .filter(listed)
    .map((file) => ({ file, rank: mentionRank(basename(file), file, q) }))
    .filter((f) => f.rank >= 0)
  const exact = ranked.filter((f) => f.rank < 3)
  const found = (exact.length ? exact : ranked).sort((a, b) => a.rank - b.rank || a.file.length - b.file.length || a.file.localeCompare(b.file))
  return { files: found.slice(0, limit).map((f) => f.file), more: found.length > limit }
}

/**
 * The project files whose path matches `query`, best first (see mentionRank; then shorter paths, files before
 * folders): the session's folder, then the app repository's under its name. `query` may end in "/" to list a
 * folder's contents.
 */
export async function searchProjectFiles(cwd: string, appRepo: string | undefined, query: string, limit = 8): Promise<FileMatch[]> {
  const roots: Array<{ root: string; prefix: string }> = [{ root: cwd, prefix: '' }]
  if (appRepo) roots.push({ root: appRepo, prefix: basename(appRepo) })
  const q = query.trim().replace(/\\/g, '/')
  const scored: Array<{ match: FileMatch; rank: number }> = []
  for (const { root, prefix } of roots) {
    for (const entry of await list(root).entries) {
      const file = prefix ? `${prefix}/${entry.file}` : entry.file
      let rank: number
      if (q.endsWith('/')) {
        // A folder's own contents, one level down.
        const rest = file.toLowerCase().startsWith(q.toLowerCase()) ? file.slice(q.length) : null
        rank = rest && !rest.includes('/') ? 0 : -1
      } else rank = mentionRank(basename(entry.file), file, q)
      if (rank < 0) continue
      scored.push({ match: { path: join(root, ...entry.file.split('/')), file, type: entry.type }, rank })
    }
  }
  scored.sort((a, b) => a.rank - b.rank || a.match.file.length - b.match.file.length || (a.match.type === b.match.type ? 0 : a.match.type === 'file' ? -1 : 1))
  return scored.slice(0, limit).map((s) => s.match)
}

/** `path` as the session shows it: relative to its folder, or under the app repository's name; null outside both. */
export function projectFileLabel(cwd: string, appRepo: string | undefined, path: string): string | null {
  for (const [root, prefix] of [[cwd, ''], ...(appRepo ? [[appRepo, basename(appRepo)]] : [])] as Array<[string, string]>) {
    const rel = relative(root, path)
    if (rel.startsWith('..') || rel === '' || /^[a-zA-Z]:/.test(rel)) continue
    const file = rel.split(sep).join('/')
    return prefix ? `${prefix}/${file}` : file
  }
  return null
}
