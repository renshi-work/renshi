import type { GitFile } from '../shared'

/** A row of the folder view: a folder (several when each only holds the next: "src/auth") or a file under it. */
export type ChangeRow =
  | { kind: 'folder'; path: string; name: string; depth: number; open: boolean; /** Every file in it, at any depth. */ files: GitFile[] }
  | { kind: 'file'; file: GitFile; name: string; depth: number }

interface Folder {
  folders: Map<string, Folder>
  files: Array<{ name: string; file: GitFile }>
}

const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name)
const allFiles = (folder: Folder): GitFile[] => [...[...folder.folders.values()].flatMap(allFiles), ...folder.files.map((f) => f.file)]

/** The files under their folders, folders first; those in a folder of `closed` (by path) are left out. */
export function changeRows(files: readonly GitFile[], closed: ReadonlySet<string>): ChangeRow[] {
  const root: Folder = { folders: new Map(), files: [] }
  for (const file of files) {
    const parts = file.path.split('/')
    const name = parts.pop()!
    let folder = root
    for (const part of parts) {
      let next = folder.folders.get(part)
      if (!next) folder.folders.set(part, (next = { folders: new Map(), files: [] }))
      folder = next
    }
    folder.files.push({ name, file })
  }
  const rows: ChangeRow[] = []
  const walk = (folder: Folder, prefix: string, depth: number) => {
    for (const { name, inner } of [...folder.folders].map(([first, child]) => shared(first, child)).sort(byName)) {
      const path = prefix + name
      const open = !closed.has(path)
      rows.push({ kind: 'folder', path, name, depth, open, files: allFiles(inner) })
      if (open) walk(inner, `${path}/`, depth + 1)
    }
    for (const { name, file } of folder.files.sort(byName)) rows.push({ kind: 'file', file, name, depth })
  }
  walk(root, '', 0)
  return rows
}

/** A folder that only holds another shares its row. */
function shared(name: string, folder: Folder): { name: string; inner: Folder } {
  let inner = folder
  while (!inner.files.length && inner.folders.size === 1) {
    const [[next, child]] = inner.folders
    name = `${name}/${next}`
    inner = child
  }
  return { name, inner }
}
