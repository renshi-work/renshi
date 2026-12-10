import { fileExtension, formatSize } from '../../files/shared'
import { imageExtension, isLongPaste, lineCount, pastedTextTitle, screenshotName, type Upload, type UploadItem } from '../shared'
import { baseName } from '@/workspace/list-tab'
import { fileType } from '@/lib/file-formats'
import { uploadsClient } from './client'
import { filePath } from '@/lib/clients'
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

/** Chromium calls every pasted picture "image.png": those get an OS-style screenshot name instead. */
const unnamed = (file: File) => !file.name || /^image\.\w+$/i.test(file.name)

/** Files from a drop or a paste: their paths when they have one (from disk), else their bytes. */
export async function filesToItems(files: File[]): Promise<UploadItem[]> {
  const now = new Date()
  return Promise.all(
    files.map(async (file): Promise<UploadItem> => {
      const path = filePath(file)
      if (path) return { path }
      const name = unnamed(file) ? screenshotName(now, imageExtension(file.type) || fileExtension(file.name) || 'png') : file.name
      return { name, mimeType: file.type, data: new Uint8Array(await file.arrayBuffer()) }
    })
  )
}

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
  const files = [...data.files]
  const text = data.getData('text/plain')
  // Office apps (Excel, Word, Numbers, Keynote…) put a picture of the selection next to its text and
  // markup: what was copied is the text. A file manager's copy carries no markup.
  const richText = !!text.trim() && (data.types.includes('text/html') || data.types.includes('text/rtf'))
  if (files.length && !richText) {
    // A file copied in the file manager may reach the page as its icon: its real paths come first,
    // unless main found fewer than the page got (Windows only gives main the first file).
    const pasted = uploadsClient
      .clipboardPaths()
      .then(async (paths) => onItems(paths.length && paths.length >= files.length ? paths.map((path) => ({ path })) : await filesToItems(files)))
    report(pasted, 'Could not paste')
    return true
  }
  if (text && isLongPaste(text)) {
    onItems([{ text }])
    return true
  }
  if (text) return false
  // Nothing the field takes (no text): maybe files copied in the file manager.
  report(uploadsClient.clipboardPaths().then((paths) => paths.length && onItems(paths.map((path) => ({ path })))), 'Could not paste')
  return true
}
