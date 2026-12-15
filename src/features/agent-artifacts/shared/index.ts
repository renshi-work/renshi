import { defineContract } from '../../../shared/ipc-contract'
import type { ChatId } from '../../../shared/core/ids'
import type {
  AgentArtifact,
  ArtifactComment,
  ArtifactFile,
  ArtifactEntry,
  ArtifactRef,
  ArtifactVersion,
  ArtifactWriteResult,
  PageCommentPatch
} from './types'

export type * from './types'
export { artifactRefSharedKind, isArtifactRef } from './kind'

/**
 * What the renderer asks of main about a session's agent artifacts and the user's comments on them:
 * `window.api.agentArtifacts`. `file` is a file inside a folder artifact ("/"-separated), "" for a document or file.
 * Comments belong to the artifact, so they are calls of this one contract.
 */
export interface AgentArtifactsCalls {
  /** The files and folders inside a folder artifact, every level, folders first. */
  entries(sessionId: string, artifactId: string): Promise<ArtifactEntry[]>
  /** A file of an agent artifact (`file` "" for a file at the top), for its page. */
  read(sessionId: string, artifactId: string, file: string): Promise<ArtifactFile>
  /** Opens a file with the default app: documents and data only, never a program (`OPENABLE_EXTENSIONS`). */
  open(sessionId: string, artifactId: string, file: string): Promise<void>
  /**
   * Saves the user's edit of a text file. `baseMtime` is the `mtime` it was read (or last saved) with, 0 to write a
   * deleted file again; any other text on disk is left there and the user's becomes a version.
   */
  writeText(sessionId: string, artifactId: string, file: string, text: string, baseMtime: number): Promise<ArtifactWriteResult>
  /** Sets the display title; an empty title goes back to the derived one. The file keeps its name. */
  rename(sessionId: string, artifactId: string, title: string): Promise<void>
  /** Deletes the file or folder, its versions and its comments; its chips that were not sent go too. */
  delete(sessionId: string, artifactId: string): Promise<void>
  /** Shows the artifact (or one of its files) in the file manager. */
  reveal(sessionId: string, artifactId: string, file?: string): Promise<void>
  /** The user looked at its latest state: no longer unread. */
  seen(sessionId: string, artifactId: string): Promise<void>
  /** Saved versions of a text file of an artifact, oldest first. */
  versions(sessionId: string, artifactId: string, file: string): Promise<ArtifactVersion[]>
  /** One saved version's text. */
  version(sessionId: string, artifactId: string, file: string, versionId: string): Promise<string>
  /** Puts a version back as the current file (the current text is kept as a version first). */
  restore(sessionId: string, artifactId: string, file: string, versionId: string): Promise<ArtifactFile>
  /**
   * Adds the artifact (with its unsent comments), or a file or sub-folder of a folder artifact ("/"-separated
   * `file`), to the chat's next message. The id of the chip (an ArtifactRef) attached for it, a new one or the one already attached.
   */
  attach(chatId: ChatId, artifactId: string, file?: string): Promise<string>
  /**
   * Saves a comment on the artifact and attaches the artifact's chip to the chat's next message. `chatId` null:
   * for a new chat ("New chat"), the chip attached nowhere until `createChat` adopts it (`captures`).
   */
  addComment(
    sessionId: string,
    chatId: ChatId | null,
    artifactId: string,
    comment: Pick<ArtifactComment, 'file' | 'anchor' | 'body'>
  ): Promise<{ comment: ArtifactComment; ref: ArtifactRef }>
  /** Edits a comment: its text, resolved or open again, where its passage is now, or outdated as the renderer found it. */
  updateComment(sessionId: string, commentId: string, patch: PageCommentPatch): Promise<void>
  /** The user's reply: it reopens the thread. */
  reply(sessionId: string, commentId: string, body: string): Promise<void>
  deleteComment(sessionId: string, commentId: string): Promise<void>
}

export interface AgentArtifactsEvents {
  /** A session's artifacts or comments changed (the agent wrote, the user edited, commented, renamed…): the whole lists. */
  changed: { sessionId: string; agentArtifacts: AgentArtifact[]; comments: ArtifactComment[] }
  /** The agent checks an app it is building (check_app): show that folder artifact in the session's Artifacts tab, its preview at `path`. */
  show: { sessionId: string; artifactId: string; path?: string }
}

export const agentArtifactsContract = defineContract<AgentArtifactsCalls, AgentArtifactsEvents>('agentArtifacts', {
  calls: {
    entries: 'invoke',
    read: 'invoke',
    open: 'invoke',
    writeText: 'invoke',
    rename: 'invoke',
    delete: 'invoke',
    reveal: 'invoke',
    seen: 'invoke',
    versions: 'invoke',
    version: 'invoke',
    restore: 'invoke',
    attach: 'invoke',
    addComment: 'invoke',
    updateComment: 'invoke',
    reply: 'invoke',
    deleteComment: 'invoke'
  },
  events: { changed: true, show: true }
})
