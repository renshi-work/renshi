import { useEffect, useState } from 'react'
import type { FolderEntry } from '../../../../features/files/shared'
import { findItems, type FoundItem } from './item-found'
import type { TreeItem } from './item-tree'

/** How long typing rests before the list is searched, as in Files. */
const SEARCH_MS = 80

/**
 * The search of the Artifacts or Uploads list: what `ItemTree` takes as `found` for `query` (after typing rests; cleared
 * at once), null while nothing is searched. `none` is the note when nothing matches.
 */
export function useItemSearch(
  query: string,
  items: Pick<TreeItem, 'id' | 'title' | 'folder'>[],
  listingOf: (id: string) => { entries: FolderEntry[] | null },
  none: string
): { hits: FoundItem[]; query: string; none: string } | null {
  const text = query.trim()
  const [searched, setSearched] = useState(text)
  useEffect(() => {
    const timer = window.setTimeout(() => setSearched(text), SEARCH_MS)
    return () => clearTimeout(timer)
  }, [text])
  const shown = text ? searched || text : ''
  return shown ? { hits: findItems(items, listingOf, shown), query: shown, none } : null
}
