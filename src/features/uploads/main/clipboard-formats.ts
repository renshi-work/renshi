import { pathToFileURL } from 'node:url'

/**
 * What the file managers read as copied files, built without Electron (the writer is `writeClipboardFiles`, electron.ts):
 * one clipboard entry per object, its formats by name.
 */

/** Electron's name for a raw OS clipboard format. */
export const rawFormat = (format: string) => `electron application/osclipboard;format="${format}"`

/** One clipboard entry: its data by format. */
export type ClipboardEntry = Record<string, string>

const escapeXml = (text: string) => text.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[c]!)

/** The legacy list Finder still reads: an XML property list of the paths. */
export function filenamesPlist(paths: readonly string[]): string {
  const strings = paths.map((path) => `\t<string>${escapeXml(path)}</string>`).join('\n')
  return `<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">\n<plist version="1.0">\n<array>\n${strings}\n</array>\n</plist>\n`
}

/**
 * The entries putting `paths` (absolute) on the clipboard as copied files. macOS: one entry per file with its
 * `public.file-url`, the first also with `NSFilenamesPboardType` and the paths as text. Linux: one entry with the URI
 * list (CRLF, RFC 2483), GNOME's list (Nautilus, and what Dolphin and others read too) and the paths as text.
 */
export function clipboardFileFormats(paths: readonly string[], os: 'mac' | 'linux'): ClipboardEntry[] {
  const urls = paths.map((path) => pathToFileURL(path).href)
  const text = paths.join('\n')
  if (os === 'mac') {
    return urls.map((url, i) =>
      i === 0 ? { [rawFormat('public.file-url')]: url, [rawFormat('NSFilenamesPboardType')]: filenamesPlist(paths), 'text/plain': text } : { [rawFormat('public.file-url')]: url }
    )
  }
  return [{ 'text/uri-list': urls.join('\r\n'), [rawFormat('x-special/gnome-copied-files')]: `copy\n${urls.join('\n')}`, 'text/plain': text }]
}
