import { existsSync, readdirSync, statSync } from 'node:fs'
import { join, relative, sep } from 'node:path'
import type { FolderEntry } from '../shared'

/** Folders are walked up to this many entries. */
export const MAX_ENTRIES = 5000

/**
 * The files and folders under `base`, every level, each folder followed by what it holds (folders
 * first, then by name), "/"-separated paths relative to `base`. Links are not followed. `hidden`:
 * names starting with a dot are listed too.
 */
export function folderEntries(base: string, { hidden = false }: { hidden?: boolean } = {}): FolderEntry[] {
  const out: FolderEntry[] = []
  const visit = (dir: string) => {
    const items = readdirSync(dir, { withFileTypes: true })
      .filter((e) => hidden || !e.name.startsWith('.'))
      .sort((a, b) => Number(b.isDirectory()) - Number(a.isDirectory()) || a.name.localeCompare(b.name))
    for (const e of items) {
      if (out.length >= MAX_ENTRIES) return
      const abs = join(dir, e.name)
      const path = relative(base, abs).split(sep).join('/')
      if (e.isDirectory()) {
        out.push({ path, type: 'dir', size: 0, updatedAt: statSync(abs).mtimeMs })
        visit(abs)
      } else if (e.isFile()) {
        const info = statSync(abs)
        out.push({ path, type: 'file', size: info.size, updatedAt: info.mtimeMs })
      }
    }
  }
  if (existsSync(base)) visit(base)
  return out
}
