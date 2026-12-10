/**
 * The files feature's types, moved out of src/shared/types.ts (restructure plan, decision 21).
 */

export type FileContent =
  | { kind: 'text'; text: string; size: number }
  | { kind: 'binary'; size: number }
  | { kind: 'too-large'; size: number }

/** One file or folder inside a folder the session keeps (a folder artifact, an uploaded folder). */
export interface FolderEntry {
  /** Relative to the folder, "/"-separated. */
  path: string
  type: 'file' | 'dir'
  size: number
  updatedAt: number
}
