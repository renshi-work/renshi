import { useCallback, useEffect, useRef, useState } from 'react'
import type { DirEntry } from '../shared'
import { errorMessage } from '@/lib/errors'
import { createStore, useStore } from '@/lib/store'
import { projectFilesClient } from './client'
import { foldersOf } from './file-rows'

/** The folders open in each session's tree, kept until Renshi quits: the tab is not mounted while another one shows. */
const openFolders = new Map<string, ReadonlySet<string>>()
const ROOT: ReadonlySet<string> = new Set([''])

/** Files Renshi itself added, which git may have nothing to say about (no repository, an ignored folder). */
const additions = createStore(0)
export const listFoldersAgain = () => additions.set((count) => count + 1)

/**
 * The session's folder listed one open folder at a time ("" is its top), again whenever `version` changes (the
 * uncommitted files) or Renshi added a file (`listFoldersAgain`). `selected`'s folders open when it becomes the file shown, whatever opened it; `shown` (a new object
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
  const loaded = useRef<{ version: unknown; added: number; load: typeof load; dirs: Set<string> } | null>(null)
  const added = useStore(additions, (count) => count)
  useEffect(() => {
    const last = loaded.current
    const dirs = last && last.version === version && last.added === added && last.load === load ? last.dirs : new Set<string>()
    for (const dir of open) if (!dirs.has(dir)) void load(dir)
    loaded.current = { version, added, load, dirs: new Set(open) }
  }, [open, version, added, load])

  const fold = (dir: string, expand: boolean) =>
    setOpen((folders) => {
      const next = new Set(folders)
      if (expand) next.add(dir)
      else next.delete(dir)
      return next
    })

  /** Opens these folders (a file or folder made inside them). */
  const openAll = (dirs: string[]) => setOpen((folders) => (dirs.every((dir) => folders.has(dir)) ? folders : new Set([...folders, ...dirs])))

  return { listed, open, error, fold, openAll, collapseAll: () => setOpen(ROOT) }
}
