import type { GitFileStatus } from '../../changes/shared'

/**
 * What marks a file in the Files tree: its row ends with one mark at most, the rest is in its tooltip. Pure; FileMark.tsx
 * draws it.
 */

/** What is known of the files, by their path in the session's folder. */
export interface FileStates {
  /** Uncommitted files. */
  changes: ReadonlyMap<string, GitFileStatus>
  /** Edited and not saved. */
  unsaved: ReadonlySet<string>
  /** Being written by the agent. */
  writing: ReadonlySet<string>
  /** Open comments, by file. */
  comments: ReadonlyMap<string, number>
}

export type FileMark = { kind: 'writing' } | { kind: 'unsaved' } | { kind: 'comments'; count: number } | { kind: 'git'; status: GitFileStatus }

/** A closed folder's mark: what it holds. */
export type FolderMark = { kind: 'unsaved' } | { kind: 'comments'; count: number } | { kind: 'changes' }

/** The one mark of a file, the first that applies: the agent writes it, unsaved edits, open comments, its git letter. */
export function fileMark(path: string, states: FileStates): FileMark | null {
  if (states.writing.has(path)) return { kind: 'writing' }
  if (states.unsaved.has(path)) return { kind: 'unsaved' }
  const count = states.comments.get(path) ?? 0
  if (count > 0) return { kind: 'comments', count }
  const status = states.changes.get(path)
  return status ? { kind: 'git', status } : null
}

/** Every folder holding a file with something to tell, with its mark while it is closed: unsaved edits, the open comments added up, changes. */
export function folderMarks({ changes, unsaved, comments }: FileStates): Map<string, FolderMark> {
  const marks = new Map<string, FolderMark>()
  const above = (path: string, mark: (folder: string) => void) => {
    for (let slash = path.lastIndexOf('/'); slash > 0; slash = path.lastIndexOf('/', slash - 1)) mark(path.slice(0, slash))
  }
  // The least urgent first: the next ones write over it.
  for (const path of changes.keys()) above(path, (folder) => marks.set(folder, { kind: 'changes' }))
  for (const [path, count] of comments) {
    if (count <= 0) continue
    above(path, (folder) => {
      const mark = marks.get(folder)
      marks.set(folder, { kind: 'comments', count: count + (mark?.kind === 'comments' ? mark.count : 0) })
    })
  }
  for (const path of unsaved) above(path, (folder) => marks.set(folder, { kind: 'unsaved' }))
  return marks
}

export const STATUS_WORDS: Record<GitFileStatus, string> = {
  modified: 'Modified',
  added: 'Added',
  deleted: 'Deleted',
  renamed: 'Renamed',
  untracked: 'Untracked',
  conflicted: 'Conflicted'
}

export const commentWords = (count: number) => `${count} open comment${count === 1 ? '' : 's'}`

/** Everything that applies to a file ("Added · 2 open comments · Unsaved"), for its row's tooltip; '' when nothing does. */
export function fileFacts(path: string, states: FileStates): string {
  const status = states.changes.get(path)
  const comments = states.comments.get(path) ?? 0
  return [status && STATUS_WORDS[status], comments > 0 && commentWords(comments), states.unsaved.has(path) && 'Unsaved', states.writing.has(path) && 'The agent is writing']
    .filter(Boolean)
    .join(' · ')
}
