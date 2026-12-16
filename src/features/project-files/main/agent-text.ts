import { commentsSection } from '../../files/main'
import { formatSize } from '../../files/shared'
import type { FileRef } from '../shared'

/**
 * A project file or folder the user points at: its path (nothing was copied), and the user's comments on the file.
 * `canReply`: see `commentsSection`.
 */
export function fileRefPrompt(ref: FileRef, canReply = true): string {
  const what = ref.type === 'dir' ? 'folder' : 'file'
  const lines = [
    `# ${ref.type === 'dir' ? 'Folder' : 'File'} of the project: ${ref.file}`,
    `The user points at the project's ${what} ${ref.file}${ref.type === 'file' ? ` (${formatSize(ref.size)})` : ''}: ${ref.path}. ${ref.type === 'dir' ? 'Read it there.' : 'Open it from that path; it may have changed since you last read it.'}`
  ]
  if (ref.comments?.length) {
    lines.push('It is a file of the project, not an artifact: edit it in place, at that path, and write no copy of it.')
    if (ref.gone) lines.push('It is not there now: it was renamed or deleted, or is on another branch. Find out which before you change anything, and do not create it again unless the user wants it back.')
    lines.push(...commentsSection(ref.comments, canReply))
  }
  return lines.join('\n')
}
