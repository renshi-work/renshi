import { existsSync, statSync } from 'node:fs'
import { basename, extname } from 'node:path'
import type { Handlers } from '../../../shared/ipc-contract'
import type { ChatId } from '../../../shared/core/ids'
import { realTarget } from '../../../main/platform'
import type { WebGet } from '../../files/main'
import { isOpenableFile } from '../../files/shared'
import type { ProjectFilesCalls } from '../shared'
import { PasteError } from './paste'
import type { SessionProjectFiles } from './slice'
import type { Track } from '../../../shared/core/telemetry-events'

/** What the IPC handlers need from the app. */
export interface ProjectFilesHandlersDeps {
  /** The project files of a session (throws when it is gone). */
  files(sessionId: string): SessionProjectFiles
  /** The project files of the session an open chat is in (throws when the chat is closed or gone). */
  chatFiles(chatId: ChatId): SessionProjectFiles
  /** Opens a file or folder with the default app; resolves with an error message, empty when it worked (Electron's `shell.openPath`). */
  openPath(path: string): Promise<string>
  /** "Finder", "File Explorer"…: where a file that is not opened from the app can be shown. */
  fileManager: string
  /** Shows a file or folder in the file manager (Electron's `shell.showItemInFolder`). */
  showInFolder(path: string): void
  /** Downloads a picture the user adds to a document by its address (features/links `webGet`). */
  webGet: WebGet
  /** For telemetry: where a comment's file went (the chat on screen, another, a new one). */
  captureTarget(chatId: ChatId | null): 'on_screen' | 'other' | 'new'
  /** Moves a file or folder to the system's trash (Electron's `shell.trashItem`). */
  trash(path: string): Promise<void>
  /** Puts files and folders (absolute paths) on the system's clipboard for the file manager (features/uploads' `writeClipboardFiles`). */
  writeClipboardFiles(paths: readonly string[]): Promise<void>
  track: Track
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
    addMedia: (sessionId, path, media) => deps.files(sessionId).addMedia(path, media, deps.webGet),
    async create(sessionId, path, kind) {
      await deps.files(sessionId).create(path, kind)
      deps.track('project_file_created', { folder: kind === 'folder' })
    },
    async rename(sessionId, from, to) {
      const files = deps.files(sessionId)
      const folder = await files.isFolder(from)
      await files.rename(from, to)
      deps.track('project_file_renamed', { folder })
    },
    async trash(sessionId, path) {
      const files = deps.files(sessionId)
      const folder = await files.isFolder(path)
      await files.trash(path, deps.trash)
      deps.track('project_file_trashed', { folder })
    },
    async paste(sessionId, folder, sources) {
      const files = deps.files(sessionId)
      const told = async (made: string[]) => {
        const folders = await Promise.all(made.map((rel) => files.isFolder(rel)))
        deps.track('project_files_pasted', { count: made.length, folders: folders.some(Boolean) })
      }
      try {
        const made = await files.paste(folder, sources)
        await told(made)
        return made
      } catch (err) {
        // A failure after some sources were copied: those are pasted all the same.
        if (err instanceof PasteError && err.made.length) await told(err.made)
        throw err
      }
    },
    async copy(sessionId, paths) {
      const files = deps.files(sessionId)
      if (!paths.length) return
      const absolute = paths.map((rel) => files.path(rel))
      for (const path of absolute) if (!existsSync(path)) throw new Error(`${basename(path)} is no longer there.`)
      await deps.writeClipboardFiles(absolute)
      deps.track('project_files_copied', { folder: absolute.some((path) => statSync(path, { throwIfNoEntry: false })?.isDirectory()) })
    },
    async keepUnsaved(sessionId, path, edits) {
      deps.files(sessionId).keepUnsaved(path, edits)
    },
    async unsaved(sessionId) {
      return deps.files(sessionId).unsaved.list()
    },
    watch: (sessionId, files) => deps.files(sessionId).watch(files),
    async open(sessionId, path) {
      const asked = deps.files(sessionId).path(path)
      // What opens is what a link leads to. A folder opens in the file manager, unless it is a program (macOS's .app).
      const real = realTarget(asked) ?? asked
      const folder = statSync(real, { throwIfNoEntry: false })?.isDirectory()
      if (folder ? extname(real) : !isOpenableFile(real)) throw new Error(`This type of file is not opened from the app. Show it in ${deps.fileManager} instead.`)
      const error = await deps.openPath(real)
      if (error) throw new Error(error)
    },
    reveal: async (sessionId, path) => deps.showInFolder(deps.files(sessionId).path(path)),
    async comments(sessionId) {
      return deps.files(sessionId).comments.list
    },
    async addComment(sessionId, chatId, path, comment) {
      const files = deps.files(sessionId)
      // The file goes to a chat of the same session (null: a new chat, which adopts it).
      if (chatId && deps.chatFiles(chatId) !== files) throw new Error('That chat is in another session.')
      const added = files.addComment(chatId, path, comment)
      deps.track('file_comment_added', { target: deps.captureTarget(chatId) })
      return added
    },
    async updateComment(sessionId, commentId, patch) {
      deps.files(sessionId).comments.threads.update(commentId, patch)
    },
    async reply(sessionId, commentId, body) {
      deps.files(sessionId).comments.threads.reply(commentId, body, 'user')
    },
    async deleteComment(sessionId, commentId) {
      deps.files(sessionId).comments.threads.delete(commentId)
    }
  }
}
