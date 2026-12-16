import { isAppFiles } from '../../../../features/apps/shared'
import type { ReactNode } from 'react'
import type { FolderEntry } from '../../../../features/files/shared'
import { IS_WINDOWS } from '../../../../shared/core/platform'

/**
 * The lists of the Artifacts and Uploads tabs (ItemTree, ItemStrip, ItemFileStrip): items, some of
 * them folders that unfold their files and sub-folders in place.
 */

/** One item of the list: a document or file, or a folder (its files come from a FolderListing). */
export interface TreeItem {
  id: string
  title: string
  folder: boolean
  /** The icon of an item that is not a folder, with the class it takes (folders get the folder icons). */
  icon: (className: string) => ReactNode
}

/** A markdown file (documents, and the markdown files of a folder). */
export const isMarkdownFile = (path: string) => /\.(md|markdown)$/i.test(path)

/** The name of a "/"-separated path's last segment. */
export const baseName = (path: string) => path.slice(path.lastIndexOf('/') + 1)

/** A file or folder inside a folder item (`path`, "/"-separated) under the folder's absolute path, in the OS's own separators. */
export function pathInFolder(folder: string, path: string): string {
  return IS_WINDOWS ? `${folder}\\${path.replaceAll('/', '\\')}` : `${folder}/${path}`
}

/** One file or folder of a folder item, with what it holds. */
export interface TreeNode {
  entry: FolderEntry
  children: TreeNode[]
}

/** The flat entry list (every level) as a tree, folders first then by name at each level. */
export function buildTree(entries: FolderEntry[]): TreeNode[] {
  const byPath = new Map<string, TreeNode>()
  const roots: TreeNode[] = []
  for (const entry of [...entries].sort((a, b) => a.path.split('/').length - b.path.split('/').length)) {
    const node: TreeNode = { entry, children: [] }
    byPath.set(entry.path, node)
    const parent = entry.path.includes('/') ? byPath.get(entry.path.slice(0, entry.path.lastIndexOf('/'))) : undefined
    ;(parent?.children ?? roots).push(node)
  }
  const sort = (nodes: TreeNode[]) => {
    nodes.sort((a, b) => (a.entry.type === b.entry.type ? a.entry.path.localeCompare(b.entry.path) : a.entry.type === 'dir' ? -1 : 1))
    for (const n of nodes) sort(n.children)
  }
  sort(roots)
  return roots
}

/**
 * The file a folder opens on when none was picked: a top-level README.md, else index.md, else its
 * first top-level markdown file, else its first top-level file, else the first file in tree order;
 * null for a folder without files, or for an app (it shows itself).
 */
export function defaultFile(entries: FolderEntry[]): string | null {
  const tree = buildTree(entries)
  const top = tree.map((n) => n.entry).filter((e) => e.type === 'file')
  // An app opens on itself, running (AgentArtifactBody).
  if (isAppFiles(top.map((e) => e.path))) return null
  const named = top.find((e) => /^readme\.md$/i.test(e.path)) ?? top.find((e) => /^index\.md$/i.test(e.path))
  if (named) return named.path
  const first = top.find((e) => isMarkdownFile(e.path)) ?? top[0]
  if (first) return first.path
  const walk = (nodes: TreeNode[]): string | null => {
    for (const n of nodes) {
      if (n.entry.type === 'file') return n.entry.path
      const inner = walk(n.children)
      if (inner) return inner
    }
    return null
  }
  return walk(tree)
}

/**
 * What a folder item shows: `picked` (a file, a sub-folder, or "" for the folder itself) while the
 * folder still holds it, else `defaultFile`, else the folder itself (one without files); `picked`
 * (or null: not known yet) until the folder is listed.
 */
export function openPathOf(entries: FolderEntry[] | null, picked: string | undefined): string | null {
  if (!entries) return picked ?? null
  if (picked === '' || (picked && entries.some((e) => e.path === picked))) return picked
  return defaultFile(entries) ?? ''
}

/** The entry at `path` inside a folder item; undefined for "" (the folder itself) or a path it no longer holds. */
export const entryAt = (entries: FolderEntry[] | null | undefined, path: string | null | undefined) =>
  path ? entries?.find((e) => e.path === path) : undefined

/** What a folder item (`dir` "") or one of its sub-folders holds, at every depth. */
export function folderStats(entries: FolderEntry[], dir = ''): { files: number; folders: number; size: number } {
  const inside = dir ? entries.filter((e) => e.path.startsWith(`${dir}/`)) : entries
  const files = inside.filter((e) => e.type === 'file')
  return { files: files.length, folders: inside.length - files.length, size: files.reduce((sum, e) => sum + e.size, 0) }
}

/** "12 files · 3 folders", the folders left out when there are none. */
export function folderCounts({ files, folders }: { files: number; folders: number }): string {
  const n = (count: number, word: string) => `${count.toLocaleString()} ${word}${count === 1 ? '' : 's'}`
  return folders ? `${n(files, 'file')} · ${n(folders, 'folder')}` : n(files, 'file')
}
