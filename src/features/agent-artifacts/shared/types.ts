/**
 * The agent-artifacts feature's types, moved out of src/shared/types.ts (restructure plan, decision 21).
 */
import type { ChatId } from '../../../shared/core/ids'
import type { FolderEntry } from '../../files/shared'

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
  comments: { id: string; file: string; anchor: CommentAnchor; body: string; replies: CommentReply[] }[]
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
  /** Folders: how many files they hold, nested ones included. */
  files?: number
  /** Number of saved versions of a document or a text file at the top (see ArtifactVersion). */
  versions?: number
}

/** One file or folder inside a folder artifact. */
export type ArtifactEntry = FolderEntry

/** What a comment points at: a passage of a markdown file, a line of another text file, or a whole file. */
export type CommentAnchor =
  /** The quoted text as rendered (no markdown syntax), with up to 32 characters around it to find it again. */
  | { type: 'text'; quote: string; prefix: string; suffix: string }
  /**
   * 1-based line, with its text to find it again after edits. Several lines: `end`, the last one, `text` holding them
   * all. `column` (from 0) when only a part of the line was selected: `text` is then that part.
   */
  | { type: 'line'; line: number; text: string; end?: number; column?: number }
  | { type: 'file' }

export interface CommentReply {
  id: string
  author: 'user' | 'agent'
  body: string
  createdAt: number
}

/** open: saved, not sent yet; sent: went out with a message; resolved: done (by either side). */
export type CommentStatus = 'open' | 'sent' | 'resolved'

/** What the renderer may change on a comment: its text, status, `outdated`, and where its passage is after an edit (an anchor of the same type). */
export type PageCommentPatch = Partial<Pick<PageComment, 'body' | 'status' | 'outdated' | 'anchor'>>

/** The user's comment on an agent artifact, sent to the agent with the next message. */
export interface ArtifactComment extends PageComment {
  artifactId: string
  /** File inside a folder artifact, relative to it; "" for a document. */
  file: string
}

/** The user's comment on an open file, whatever tab it is open in: what the file page shows and edits. */
export interface PageComment {
  id: string
  anchor: CommentAnchor
  body: string
  createdAt: number
  status: CommentStatus
  /** The anchored text or line is no longer in the file (reported by the renderer). */
  outdated?: boolean
  replies: CommentReply[]
  /** Older comments may say 'agent': the agent could resolve them before it was limited to replying. */
  resolvedBy?: 'user' | 'agent'
  resolvedAt?: number
  /** The chat it went to. */
  sentIn?: ChatId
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
