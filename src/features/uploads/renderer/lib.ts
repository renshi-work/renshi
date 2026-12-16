import { copiedFiles, givenFiles, pastedFiles } from '../../files/renderer'
import { formatSize } from '../../files/shared'
import { isLongPaste, lineCount, pastedTextTitle, type Upload, type UploadItem } from '../shared'
import { baseName } from '@/workspace/list-tab'
import { fileType } from '@/lib/file-formats'
import { report } from '@/lib/report'

export { fileType }

/** "PNG image", "PDF document", "Folder", "Pasted text"; else the extension in capitals. */
export function uploadType(u: Upload): string {
  if (u.source === 'folder') return 'Folder'
  if (u.source === 'text') return 'Pasted text'
  return fileType(u.name)
}

const count = (n: number) => n.toLocaleString()

/** The OS's own files: every folder copy leaves them out without a word. */
const OS_FILES = new Set(['.DS_Store', 'Thumbs.db', 'desktop.ini'])

/** What a folder's copy left out that the user may care about (the OS's own files left out). */
export const notableLeftOut = (u: Upload): string[] =>
  u.source === 'folder' ? (u.leftOut ?? []).filter((path) => !OS_FILES.has(baseName(path))) : []

/** The hover card's and preview's details: type (not for a pasted text), a folder's files, size, pixels (and the original's when it was scaled down), lines. */
export function uploadFacts(u: Upload): string[] {
  // A pasted text's title already says what it is.
  const facts = u.source === 'text' ? [] : [uploadType(u)]
  if (u.source === 'folder' && u.files !== undefined) facts.push(`${count(u.files)} file${u.files === 1 ? '' : 's'}`)
  if (u.size) facts.push(formatSize(u.size))
  if (u.image) {
    const { width, height, resizedFrom } = u.image
    facts.push(`${count(width)} × ${count(height)}`)
    if (resizedFrom) facts.push(`scaled down from ${count(resizedFrom.width)} × ${count(resizedFrom.height)}`)
  }
  if (u.source === 'text') facts.push(`${count(u.lines ?? 0)} lines`, `${count(u.chars ?? 0)} characters`)
  return facts
}

/** Files from a drop or a paste: their paths when they have one (from disk), else their bytes. */
export const filesToItems = (files: File[]): Promise<UploadItem[]> => givenFiles(files)

/** How an item reads while it is being uploaded (its pending pill). */
export function itemTitle(item: UploadItem): string {
  if ('text' in item) return pastedTextTitle(item.text, lineCount(item.text))
  if ('path' in item) return item.path.split(/[\\/]/).filter(Boolean).pop() ?? item.path
  return item.name ?? 'Image'
}

/**
 * A paste that hands the agent something: files and images, a long text (a "Pasted text"), or
 * files copied in the file manager (main reads their paths, since the page only sees an icon or
 * nothing). True when it took the paste; a short text is left to the field.
 */
export function pasteUploads(data: DataTransfer, onItems: (items: UploadItem[]) => void): boolean {
  const files = pastedFiles(data)
  if (files) {
    report(files.then(onItems), 'Could not paste')
    return true
  }
  const text = data.getData('text/plain')
  if (text && isLongPaste(text)) {
    onItems([{ text }])
    return true
  }
  if (text) return false
  // Nothing the field takes (no text): maybe files copied in the file manager.
  report(copiedFiles().then((copied) => copied.length && onItems(copied)), 'Could not paste')
  return true
}
