import { open, stat } from 'node:fs/promises'
import { containedPath } from '../../../main/platform'
import type { FileContent } from '../shared'

/** Larger files are not read for a preview, nor edited. */
export const MAX_FILE = 1024 * 1024

/** Not text: a NUL byte near the start. */
export const isBinary = (bytes: Buffer) => bytes.subarray(0, 8000).includes(0)

/**
 * `rel` inside `folder`, or an error for a path that tries to leave it ("..", an absolute path elsewhere). Links are
 * followed on purpose: in the user's own project they are legitimate (pnpm, monorepos) and the Files tab shows them.
 */
export function insideFolder(folder: string, rel: string): string {
  const path = containedPath(folder, rel, { allowRoot: true })
  if (!path) throw new Error('That path is outside the session folder.')
  return path
}

/** A file of `folder` for a viewer: its text, or why it is not shown (binary, over 1 MB). */
export async function readFileContent(folder: string, rel: string): Promise<FileContent> {
  const path = insideFolder(folder, rel)
  const info = await stat(path)
  if (info.size > MAX_FILE) return { kind: 'too-large', size: info.size }
  const handle = await open(path, 'r')
  try {
    const buffer = await handle.readFile()
    if (isBinary(buffer)) return { kind: 'binary', size: info.size }
    return { kind: 'text', text: buffer.toString('utf8'), size: info.size }
  } finally {
    await handle.close()
  }
}
