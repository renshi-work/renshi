import { isPending, isUnresolved } from '../../files/shared'
import type { FileRef, ProjectFileComment } from './types'

/**
 * A file or folder's path as its comments name it: relative to the session's folder `cwd`, "/"-separated. Undefined for
 * the app repository's, which the session does not work in and Files does not show.
 */
export function pathInSession(ref: Pick<FileRef, 'path' | 'file'>, cwd: string): string | undefined {
  const root = cwd.replace(/[\\/]+$/, '')
  return ref.path.startsWith(root) && /[\\/]/.test(ref.path[root.length] ?? '') ? ref.file : undefined
}

/** A file's comments, for a row of the tree. */
export interface CommentCount {
  /** Not resolved yet, sent or not: the mark of a row, as in Artifacts. */
  unresolved: number
  /** Those of them still to go out with a message. */
  unsent: number
}

/** The files that have unresolved comments, by path relative to the session's folder (a file that is not there now included). */
export function commentCounts(comments: readonly ProjectFileComment[]): Map<string, CommentCount> {
  const counts = new Map<string, CommentCount>()
  for (const c of comments) {
    if (!isUnresolved(c)) continue
    const { unresolved, unsent } = counts.get(c.path) ?? { unresolved: 0, unsent: 0 }
    counts.set(c.path, { unresolved: unresolved + 1, unsent: unsent + (isPending(c) ? 1 : 0) })
  }
  return counts
}
