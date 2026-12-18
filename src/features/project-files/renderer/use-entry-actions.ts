import { useState } from 'react'
import { entryNameError, projectFileHidden, type EntrySibling } from '../../files/shared'
import { askToSave } from '../../files/renderer'
import { showError } from '@/lib/report'
import { baseName, nameSelection, type NameEditing } from '@/workspace/list-tab'
import type { DirEntry } from '../shared'
import { projectFilesClient as client } from './client'
import { parentOf, underPath } from './file-rows'
import { filesKey, sessionFiles } from './session-files'
import { listFoldersAgain } from './use-folders'

/** A name typed in place in the Files tab: a file or folder renamed. */
export interface EntryEditing {
  /** The row renamed. */
  path: string
  /** Asked from the page's ⋯: typed in the header while the list is not on screen. */
  fromMenu: boolean
  field: NameEditing
}

/** The row the keyboard goes to once the list has it (`n` tells one request from the next). `nearest`: it left, its neighbour then. */
export interface FocusRequest {
  path: string
  n: number
  nearest?: boolean
}

/** What a folder of the tree holds, as the names beside a new one. */
export const siblingsIn = (listed: ReadonlyMap<string, DirEntry[]>, folder: string): EntrySibling[] =>
  (listed.get(folder) ?? []).map((e) => ({ name: e.name, type: e.dir ? 'dir' : 'file' }))

let requests = 0

/**
 * Rename and Delete in the Files tab, from a row (its menu, F2, Delete) or the open file's ⋯: the unsaved edits of what
 * they touch are asked about first, then the name is typed in place or the deletion asked; once main did it, the list
 * is read again and the open files follow.
 */
export function useEntryActions({
  sessionId,
  listed,
  selected,
  onSelect
}: {
  sessionId: string
  /** The tree's folders as listed: the names beside the one typed. */
  listed: ReadonlyMap<string, DirEntry[]>
  selected: string | null
  onSelect: (path: string | null) => void
}) {
  const [editing, setEditing] = useState<EntryEditing | null>(null)
  const [deleting, setDeleting] = useState<{ path: string; folder: boolean } | null>(null)
  const [focus, setFocus] = useState<FocusRequest | null>(null)
  const files = sessionFiles(sessionId)
  const goTo = (path: string, nearest?: boolean) => setFocus({ path, n: ++requests, nearest })

  /** Saved or dropped, as the user says, before what holds them moves or goes; false: they cancelled. */
  const settled = (path: string) => askToSave([{ key: filesKey(sessionId), files, ids: underPath(files.unsaved(), path) }])

  const rename = async (path: string, folder: boolean, fromMenu = false) => {
    if (!(await settled(path))) return
    const name = baseName(path)
    const parent = parentOf(path)
    const close = () => {
      setEditing(null)
      goTo(path)
    }
    setEditing({
      path,
      fromMenu,
      field: {
        key: `${path}:${++requests}`,
        label: `Rename ${name}`,
        initial: name,
        select: nameSelection(name, folder),
        validate: (value) => entryNameError(value, name, siblingsIn(listed, parent), projectFileHidden),
        submit: async (value) => {
          const to = parent ? `${parent}/${value}` : value
          try {
            await client.rename(sessionId, path, to)
          } finally {
            // Moved or gone meanwhile (the agent), the list says so too.
            listFoldersAgain()
          }
          files.renamePrefix(path, to)
          if (selected && underPath([selected], path).length) onSelect(to + selected.slice(path.length))
          setEditing(null)
          goTo(to)
        },
        onCancel: close
      }
    })
  }

  const remove = async (path: string, folder: boolean) => {
    if (await settled(path)) setDeleting({ path, folder })
  }

  const trash = async ({ path }: { path: string; folder: boolean }) => {
    setDeleting(null)
    try {
      await client.trash(sessionId, path)
    } catch (err) {
      showError(`Could not delete ${baseName(path)}`, err)
      return
    }
    listFoldersAgain()
    files.discard(underPath([...files.store.get().keys()], path))
    if (selected && underPath([selected], path).length) onSelect(null)
    goTo(path, true)
  }

  return { editing, setEditing, deleting, setDeleting, focus, goTo, rename, remove, trash }
}

export type EntryActions = ReturnType<typeof useEntryActions>
