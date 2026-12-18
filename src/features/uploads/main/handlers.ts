import { copyFile } from 'node:fs/promises'
import type { Handlers } from '../../../shared/ipc-contract'
import type { ChatId } from '../../../shared/core/ids'
import { isOpenableFile, type FileContent } from '../../files/shared'
import type { UploadsCalls } from '../shared'
import type { SessionUploads } from './session-uploads'
import type { Track } from '../../../shared/core/telemetry-events'

/** What the IPC handlers need from the app. */
export interface UploadsHandlersDeps {
  /** The uploads of an open session (throws when it is not open). */
  uploads(sessionId: string): SessionUploads
  /** The uploads of the session an open chat is in (throws when the chat is closed or gone). */
  chatUploads(chatId: ChatId): SessionUploads
  /** The paths of the files copied in the OS file manager. */
  clipboardPaths(): Promise<string[]>
  /** The open dialog for "Upload from computer…" (files and folders, several); empty when cancelled. */
  pick(): Promise<string[]>
  /** A JPEG of the page the chat's browser shows; throws for a chat with "No profile" (no browser). */
  screenshot(chatId: ChatId): Promise<Buffer>
  /** The save dialog, starting at `name` in the user's Downloads folder; the path picked, null when cancelled. */
  saveAs(name: string): Promise<string | null>
  /** Opens a file with the default app; resolves with an error message, empty when it worked (Electron's `shell.openPath`). */
  openPath(path: string): Promise<string>
  /** Shows a file or folder in the file manager (Electron's `shell.showItemInFolder`). */
  showInFolder(path: string): void
  /** A file's text for a preview. */
  readText(dir: string, file: string): Promise<FileContent>
  /** "Finder", "File Explorer"…: where a file that is not opened from the app can be shown. */
  fileManager: string
  track: Track
}

/** Main's side of `window.api.uploads`. */
export function uploadsHandlers(deps: UploadsHandlersDeps): Handlers<UploadsCalls> {
  return {
    add(chatId, items) {
      deps.track('files_attached', { count: items.length })
      return deps.chatUploads(chatId).add(chatId, items)
    },
    clipboardPaths: () => deps.clipboardPaths(),
    pick: () => deps.pick(),
    async screenshot(chatId) {
      const uploads = deps.chatUploads(chatId)
      const jpeg = await deps.screenshot(chatId)
      return uploads.add(chatId, [{ mimeType: 'image/jpeg', data: jpeg }])
    },
    text(sessionId, id, file) {
      const { upload, rel } = deps.uploads(sessionId).target(id, file)
      return deps.readText(upload.dir, rel)
    },
    async open(sessionId, id, file) {
      const { upload, path } = deps.uploads(sessionId).target(id, file)
      if ((!file && upload.source === 'folder') || !isOpenableFile(path)) {
        throw new Error(`This type of file is not opened from the app. Show it in ${deps.fileManager} instead.`)
      }
      const error = await deps.openPath(path)
      if (error) throw new Error(error)
    },
    async save(sessionId, id, file) {
      const { path, name } = deps.uploads(sessionId).copy(id, file)
      const target = await deps.saveAs(name)
      if (!target) return null
      await copyFile(path, target)
      return target
    },
    async reveal(sessionId, id, file) {
      deps.showInFolder(deps.uploads(sessionId).revealPath(id, file))
    },
    async entries(sessionId, id) {
      return deps.uploads(sessionId).entries(id)
    },
    async attachPart(chatId, id, file) {
      return deps.chatUploads(chatId).attachPart(chatId, id, file)
    }
  }
}
