import { useEffect, useRef, useState } from 'react'
import { entryNameError, newEntryPathError, projectFileHidden, type EntrySibling } from '../../files/shared'
import { askToSave } from '../../files/renderer'
import { showError } from '@/lib/report'
import { baseName, nameSelection, type NameEditing } from '@/workspace/list-tab'
import type { DirEntry } from '../shared'
import { projectFilesClient as client } from './client'
import { foldersOf, parentOf, renamedSelection, underPath, type Draft } from './file-rows'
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

/** A file or folder being made: its row (`withDraft`) holds the name field. */
export interface DraftEditing extends Draft {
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
 * New file, New folder, Rename and Delete in the Files tab, from the list (its +, a row's menu, the room under the rows,
 * F2, Delete) or the open file's ⋯. Rename and Delete ask about the unsaved edits of what they touch first, then the name
 * is typed in place or the deletion asked; once main did it, the list is read again and the open files follow.
 */
export function useEntryActions({
  sessionId,
  listed,
  selected,
  onSelect,
  open
}: {
  sessionId: string
  /** The tree's folders as listed: the names beside the one typed. */
  listed: ReadonlyMap<string, DirEntry[]>
  selected: string | null
  onSelect: (path: string | null) => void
  /** Opens these folders of the tree. */
  open: (folders: string[]) => void
}) {
  const [editing, setEditing] = useState<EntryEditing | null>(null)
  const [deleting, setDeleting] = useState<{ path: string; folder: boolean } | null>(null)
  const [focus, setFocus] = useState<FocusRequest | null>(null)
  const [draft, setDraft] = useState<DraftEditing | null>(null)
  /** A file just made: its page takes the caret. */
  const [fresh, setFresh] = useState<string | null>(null)
  // The names beside the one typed are read as it is typed: the list may be read again meanwhile.
  const folders = useRef(listed)
  useEffect(() => void (folders.current = listed), [listed])
  // What is selected once main answers, not when the name was asked: the user may have clicked another file meanwhile.
  const picked = useRef(selected)
  useEffect(() => void (picked.current = selected), [selected])
  // The file just made takes the caret once: another file picked, it no longer does when it shows again.
  const [shown, setShown] = useState(selected)
  if (shown !== selected) {
    setShown(selected)
    if (fresh !== null && fresh !== selected) setFresh(null)
  }
  const files = sessionFiles(sessionId)
  const goTo = (path: string, nearest?: boolean) => setFocus({ path, n: ++requests, nearest })

  /** Saved or dropped, as the user says, before what holds them moves or goes; false: they cancelled. */
  const settled = (path: string) => askToSave([{ key: filesKey(sessionId), files, ids: underPath(files.unsaved(), path) }])

  /** A file or folder made in `parent` ("" at the top), named in a row of the tree; a typed path makes its folders. */
  const create = (parent: string, kind: Draft['kind']) => {
    setEditing(null)
    if (parent) open([...foldersOf(parent), parent])
    // Left for another row or control: the keyboard stays there.
    const cancel = (elsewhere: boolean) => {
      setDraft(null)
      if (parent && !elsewhere) goTo(parent)
    }
    setDraft({
      parent,
      kind,
      field: {
        key: `draft:${++requests}`,
        label: kind === 'file' ? 'New file name' : 'New folder name',
        initial: '',
        validate: (value) => newEntryPathError(value, siblingsIn(folders.current, parent), projectFileHidden),
        submit: async (value, elsewhere) => {
          const path = parent ? `${parent}/${value}` : value
          try {
            await client.create(sessionId, path, kind)
          } finally {
            listFoldersAgain()
          }
          setDraft(null)
          open(kind === 'folder' ? [...foldersOf(path), path] : foldersOf(path))
          // A file opens with the caret in it (its row, now selected, comes into view); a folder's row takes the keyboard.
          // Left for another row or control meanwhile: what the user went to stays.
          if (elsewhere) return
          if (kind === 'file') {
            setFresh(path)
            onSelect(path)
          } else goTo(path)
        },
        onCancel: cancel
      }
    })
  }

  const rename = async (path: string, folder: boolean, fromMenu = false) => {
    if (!(await settled(path))) return
    setDraft(null)
    const name = baseName(path)
    const parent = parentOf(path)
    const close = (elsewhere: boolean) => {
      setEditing(null)
      if (!elsewhere) goTo(path)
    }
    setEditing({
      path,
      fromMenu,
      field: {
        key: `${path}:${++requests}`,
        label: `Rename ${name}`,
        initial: name,
        select: nameSelection(name, folder),
        validate: (value) => entryNameError(value, name, siblingsIn(folders.current, parent), projectFileHidden),
        submit: async (value, elsewhere) => {
          const to = parent ? `${parent}/${value}` : value
          try {
            await client.rename(sessionId, path, to)
          } finally {
            // Moved or gone meanwhile (the agent), the list says so too.
            listFoldersAgain()
          }
          files.renamePrefix(path, to)
          const follows = renamedSelection(picked.current, path, to)
          if (follows !== undefined) onSelect(follows)
          setEditing(null)
          if (!elsewhere) goTo(to)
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
    if (picked.current && underPath([picked.current], path).length) onSelect(null)
    goTo(path, true)
  }

  /** Files and folders copied elsewhere (absolute `sources`) copied into `folder`; the first one made takes the keyboard. */
  const paste = async (folder: string, sources: string[]) => {
    if (!sources.length) return
    let made: string[]
    try {
      made = await client.paste(sessionId, folder, sources)
    } catch (err) {
      showError('Could not paste', err)
      return
    } finally {
      listFoldersAgain()
    }
    if (folder) open([...foldersOf(folder), folder])
    if (made[0]) goTo(made[0])
  }

  /** A file or folder put on the system's clipboard, for the file manager to paste: what is on disk, unsaved edits aside. */
  const copy = async (path: string) => {
    try {
      await client.copy(sessionId, [path])
    } catch (err) {
      showError(`Could not copy ${baseName(path)}`, err)
    }
  }

  return { editing, draft, fresh, deleting, setDeleting, focus, create, rename, remove, trash, paste, copy }
}

export type EntryActions = ReturnType<typeof useEntryActions>
