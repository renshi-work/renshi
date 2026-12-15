import type { Handlers } from '../../../shared/ipc-contract'
import type { ChatId } from '../../../shared/core/ids'
import type { ProjectFilesCalls } from '../shared'
import type { SessionProjectFiles } from './slice'

/** What the IPC handlers need from the app. */
export interface ProjectFilesHandlersDeps {
  /** The project files of a session (throws when it is gone). */
  files(sessionId: string): SessionProjectFiles
  /** The project files of the session an open chat is in (throws when the chat is closed or gone). */
  chatFiles(chatId: ChatId): SessionProjectFiles
  /** Opens a file or folder with the default app; resolves with an error message, empty when it worked (Electron's `shell.openPath`). */
  openPath(path: string): Promise<string>
  /** Shows a file or folder in the file manager (Electron's `shell.showItemInFolder`). */
  showInFolder(path: string): void
}

/** Main's side of `window.api.projectFiles`. */
export function projectFilesHandlers(deps: ProjectFilesHandlersDeps): Handlers<ProjectFilesCalls> {
  return {
    search: (chatId, query) => deps.chatFiles(chatId).search(query),
    find: (sessionId, query) => deps.files(sessionId).find(query),
    attach: (chatId, path) => deps.chatFiles(chatId).attach(chatId, path),
    list: (sessionId, path) => deps.files(sessionId).list(path),
    read: (sessionId, path) => deps.files(sessionId).read(path),
    readText: (sessionId, path) => deps.files(sessionId).readText(path),
    write: (sessionId, path, text, base) => deps.files(sessionId).write(path, text, base),
    watch: (sessionId, files) => deps.files(sessionId).watch(files),
    async open(sessionId, path) {
      const error = await deps.openPath(deps.files(sessionId).path(path))
      if (error) throw new Error(error)
    },
    reveal: async (sessionId, path) => deps.showInFolder(deps.files(sessionId).path(path))
  }
}
