/**
 * The files feature's types, moved out of src/shared/types.ts (restructure plan, decision 21).
 */

export type FileContent =
  | { kind: 'text'; text: string; size: number }
  | { kind: 'binary'; size: number }
  /** Over the viewer's limit (1 MB): `text` is its first part. */
  | { kind: 'too-large'; size: number; text?: string }

/** One file or folder inside a folder the session keeps (a folder artifact, an uploaded folder). */
export interface FolderEntry {
  /** Relative to the folder, "/"-separated. */
  path: string
  type: 'file' | 'dir'
  size: number
  updatedAt: number
}

/**
 * Text the user typed in a file and that is not in it yet, as kept for a window that goes without asking (a reload, a
 * crash). `path` is the tab's own name for the file; `base`: what the edits start from.
 */
export interface UnsavedEdits {
  path: string
  text: string
  base: { text: string; version: string }
}
