import { FILES_FOLDER, LEGACY_FILES_FOLDER } from './legacy-names'
import type { SessionMeta } from './sessions'

/**
 * Where a session keeps its own files inside the folder it works in, relative to that folder with forward slashes.
 * New sessions (`files: 'session'`) get `.renshi/sessions/<id>` and `.context/sessions/<id>`, so sessions sharing the
 * project folder never see or overwrite each other's; older ones keep the top of `.renshi` and `.context`.
 * The project's skills are shared too, but outside the folder (main's `skillsPluginDir`).
 */
type Owner = Pick<SessionMeta, 'id' | 'files' | 'legacyFiles'>

/** The folder for its artifacts, captures, downloads and test batches (under the old name where it has not moved yet). */
export const sessionFilesDir = (meta: Owner) => {
  const folder = meta.legacyFiles ? LEGACY_FILES_FOLDER : FILES_FOLDER
  return meta.files === 'session' ? `${folder}/sessions/${meta.id}` : folder
}

/** The folder for its chats' briefings, tickets, env.md, downloads.md and the browser tool's output. */
export const sessionContextDir = (meta: Owner) => (meta.files === 'session' ? `.context/sessions/${meta.id}` : '.context')

/** What the agent writes for the user (documents and folders). */
export const sessionArtifactsDir = (meta: Owner) => `${sessionFilesDir(meta)}/artifacts`

/** The folder every session's context folder sits in, ignoring itself in git. */
export const SHARED_CONTEXT_DIR = '.context'
