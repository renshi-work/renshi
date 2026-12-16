import { useEffect, useState } from 'react'
import { askToSave, dropOpenFiles, keptOpenFiles, type OpenFiles, type UnsavedSet } from '../../files/renderer'
import { sessionsClient } from '@/lib/clients'
import { createStore, useStore, type Store } from '@/lib/store'
import { ignore } from '@/lib/report'
import type { ProjectFileChange, WatchedFile } from '../shared'
import { projectFilesClient as client } from './client'

/*
 * A session's project files as the window has them open (features/files `OpenFiles`), kept while other tabs and sessions
 * show: their text, unsaved edits and conflicts. What is open or edited is watched on disk.
 */

interface SessionFiles {
  files: OpenFiles
  /** Pictures, PDFs, videos on screen (they are not read as text): the version shown, null once deleted. */
  media: Store<ReadonlyMap<string, string | null>>
  watched: string
}

const sessions = new Map<string, SessionFiles>()
export const filesKey = (sessionId: string) => `files:${sessionId}`

let listening = false
function listen() {
  if (listening) return
  listening = true
  client.on('fileChanged', (change: ProjectFileChange) => {
    const session = sessions.get(change.sessionId)
    if (session?.media.get().has(change.path)) session.media.set((all) => new Map(all).set(change.path, change.version))
    session?.files.changed(change.path, change)
  })
  sessionsClient.on('deleted', ({ sessionId }) => forget(sessionId))
}

/** Tells main what to watch when it changed: the files read here, at the version shown, and the media on screen. */
function watch(sessionId: string, session: SessionFiles) {
  const list: WatchedFile[] = []
  for (const { id, disk, deleted } of session.files.store.get().values()) {
    if (disk) list.push({ path: id, version: deleted || disk.kind === 'missing' ? null : disk.version })
  }
  for (const path of session.media.get().keys()) if (!list.some((file) => file.path === path)) list.push({ path })
  // A version moves with each save, which main knows of: only another file is another list.
  const watched = list.map((file) => file.path).sort().join('\n')
  if (watched === session.watched) return
  session.watched = watched
  client.watch(sessionId, list).catch(ignore)
}

function sessionOf(sessionId: string): SessionFiles {
  let session = sessions.get(sessionId)
  if (!session) {
    listen()
    const files = keptOpenFiles(filesKey(sessionId), () => ({
      saving: 'manual',
      read: (path) => client.readText(sessionId, path),
      write: (path, text, base) => client.write(sessionId, path, text, base),
      backUp: (path, edits) => client.keepUnsaved(sessionId, path, edits),
      backedUp: async () => (await client.unsaved(sessionId)).map(({ path, ...edits }) => ({ id: path, ...edits }))
    }))
    const made: SessionFiles = { files, media: createStore<ReadonlyMap<string, string | null>>(new Map()), watched: '' }
    sessions.set(sessionId, (session = made))
    files.store.subscribe(() => watch(sessionId, made))
    made.media.subscribe(() => watch(sessionId, made))
  }
  return session
}

/** The session's open project files. The first time, the edits an earlier window left come back (`restored`). */
export const sessionFiles = (sessionId: string): OpenFiles => sessionOf(sessionId).files

/** Whether a project file open in the session has unsaved edits: the dot on the Files tab. */
export const useUnsavedFiles = (sessionId: string): boolean => useStore(sessionFiles(sessionId).store, (files) => [...files.values()].some((file) => file.dirty))

/** The session is gone: so are its files here, with what was not saved. */
function forget(sessionId: string) {
  sessions.delete(sessionId)
  dropOpenFiles(filesKey(sessionId))
}

/**
 * Asks (`askToSave`) about the unsaved edits of these sessions' project files, all of them without `sessionIds`: before
 * the Files tab, a session or the window goes. With `sessionIds`, also those an earlier window left where Files was not
 * opened since.
 */
export async function askUnsaved(sessionIds?: readonly string[], others: UnsavedSet[] = []): Promise<boolean> {
  if (sessionIds) await Promise.all(sessionIds.map((id) => sessionFiles(id).restored))
  const ours = [...sessions].filter(([id]) => !sessionIds || sessionIds.includes(id)).map(([id, { files }]) => ({ key: filesKey(id), files, ids: files.unsaved() }))
  return askToSave([...ours, ...others])
}

/**
 * A picture, PDF, video or sound on screen: what its address ends with, so that it is loaded again when it is opened or
 * changes; null when it was deleted.
 */
export function useMediaVersion(sessionId: string, path: string | null): string | null {
  const { media } = sessionOf(sessionId)
  const [opened] = useState(() => String(Date.now()))
  useEffect(() => {
    if (!path) return
    media.set((all) => new Map(all).set(path, opened))
    return () =>
      media.set((all) => {
        const rest = new Map(all)
        rest.delete(path)
        return rest
      })
  }, [media, path, opened])
  const version = useStore(media, (all) => (path ? all.get(path) : undefined))
  return version === undefined ? opened : version
}
