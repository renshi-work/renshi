import { sessionsClient } from '@/lib/clients'
import { dropOpenFiles, keptOpenFiles, type DiskFile, type FilesAdapter, type OpenFiles } from '../../files/renderer'
import type { ArtifactFile } from '../shared'
import { agentArtifactsClient as client } from './client'

/** A file of the session's artifacts among its open files: the artifact, and the file inside a folder ("" for one at the top). */
export const artifactFileId = (artifactId: string, file: string) => `${artifactId}/${file}`

const parts = (id: string): [artifactId: string, file: string] => {
  const slash = id.indexOf('/')
  return [id.slice(0, slash), id.slice(slash + 1)]
}

/** The file as the page takes it: its time is its version. */
export function diskFile(file: ArtifactFile): DiskFile {
  if (file.kind === 'missing') return file
  const { mtime, ...rest } = file
  return { ...rest, version: String(mtime) }
}

/** No file has this time: main leaves the file alone and keeps the text as a version ("Your unsaved edits"). */
const NEVER = -1

/** What the user calls the files opened or brought back, by id: their place in the artifacts folder. */
const names = new Map<string, string>()
export const nameArtifactFile = (id: string, path: string) => void names.set(id, path)

/** Artifacts save by themselves; what the agent changed first is never replaced, and the user's text is then a version too. */
export const artifactsAdapter = (sessionId: string): FilesAdapter => ({
  saving: 'auto',
  read: async (id) => diskFile(await client.read(sessionId, ...parts(id))),
  async write(id, text, base) {
    const result = await client.writeText(sessionId, ...parts(id), text, base === null ? 0 : Number(base))
    if (!result.conflict) return { ok: true, version: String(result.mtime) }
    return { ok: false, disk: diskFile(await client.read(sessionId, ...parts(id))), by: 'agent' }
  },
  keepCopy: async (id, text) => void (await client.writeText(sessionId, ...parts(id), text, NEVER)),
  nameOf: (id) => names.get(id) ?? parts(id)[1],
  backUp: (id, edits) => client.keepUnsaved(sessionId, ...parts(id), edits),
  async backedUp() {
    const copies = await client.unsaved(sessionId)
    return copies.map(({ artifactId, file, path, text, base }) => {
      const id = artifactFileId(artifactId, file)
      nameArtifactFile(id, file ? `${path}/${file}` : path)
      return { id, text, base }
    })
  }
})

export const artifactFilesKey = (sessionId: string) => `artifacts:${sessionId}`

/**
 * A file or folder of a folder artifact was renamed on disk (`from`, `to`: its paths in the folder): its open files and
 * their unsaved edits go by the new name. False when one could not (being read or saved, or the name open already).
 */
export function renameArtifactFiles(sessionId: string, artifactId: string, from: string, to: string): boolean {
  const [old, now] = [artifactFileId(artifactId, from), artifactFileId(artifactId, to)]
  for (const [id, name] of [...names]) {
    if (id !== old && !id.startsWith(`${old}/`)) continue
    names.delete(id)
    names.set(now + id.slice(old.length), name.slice(0, name.length - (id.length - artifactId.length - 1)) + to + id.slice(old.length))
  }
  return artifactFiles(sessionId).renamePrefix(old, now)
}
let listening = false

/** The session's open artifact files, kept while another tab or artifact shows, until the session is deleted. */
export function artifactFiles(sessionId: string): OpenFiles {
  if (!listening) {
    listening = true
    sessionsClient.on('deleted', (gone) => dropOpenFiles(artifactFilesKey(gone.sessionId)))
  }
  return keptOpenFiles(artifactFilesKey(sessionId), () => artifactsAdapter(sessionId))
}
