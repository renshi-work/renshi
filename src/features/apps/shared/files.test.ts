import { describe, expect, it } from 'vitest'
import { appFileType, numberedName, openableAppFile, safeAppFileName } from './files'

describe('safeAppFileName', () => {
  it('keeps a plain name as it is', () => {
    expect(safeAppFileName('Q3 plan.pdf')).toBe('Q3 plan.pdf')
    expect(safeAppFileName('岸壁の予約.docx')).toBe('岸壁の予約.docx')
  })

  it('leaves no folder in it: separators become plain characters, so ".." leads nowhere', () => {
    expect(safeAppFileName('../../.ssh/authorized_keys')).toBe('_.._.ssh_authorized_keys')
    expect(safeAppFileName('..\\..\\Windows\\win.ini')).toBe('_.._Windows_win.ini')
    expect(safeAppFileName('/etc/passwd')).toBe('_etc_passwd')
    expect(safeAppFileName('C:report.pdf')).toBe('C_report.pdf')
    expect(safeAppFileName('..')).toBe('file')
    expect(safeAppFileName('.')).toBe('file')
  })

  it('makes no hidden file, and nothing Windows refuses', () => {
    expect(safeAppFileName('.bashrc')).toBe('bashrc')
    expect(safeAppFileName('  ...profile')).toBe('profile')
    expect(safeAppFileName('report.pdf. . ')).toBe('report.pdf')
    expect(safeAppFileName('CON')).toBe('_CON')
    expect(safeAppFileName('nul.txt')).toBe('_nul.txt')
    expect(safeAppFileName('a<b>c|d?e*f"g.txt')).toBe('a_b_c_d_e_f_g.txt')
  })

  it('drops control characters and the marks that turn text around', () => {
    // "invoice\u202efdp.exe" shows as "invoiceexe.pdf": the mark goes, the real extension shows.
    expect(safeAppFileName('invoice\u202efdp.exe')).toBe('invoicefdp.exe')
    expect(safeAppFileName('a\u0000b\nc\u200bd.txt')).toBe('abcd.txt')
  })

  it('cuts a long name to 240 UTF-8 bytes, its extension kept', () => {
    const cut = safeAppFileName(`${'a'.repeat(400)}.pdf`)
    expect(cut.endsWith('.pdf')).toBe(true)
    expect(new TextEncoder().encode(cut).length).toBeLessThanOrEqual(240)
    const wide = safeAppFileName(`${'岸'.repeat(200)}.xlsx`)
    expect(wide.endsWith('.xlsx')).toBe(true)
    expect(new TextEncoder().encode(wide).length).toBeLessThanOrEqual(240)
    // Never half a character.
    expect(wide.includes('\ufffd')).toBe(false)
  })

  it('names a file with nothing left "file"', () => {
    expect(safeAppFileName('')).toBe('file')
    expect(safeAppFileName('\u202e\u0000')).toBe('file')
  })
})

describe('numberedName', () => {
  it('numbers before the extension', () => {
    expect(numberedName('report.pdf', 2)).toBe('report 2.pdf')
    expect(numberedName('archive.tar.gz', 3)).toBe('archive.tar 3.gz')
    expect(numberedName('README', 2)).toBe('README 2')
  })
})

describe('openableAppFile', () => {
  it('opens documents and pictures', () => {
    for (const name of ['a.pdf', 'b.PNG', 'c.jpeg', 'd.docx', 'e.xlsx', 'f.csv', 'g.txt', 'h.pptx']) expect(openableAppFile(name), name).toBe(true)
  })

  it('never a program, a script, an archive or an unknown kind', () => {
    for (const name of ['a.exe', 'b.app', 'c.sh', 'd.command', 'e.js', 'f.html', 'g.svg', 'h.zip', 'i.dmg', 'j.pkg', 'k.bat', 'l.lnk', 'm', 'n.pdf.exe', 'o.url'])
      expect(openableAppFile(name), name).toBe(false)
  })

  it('judges the name it would be written under: no mark hides the real extension', () => {
    expect(openableAppFile('invoice\u202efdp.exe')).toBe(false)
    expect(openableAppFile('report.pdf. ')).toBe(true)
  })
})

describe('appFileType', () => {
  it('takes a media type as people write them, nothing else', () => {
    expect(appFileType('application/pdf')).toBe('application/pdf')
    expect(appFileType(' Image/PNG ')).toBe('image/png')
    expect(appFileType('application/vnd.openxmlformats-officedocument.wordprocessingml.document')).toBe('application/vnd.openxmlformats-officedocument.wordprocessingml.document')
    expect(appFileType('text/html; charset=utf-8')).toBeUndefined()
    expect(appFileType('../x')).toBeUndefined()
    expect(appFileType(undefined)).toBeUndefined()
  })
})
