import { formatSize } from '../../files/shared'
import type { FileRef } from '../shared'

/** A project file or folder the user points at: its path (nothing was copied). */
export function fileRefPrompt(ref: FileRef): string {
  const what = ref.type === 'dir' ? 'folder' : 'file'
  return [
    `# ${ref.type === 'dir' ? 'Folder' : 'File'} of the project: ${ref.file}`,
    `The user points at the project's ${what} ${ref.file}${ref.type === 'file' ? ` (${formatSize(ref.size)})` : ''}: ${ref.path}. ${ref.type === 'dir' ? 'Read it there.' : 'Open it from that path; it may have changed since you last read it.'}`
  ].join('\n')
}
