import { useCallback, useEffect, useRef, useState } from 'react'
import type { FolderEntry } from '../../../../features/files/shared'
import { errorMessage } from '@/lib/errors'

/** A folder's files: null until listed. */
export interface FolderListing {
  entries: FolderEntry[] | null
  error: string
}

const UNLISTED: FolderListing = { entries: null, error: '' }

/**
 * The files of a session's folder items (folder artifacts, folder uploads), listed by `list`
 * again whenever a folder's `version` changes (an artifact's `updatedAt`; an upload's copy never
 * changes). The previous list stays until the new one arrives, so a folder being written does not
 * flicker. `folders` should be memoized and `list` stable. Returns a lookup by item id.
 */
export function useFolderListings(
  sessionId: string,
  folders: { id: string; version: number }[],
  list: (sessionId: string, id: string) => Promise<FolderEntry[]>
): (id: string) => FolderListing {
  // Keyed by session and item, so a list asked for in another session is never shown here.
  const [listings, setListings] = useState<Record<string, FolderListing>>({})
  /** The `version` last asked for, per session and item. */
  const requested = useRef(new Map<string, number>())

  useEffect(() => {
    for (const { id, version } of folders) {
      const key = listingKey(sessionId, id)
      if (requested.current.get(key) === version) continue
      requested.current.set(key, version)
      const settle = (listing: FolderListing) => {
        // A newer listing was asked for meanwhile: that one wins.
        if (requested.current.get(key) !== version) return
        setListings((l) => ({ ...l, [key]: listing }))
      }
      list(sessionId, id).then(
        (entries) => settle({ entries, error: '' }),
        (err) => settle({ entries: null, error: errorMessage(err) })
      )
    }
  }, [sessionId, folders, list])

  return useCallback((id: string) => listings[listingKey(sessionId, id)] ?? UNLISTED, [listings, sessionId])
}

const listingKey = (sessionId: string, id: string) => `${sessionId}\0${id}`
