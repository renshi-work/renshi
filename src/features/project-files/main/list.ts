import { readdir } from 'node:fs/promises'
import { join, relative, resolve, sep } from 'node:path'
import { runTool } from '../../../main/platform/git'
import { insideFolder } from '../../files/main'
import { isFilesFolderName } from '../../../shared/core/legacy-names'
import type { DirEntry } from '../shared'

/** Never listed in the Files tab. */
const HIDDEN = new Set(['.git', '.DS_Store'])

/** Whether the Files tab lists a file or folder (relative to the session's folder, "/"-separated): the one rule of its tree and its search. */
export function listed(rel: string): boolean {
  const parts = rel.split('/')
  return !isFilesFolderName(parts[0]) && !parts.some((part) => HIDDEN.has(part))
}

/** One folder level of `cwd` (`rel` inside it), folders first, without Renshi's files folder at the top; gitignored entries are flagged rather than hidden. */
export async function listDir(cwd: string, rel: string): Promise<DirEntry[]> {
  const dir = insideFolder(cwd, rel)
  const entries = await readdir(dir, { withFileTypes: true })
  const list: DirEntry[] = entries
    .map((e) => ({
      name: e.name,
      // Forward slashes on every OS, like the paths git reports.
      path: relative(resolve(cwd), join(dir, e.name)).split(sep).join('/'),
      dir: e.isDirectory()
    }))
    .filter((e) => listed(e.path))
  if (list.length) {
    // check-ignore exits 1 when nothing is ignored, and 128 outside git.
    const ignored = await runTool('git', ['check-ignore', '-z', '--stdin'], cwd, { ok: [1, 128], input: list.map((e) => e.path).join('\0') }).catch(() => '')
    const set = new Set(ignored.split('\0').filter(Boolean))
    for (const e of list) if (set.has(e.path)) e.ignored = true
  }
  return list.sort((a, b) => (a.dir === b.dir ? a.name.localeCompare(b.name) : a.dir ? -1 : 1))
}
