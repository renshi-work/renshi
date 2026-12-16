import { open, type FileHandle } from 'node:fs/promises'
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

/** Valid UTF-8: its text gives the same bytes back, so saving an edit of it damages nothing. */
export const isUtf8 = (bytes: Buffer) => Buffer.from(bytes.toString('utf8')).equals(bytes)

/** The first `MAX_FILE` bytes of a larger file as text, up to its last whole line; undefined when it is not text. */
export async function firstPart(handle: FileHandle): Promise<string | undefined> {
  const { buffer, bytesRead } = await handle.read(Buffer.alloc(MAX_FILE), 0, MAX_FILE, 0)
  const bytes = buffer.subarray(0, bytesRead)
  if (isBinary(bytes)) return undefined
  const end = bytes.lastIndexOf(10)
  return bytes.subarray(0, end < 0 ? undefined : end + 1).toString('utf8')
}

/** A file of `folder` for a viewer: its text (the first part of one over 1 MB), or that it is not text. */
export async function readFileContent(folder: string, rel: string): Promise<FileContent> {
  const path = insideFolder(folder, rel)
  const handle = await open(path, 'r')
  try {
    const info = await handle.stat()
    if (info.size > MAX_FILE) {
      const text = await firstPart(handle)
      return text === undefined ? { kind: 'binary', size: info.size } : { kind: 'too-large', size: info.size, text }
    }
    const buffer = await handle.readFile()
    if (isBinary(buffer)) return { kind: 'binary', size: info.size }
    return { kind: 'text', text: buffer.toString('utf8'), size: info.size }
  } finally {
    await handle.close()
  }
}
