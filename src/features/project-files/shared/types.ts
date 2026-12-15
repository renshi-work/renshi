/**
 * The project-files feature's types, moved out of src/shared/types.ts (restructure plan, decision 21).
 */
import type { ChatId } from '../../../shared/core/ids'
import type { PageComment, SentComment } from '../../files/shared'

/**
 * A file or folder of the project (the session's folder, or the app repository) handed to the agent
 * with a message: a path, never a copy. One per item and message; it only lives for one message,
 * like an UploadRef.
 */
export interface FileRef {
  kind: 'file-ref'
  id: string
  /** Holds ref.json, the same data. Never the file itself. */
  dir: string
  createdAt: number
  /** Went out with a message (`Attachables.markSent`): kept from then on (see `Attachables.sweepDetached`). */
  sent?: true
  /** The chat it was attached in. */
  capturedIn?: ChatId
  /** Absolute path. */
  path: string
  /** As shown: relative to the session's folder ("tests/e2e/checkout.spec.ts"), or starting with the app repository's name. */
  file: string
  type: 'file' | 'dir'
  /** Bytes (0 for a folder). */
  size: number
  /**
   * A file's comments that went out with the message, on the message's own copy of the ref: the one the session keeps
   * has none, so attaching it again carries only the comments open by then.
   */
  comments?: SentComment[]
  /** With `comments`: the file was not there when the message went out. */
  gone?: true
}

/** The user's comment on a file of the project, kept with the session, never in the project. */
export interface ProjectFileComment extends PageComment {
  /** The file, relative to the session's folder, "/"-separated. */
  path: string
}

/** A project file or folder the @ menu offers (`searchFiles`). */
export interface FileMatch {
  /** Absolute path. */
  path: string
  /** As shown: relative to the session's folder, or starting with the app repository's name; "/"-separated. */
  file: string
  type: 'file' | 'dir'
}

/** What the Files tab's search finds (`find`). */
export interface FoundFiles {
  /** Relative to the session's folder, best first; "/"-separated. */
  files: string[]
  /** More match than are listed. */
  more: boolean
}

export interface DirEntry {
  name: string
  /** Relative to the session's cwd. */
  path: string
  dir: boolean
  /** Matched by .gitignore. */
  ignored?: boolean
}

/**
 * A file of the session's folder for the editor (`readText`). `version` identifies what is on disk: a hash of its
 * bytes (of its size and time for a file too large to read). It is what `write` and `watch` compare.
 */
export type ProjectFile =
  | {
      kind: 'text'
      /** Every line ends with "\n" and a byte order mark is left out: `write` puts the file's own back. */
      text: string
      version: string
      size: number
      /** Why `write` would refuse it; unset when it can be edited. */
      readOnly?: ReadOnlyReason
      /** The file is a link, or under one, that leads out of the session's folder: where it really is, which a save changes. */
      linkedTo?: string
    }
  /** Not text: never editable. */
  | { kind: 'binary'; version: string; size: number }
  /** Over the viewer's limit (1 MB), never editable: `text` is its first part, when it is text. */
  | { kind: 'too-large'; version: string; size: number; text?: string }
  | { kind: 'missing' }

/**
 * `encoding`: not valid UTF-8, so `text` shows replacement characters and saving it would damage the file;
 * `protected`: git's own data or Renshi's files folder; `permission`: the file itself may not be written.
 */
export type ReadOnlyReason = 'encoding' | 'protected' | 'permission'

/** Text typed in Files and not saved, as kept for a window that goes without asking (a reload, a crash). `base`: what the edits start from. */
export interface UnsavedEdits {
  path: string
  text: string
  base: { text: string; version: string }
}

/** `write`'s answer: the version now on disk, or, when nothing was written, what is there instead of `base`. */
export type ProjectFileWriteResult = { ok: true; version: string } | { ok: false; disk: ProjectFile }

/** A file open in the window (`watch`). */
export interface WatchedFile {
  path: string
  /** The version the window shows (null: it knows the file is deleted): any other one on disk is told. Unset: from now on. */
  version?: string | null
}

/** Payload of the `fileChanged` event: a watched file is no longer what the window was last told. */
export interface ProjectFileChange {
  sessionId: string
  /** As given to `watch`. */
  path: string
  /** What is on disk now; null once deleted. */
  version: string | null
  /** `agent` when a chat of this session was working as it changed. */
  by: 'agent' | 'other'
  /** More writes may follow: true until about 2 s without one (or the agent's turn ends), told by a last event with false. */
  writing: boolean
}
