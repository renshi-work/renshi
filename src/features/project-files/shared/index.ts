import { defineContract } from '../../../shared/ipc-contract'
import type { ChatId } from '../../../shared/core/ids'
import type { FileContent } from '../../files/shared'
import type { DirEntry, FileMatch } from './types'

export type * from './types'
export { fileRefSharedKind, isFileRef } from './kind'

/**
 * What the renderer asks of main about the project's files: `window.api.projectFiles`. `sessionId` is a session,
 * `path` relative to its folder ("/"-separated, never leaving it).
 */
export interface ProjectFilesCalls {
  /** Project files (and the app repository's) whose path matches `query`, best first, for the composer's @ menu; a query ending in "/" lists that folder. */
  search(chatId: ChatId, query: string): Promise<FileMatch[]>
  /** Attaches a project file or folder (absolute path, from the @ menu or the Files tab) to the chat's next message as a reference: the new (or already attached) ref's id. */
  attach(chatId: ChatId, path: string): Promise<string>
  /** One folder level of the session's folder (the Files tab), folders first, gitignored entries flagged. */
  list(sessionId: string, path: string): Promise<DirEntry[]>
  /** A file of the session's folder for the viewer. */
  read(sessionId: string, path: string): Promise<FileContent>
  /** Opens a file or folder of the session's folder with the OS default app. */
  open(sessionId: string, path: string): Promise<void>
}

export const projectFilesContract = defineContract<ProjectFilesCalls>('projectFiles', {
  calls: { search: 'invoke', attach: 'invoke', list: 'invoke', read: 'invoke', open: 'invoke' }
})
