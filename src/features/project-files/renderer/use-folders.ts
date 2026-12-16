import { useCallback, useEffect, useRef, useState } from 'react'
import type { DirEntry } from '../shared'
import { errorMessage } from '@/lib/errors'
import { projectFilesClient } from './client'
import { foldersOf } from './file-rows'

/** The folders open in each session's tree, kept until Renshi quits: the tab is not mounted while another one shows. */
const openFolders = new Map<string, ReadonlySet<string>>()
const ROOT: ReadonlySet<string> = new Set([''])

/**
 * The session's folder listed one open folder at a time ("" is its top), again whenever `version` changes (the
 * uncommitted files). `selected`'s folders open when it becomes the file shown, whatever opened it; `shown` (a new object
 * per request) and what holds it open too.
 */
export function useFolders(sessionId: string, version: unknown, selected: string | null, shown: { folder: string } | null) {
  const [listed, setListed] = useState<ReadonlyMap<string, DirEntry[]>>(() => new Map())
  const [open, setOpen] = useState<ReadonlySet<string>>(() => openFolders.get(sessionId) ?? ROOT)
  const [error, setError] = useState('')
  useEffect(() => void openFolders.set(sessionId, open), [sessionId, open])

  const [shownFor, setShownFor] = useState<string | null>(null)
  if (selected !== shownFor) {
    setShownFor(selected)
    const closed = selected ? foldersOf(selected).filter((dir) => !open.has(dir)) : []
    if (closed.length) setOpen(new Set([...open, ...closed]))
  }
  const [shownFolder, setShownFolder] = useState<typeof shown>(null)
  if (shown !== shownFolder) {
    setShownFolder(shown)
    if (shown) setOpen(new Set([...open, ...foldersOf(shown.folder), shown.folder]))
  }

  const load = useCallback(
    (dir: string) =>
      projectFilesClient.list(sessionId, dir).then(
        (entries) => {
          setListed((l) => new Map(l).set(dir, entries))
          if (dir === '') setError('')
        },
        (err: unknown) => {
          if (dir === '') setError(errorMessage(err))
          // Gone from the disk: nothing but what git says was deleted from it.
          else setListed((l) => new Map(l).set(dir, []))
        }
      ),
    [sessionId]
  )

  // Each open folder when it opens, and all of them again when the files change.
  const loaded = useRef<{ version: unknown; load: typeof load; dirs: Set<string> } | null>(null)
  useEffect(() => {
    const last = loaded.current
    const dirs = last && last.version === version && last.load === load ? last.dirs : new Set<string>()
    for (const dir of open) if (!dirs.has(dir)) void load(dir)
    loaded.current = { version, load, dirs: new Set(open) }
  }, [open, version, load])

  const fold = (dir: string, expand: boolean) =>
    setOpen((folders) => {
      const next = new Set(folders)
      if (expand) next.add(dir)
      else next.delete(dir)
      return next
    })

  return { listed, open, error, fold, collapseAll: () => setOpen(ROOT) }
}
