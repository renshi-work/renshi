import { describe, expect, it } from 'vitest'
import { clipboardFileFormats, filenamesPlist, rawFormat } from './clipboard-formats'

describe('copied files on the clipboard', () => {
  const paths = ['/home/me/My notes.txt', '/home/me/#1 é.svg']

  it('gives Linux one entry: the URI list in CRLF, GNOME\'s list and the paths as text, URLs encoded', () => {
    expect(clipboardFileFormats(paths, 'linux')).toEqual([
      {
        'text/uri-list': 'file:///home/me/My%20notes.txt\r\nfile:///home/me/%231%20%C3%A9.svg',
        [rawFormat('x-special/gnome-copied-files')]: 'copy\nfile:///home/me/My%20notes.txt\nfile:///home/me/%231%20%C3%A9.svg',
        'text/plain': '/home/me/My notes.txt\n/home/me/#1 é.svg'
      }
    ])
  })

  it('gives macOS one entry per file, the first with the file names list and the text', () => {
    const entries = clipboardFileFormats(paths, 'mac')
    expect(entries).toHaveLength(2)
    expect(entries[0][rawFormat('public.file-url')]).toBe('file:///home/me/My%20notes.txt')
    expect(entries[0]['text/plain']).toBe('/home/me/My notes.txt\n/home/me/#1 é.svg')
    expect(entries[0][rawFormat('NSFilenamesPboardType')]).toContain('<string>/home/me/My notes.txt</string>')
    expect(entries[1]).toEqual({ [rawFormat('public.file-url')]: 'file:///home/me/%231%20%C3%A9.svg' })
  })

  it('escapes the property list', () => {
    expect(filenamesPlist(['/a & b/<c>.txt'])).toContain('<string>/a &amp; b/&lt;c&gt;.txt</string>')
    expect(filenamesPlist(['/a'])).toMatch(/^<\?xml[\s\S]*<array>\n\t<string>\/a<\/string>\n<\/array>\n<\/plist>\n$/)
  })
})
