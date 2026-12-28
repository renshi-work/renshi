import { defineContract } from '../../../shared/ipc-contract'
import type { ChatId } from '../../../shared/core/ids'
import type { AddedMedia, FileContent, MediaToAdd, PageComment, PageCommentCalls, UnsavedEdits } from '../../files/shared'
import type { DirEntry, FileMatch, FileRef, FoundFiles, ProjectFile, ProjectFileChange, ProjectFileComment, ProjectFileWriteResult, WatchedFile } from './types'

export type * from './types'
export { fileRefSharedKind, isFileRef } from './kind'
export { commentCounts, pathInSession, type CommentCount } from './comments'

/**
 * What the renderer asks of main about the project's files: `window.api.projectFiles`. `sessionId` is a session,
 * `path` relative to its folder ("/"-separated, never leaving it). The calls on an existing comment are the ones an
 * artifact's comments have (`PageCommentCalls`).
 */
export interface ProjectFilesCalls extends PageCommentCalls {
  /** Project files (and the app repository's) whose path matches `query`, best first, for the composer's @ menu; a query ending in "/" lists that folder. */
  search(chatId: ChatId, query: string): Promise<FileMatch[]>
  /** Attaches a project file or folder (absolute path, from the @ menu or the Files tab) to the chat's next message as a reference: the new (or already attached) ref's id. */
  attach(chatId: ChatId, path: string): Promise<string>
  /** The files of the session's folder whose path matches `query`, best first (the Files tab's search): those its tree lists, without the gitignored ones. */
  find(sessionId: string, query: string): Promise<FoundFiles>
  /** One folder level of the session's folder (the Files tab), folders first, gitignored entries flagged. */
  list(sessionId: string, path: string): Promise<DirEntry[]>
  /** A file of the session's folder to show as it is (a test case's spec); the Files tab reads with `readText`. */
  read(sessionId: string, path: string): Promise<FileContent>
  /** A file of the session's folder for the editor: its text and version, or why it has none. */
  readText(sessionId: string, path: string): Promise<ProjectFile>
  /**
   * Saves `text` if the file is still at `base` (or at what this session's own last save made of it, so a second quick
   * save never conflicts with the first), keeping its mode, link, byte order mark and line endings. Otherwise nothing is
   * written and `disk` is what is there. `base` null creates the file, only while it is missing: "Save again" after a
   * deletion. Rejects for a file that cannot be edited (`ReadOnlyReason`, not text, over 1 MB).
   */
  write(sessionId: string, path: string, text: string, base: string | null): Promise<ProjectFileWriteResult>
  /**
   * Copies a picture, video or sound next to the document at `path` (in `media/`), for the document to show; one already
   * in the session's folder is used where it is. Nothing is ever replaced, the document is not written. Rejects, in
   * words for the user, for what a document cannot show.
   */
  addMedia(sessionId: string, path: string, media: MediaToAdd): Promise<AddedMedia>
  /**
   * Makes an empty file or folder at `path` and the folders missing on the way (`base/reset.css`). Never replaces: rejects,
   * in words for the user, for a name taken, a file on the way, a name the Files tab would not show or Windows refuses.
   */
  create(sessionId: string, path: string, kind: 'file' | 'folder'): Promise<void>
  /** Renames a file or folder in its own folder (`to` has `from`'s parent: moving is refused); never onto another entry. */
  rename(sessionId: string, from: string, to: string): Promise<void>
  /**
   * Copies files and folders from anywhere (absolute `sources`, what the clipboard holds) into the folder `folder` (""
   * for the top): the relative paths made, in order. Never replaces: a name taken gets "copy", "copy 2"… before its
   * extension. Rejects, in words for the user and copying nothing, for a destination that is git's or Renshi's, a source
   * gone, a name the Files tab would not show, a folder pasted inside itself, more than 5,000 files or 500 MB.
   */
  paste(sessionId: string, folder: string, sources: string[]): Promise<string[]>
  /** Puts files and folders of the session's folder on the system's clipboard, for the file manager to paste; each must be there. */
  copy(sessionId: string, paths: string[]): Promise<void>
  /** Moves a file or folder to the system's trash (the Recycle Bin on Windows); rejects with its refusal, never deletes for good. */
  trash(sessionId: string, path: string): Promise<void>
  /** Keeps a copy of a file's unsaved edits until the next call for it; null once they are saved or dropped. Nothing in the project changes. */
  keepUnsaved(sessionId: string, path: string, edits: Omit<UnsavedEdits, 'path'> | null): Promise<void>
  /** The copies kept, for a window that starts over. */
  unsaved(sessionId: string): Promise<UnsavedEdits[]>
  /** The session's files open in the window, replacing the ones before ([] stops): `fileChanged` tells about these only. */
  watch(sessionId: string, files: WatchedFile[]): Promise<void>
  /** Opens a file with the OS default app: documents and data only, never a program (`OPENABLE_EXTENSIONS`, where a link leads); a folder in the file manager. */
  open(sessionId: string, path: string): Promise<void>
  /** Shows a file or folder of the session's folder in the file manager. */
  reveal(sessionId: string, path: string): Promise<void>
  /** The session's comments on its project's files, oldest first, those on files that are not there now included. The session's state has them too (`SessionData.fileComments`). */
  comments(sessionId: string): Promise<ProjectFileComment[]>
  /**
   * Saves a comment on a file and attaches the file to the chat's next message (`ref`, the one already attached if any).
   * `chatId` null: for a new chat ("New chat"), the ref attached nowhere until `createChat` adopts it (`captures`).
   */
  addComment(
    sessionId: string,
    chatId: ChatId | null,
    path: string,
    comment: Pick<PageComment, 'anchor' | 'body'>
  ): Promise<{ comment: ProjectFileComment; ref: FileRef }>
}

export interface ProjectFilesEvents {
  /** A watched file changed on disk, or stopped changing (`writing`). This session's own saves are not told. */
  fileChanged: ProjectFileChange
  /** The session's comments on project files changed (the user's edits, a message taking them, the agent's reply): the whole list. */
  commentsChanged: { sessionId: string; comments: ProjectFileComment[] }
}

export const projectFilesContract = defineContract<ProjectFilesCalls, ProjectFilesEvents>('projectFiles', {
  calls: {
    search: 'invoke',
    find: 'invoke',
    attach: 'invoke',
    list: 'invoke',
    read: 'invoke',
    readText: 'invoke',
    write: 'invoke',
    addMedia: 'invoke',
    create: 'invoke',
    rename: 'invoke',
    trash: 'invoke',
    paste: 'invoke',
    copy: 'invoke',
    keepUnsaved: 'invoke',
    unsaved: 'invoke',
    watch: 'invoke',
    open: 'invoke',
    reveal: 'invoke',
    comments: 'invoke',
    addComment: 'invoke',
    updateComment: 'invoke',
    reply: 'invoke',
    deleteComment: 'invoke'
  },
  events: { fileChanged: true, commentsChanged: true }
})
