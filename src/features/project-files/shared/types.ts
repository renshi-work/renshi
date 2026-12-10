/**
 * The project-files feature's types, moved out of src/shared/types.ts (restructure plan, decision 21).
 */
import type { ChatId } from '../../../shared/core/ids'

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
}

/** A project file or folder the @ menu offers (`searchFiles`). */
export interface FileMatch {
  /** Absolute path. */
  path: string
  /** As shown: relative to the session's folder, or starting with the app repository's name; "/"-separated. */
  file: string
  type: 'file' | 'dir'
}

export interface DirEntry {
  name: string
  /** Relative to the session's cwd. */
  path: string
  dir: boolean
  /** Matched by .gitignore. */
  ignored?: boolean
}
