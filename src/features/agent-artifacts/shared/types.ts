/**
 * The agent-artifacts feature's types, moved out of src/shared/types.ts (restructure plan, decision 21).
 */
import type { ChatId } from '../../../shared/core/ids'
import type { FolderEntry, PageComment, SentComment, UnsavedEdits } from '../../files/shared'

/**
 * An agent artifact (or comments on one), or a file or sub-folder inside a folder artifact, handed to
 * the agent with a message: the chip in the composer. One per artifact (or file) and message; it only
 * lives for one message, like a test-case selection.
 */
export interface ArtifactRef {
  kind: 'artifact-ref'
  id: string
  /** Holds ref.json, the same data. Never the artifact itself. */
  dir: string
  createdAt: number
  /** Went out with a message (`Attachables.markSent`): kept from then on, even once that chat is deleted (see `Attachables.sweepDetached`). */
  sent?: true
  /** The chat it was attached in. */
  capturedIn?: ChatId
  /** The AgentArtifact it points at. */
  artifactId: string
  /** A file or sub-folder inside a folder artifact, "/"-separated; unset = the whole artifact. */
  file?: string
  /** With `file`: whether it is a file or a folder. */
  fileType?: 'file' | 'dir'
  /** With `file`: the folder artifact's title. */
  folder?: string
  /** Its title (with `file`: the file's name) and the artifact's type when the message was sent (or now, until then). */
  title: string
  type: AgentArtifactType
  /** Absolute path of the file or folder (with `file`: of that file inside the folder). */
  path: string
  /** The comments that went out with the message, filled when it is sent (never for a `file` ref). */
  comments: (SentComment & Pick<ArtifactComment, 'file'>)[]
}

/** A top-level `.md` file of the artifacts folder is a document, any other top-level file a file, a top-level folder a folder artifact. */
export type AgentArtifactType = 'document' | 'file' | 'folder'

/**
 * Something the agent wrote for the user to read, edit and comment: a file or folder in
 * <session cwd>/.renshi/artifacts/ (the agent writes it with its own file tools; main watches
 * the folder). Listed in the Artifacts tab.
 */
export interface AgentArtifact {
  id: string
  /** Relative to the artifacts folder: "checkout-test-cases.md", "regression-pack". */
  path: string
  type: AgentArtifactType
  /** What to call it: `customTitle`, else the document's first heading, else the file's name. */
  title: string
  /** Set by Rename or by the agent (`set_artifact_title`). */
  customTitle?: string
  description?: string
  createdAt: number
  /** Last change on disk (newest file of a folder). */
  updatedAt: number
  updatedBy: 'agent' | 'user'
  /** When the user last looked at its latest state; it is unread while the agent changed it since. */
  seenAt?: number
  /** The agent is writing it right now: its files are read-only meanwhile. */
  writing?: boolean
  /**
   * No longer on disk (the agent renamed or deleted it): kept with its versions and comments while it has text the user
   * never saved, until the user closes or deletes it.
   */
  gone?: true
  /** Folders: how many files they hold, nested ones included. */
  files?: number
  /** Number of saved versions of a document or a text file at the top (see ArtifactVersion). */
  versions?: number
}

/** One file or folder inside a folder artifact. `gone`: not on disk, listed for the unsaved edits kept in its versions. */
export type ArtifactEntry = FolderEntry & { gone?: true }

/** Comments work the same on a project file: their types and rules are the files feature's. */
export type { CommentAnchor, CommentReply, CommentStatus, PageComment, PageCommentPatch } from '../../files/shared'

/** The user's comment on an agent artifact, sent to the agent with the next message. */
export interface ArtifactComment extends PageComment {
  artifactId: string
  /** File inside a folder artifact, relative to it; "" for a document. */
  file: string
}

/** A saved state of a text file of an artifact. */
export interface ArtifactVersion {
  id: string
  /** 1, 2, 3… per file. */
  number: number
  at: number
  author: 'agent' | 'user'
  /** e.g. "Your unsaved edits" when the agent wrote over them. */
  label?: string
}

/** A file of an artifact as read for its page. `mtime` goes back with the next write. */
export type ArtifactFile =
  /** `readOnly`: not valid UTF-8, so saving it would damage it. */
  | { kind: 'text'; text: string; mtime: number; size: number; readOnly?: 'encoding' }
  | { kind: 'binary'; mtime: number; size: number }
  /** Over 1 MB: `text` is its first part. */
  | { kind: 'too-large'; mtime: number; size: number; text: string }
  | { kind: 'missing' }

/** The result of saving a file: `conflict` when the agent changed or deleted it first (the user's text was kept as a version). */
export interface ArtifactWriteResult {
  mtime: number
  conflict?: boolean
}

/** A copy of the user's unsaved edits in a file of an artifact. `path`: the artifact's, in the artifacts folder. */
export interface UnsavedArtifactEdits extends UnsavedEdits {
  artifactId: string
  file: string
}
