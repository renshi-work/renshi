import { mentionRank } from '../../../../shared/core/mentions'
import type { FolderEntry } from '../../../../features/files/shared'
import { baseName, type TreeItem } from './item-tree'

/** A search hit in Artifacts or Uploads: an item, or a file inside a folder item. */
export interface FoundItem {
  /** The row's key in `ItemTree`: `a:<id>` for an item, `f:<id>/<path>` for a file in it. */
  key: string
  id: string
  /** The file inside the folder item; left out for the item itself. */
  path?: string
  /** What is searched and shown in bold. */
  name: string
  /** Where it is: the folder item's title, then the folders inside it; "" for an item. */
  where: string
}

/**
 * The items and the files of the listed folder items whose name matches `query` (`mentionRank`), best first, then in
 * list order. Folders inside an item are never hits, and a folder not listed yet is skipped. [] for an empty query.
 */
export function findItems(items: Pick<TreeItem, 'id' | 'title' | 'folder'>[], listingOf: (id: string) => { entries: FolderEntry[] | null }, query: string): FoundItem[] {
  if (!query.trim()) return []
  const hits: { hit: FoundItem; rank: number; order: number }[] = []
  const add = (hit: FoundItem, path: string) => {
    const rank = mentionRank(hit.name, path, query)
    if (rank >= 0) hits.push({ hit, rank, order: hits.length })
  }
  for (const item of items) {
    add({ key: `a:${item.id}`, id: item.id, name: item.title, where: '' }, item.title)
    if (!item.folder) continue
    for (const entry of listingOf(item.id).entries ?? []) {
      if (entry.type !== 'file') continue
      const name = baseName(entry.path)
      const folder = entry.path.slice(0, Math.max(entry.path.length - name.length - 1, 0))
      add({ key: `f:${item.id}/${entry.path}`, id: item.id, path: entry.path, name, where: folder ? `${item.title}/${folder}` : item.title }, name)
    }
  }
  return hits.sort((a, b) => a.rank - b.rank || a.order - b.order).map((h) => h.hit)
}
