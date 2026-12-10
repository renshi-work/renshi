/**
 * The uploads feature's types, moved out of src/shared/types.ts (restructure plan, decision 21).
 */
import type { ChatId } from '../../../shared/core/ids'

/** Why an upload is left out of the message (its chip stays, struck through). */
export type UploadProblem = 'too-large' | 'unreadable'

/**
 * A file, folder or long text the user gave the agent (paste, drop, the paperclip's "Upload from
 * computer…"), copied into <session files folder>/uploads/<time>-<id>/ (sessions/briefing.ts `filesDir`) with upload.json. A folder
 * is copied whole (its sub-folders and files), within UPLOAD_FOLDER_MAX_FILES and
 * UPLOAD_FOLDER_MAX_BYTES, leaving out UPLOAD_SKIPPED_NAMES and links.
 */
export interface Upload {
  kind: 'upload'
  id: string
  /** Holds the copy (`file`) and upload.json. */
  dir: string
  createdAt: number
  /** Went out with a message (`Attachables.markSent`): kept from then on, even once that chat is deleted (see `Attachables.sweepDetached`). */
  sent?: true
  /** The chat it was attached in. */
  capturedIn?: ChatId
  source: 'file' | 'folder' | 'text'
  /** What the chip shows: the file or folder name with its extension; "Pasted text" for a text. */
  name: string
  /** The copy (a file, or a folder's top folder) inside `dir`; absent when nothing was copied (too large, unreadable). */
  file?: string
  /** Absolute: the copy (the original path when nothing was copied). */
  path: string
  /** Where it was copied from, when it came as a path (dropped, picked, copied in the file manager). */
  from?: string
  /** May be empty; the extension is the better hint. */
  mimeType: string
  /** Bytes (every file of a folder). */
  size: number
  /** A folder's files (every level). */
  files?: number
  /** What a folder's copy left out ("/"-separated, relative to the folder): UPLOAD_SKIPPED_NAMES, links, unreadable entries. */
  leftOut?: string[]
  /** Pixels of the copy; `resizedFrom` when it was scaled down for the agents (the original's size). */
  image?: { width: number; height: number; resizedFrom?: { width: number; height: number; size: number } }
  /** A pasted text's size, and its first lines for the hover card. */
  lines?: number
  chars?: number
  excerpt?: string
  problem?: UploadProblem
}

/**
 * A file or folder inside an uploaded folder, handed to the agent with a message: the chip in the
 * composer. One per item and message; it only lives for one message, like an ArtifactRef.
 */
export interface UploadRef {
  kind: 'upload-ref'
  id: string
  /** Holds ref.json, the same data. Never the file itself. */
  dir: string
  createdAt: number
  /** Went out with a message (`Attachables.markSent`): kept from then on, even once that chat is deleted (see `Attachables.sweepDetached`). */
  sent?: true
  /** The chat it was attached in. */
  capturedIn?: ChatId
  /** The folder Upload it is part of. */
  uploadId: string
  /** That upload's name. */
  folder: string
  /** Inside the uploaded folder, "/"-separated. */
  file: string
  type: 'file' | 'dir'
  /** Absolute path of the copy. */
  path: string
  /** Bytes (0 for a folder). */
  size: number
}

/** One thing to upload, as the renderer gives it: a path (dropped, copied, picked), bytes (a pasted image), or a long paste. */
export type UploadItem = { path: string } | { name?: string; mimeType: string; data: Uint8Array } | { text: string; name?: string }
