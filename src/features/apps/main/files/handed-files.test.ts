import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { NOT_OPENABLE } from '../../shared'
import { appFileUpload, decodeAppFile, OPENED_KEPT_MS, openAppFile, saveAppFile, saveAppFiles, type PageFilesHost } from './handed-files'

const b64 = (text: string) => Buffer.from(text).toString('base64')

let dir: string
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'renshi-app-files-'))
})
afterEach(() => rmSync(dir, { recursive: true, force: true }))

/** Dialogs answered as a test says; the files opened, kept. */
function host(answers: { save?: string | null; folder?: string | null } = {}) {
  const asked: string[] = []
  const opened: string[] = []
  const files: PageFilesHost = {
    askSavePath: async (name) => {
      asked.push(name)
      return answers.save ?? null
    },
    askFolder: async (count) => {
      asked.push(`folder for ${count}`)
      return answers.folder ?? null
    },
    openPath: async (path) => void opened.push(path)
  }
  return { files, asked, opened }
}

describe('decodeAppFile', () => {
  it('gives the safe name, a media type that reads as one, and the bytes', () => {
    expect(decodeAppFile({ name: '../Q3 plan.pdf', type: 'application/pdf', data: b64('%PDF-1.4') })).toEqual({
      name: '_Q3 plan.pdf',
      type: 'application/pdf',
      bytes: Buffer.from('%PDF-1.4')
    })
    expect(decodeAppFile({ name: 'a.txt', type: 'text/plain; charset=utf-8', data: '' })).toEqual({ name: 'a.txt', bytes: Buffer.alloc(0) })
  })

  it('refuses data that is not base64, and over 50 MB', () => {
    expect(() => decodeAppFile({ name: 'a.txt', data: 'not base64!' })).toThrow('not base64')
    expect(() => decodeAppFile({ name: 'a.bin', data: 'A'.repeat(Math.ceil((50 * 1024 * 1024 + 3) / 3) * 4) })).toThrow('over 50 MB')
    expect(() => decodeAppFile({ name: 'a.bin' } as never)).toThrow('needs a name and its data')
  })
})

describe('saveAppFile', () => {
  it("proposes the safe name in Renshi's Save dialog and writes the bytes where the user picked", async () => {
    const target = join(dir, 'picked.pdf')
    const { files, asked } = host({ save: target })
    expect(await saveAppFile({ name: '.hidden/../plan.pdf', data: b64('bytes') }, files)).toBe(true)
    expect(asked).toEqual(['hidden_.._plan.pdf'])
    expect(readFileSync(target, 'utf8')).toBe('bytes')
  })

  it('writes nothing when the user cancels', async () => {
    const { files } = host({ save: null })
    expect(await saveAppFile({ name: 'plan.pdf', data: b64('bytes') }, files)).toBe(false)
    expect(readdirSync(dir)).toEqual([])
  })
})

describe('saveAppFiles', () => {
  it('writes each file in the folder picked, numbering a name taken, never writing over one', async () => {
    writeFileSync(join(dir, 'report.pdf'), 'mine')
    const { files, asked } = host({ folder: dir })
    const saved = await saveAppFiles(
      [
        { name: 'report.pdf', data: b64('one') },
        { name: 'report.pdf', data: b64('two') },
        { name: '../../escape.txt', data: b64('three') }
      ],
      files
    )
    expect(saved).toBe(true)
    expect(asked).toEqual(['folder for 3'])
    expect(readFileSync(join(dir, 'report.pdf'), 'utf8')).toBe('mine')
    expect(readFileSync(join(dir, 'report 2.pdf'), 'utf8')).toBe('one')
    expect(readFileSync(join(dir, 'report 3.pdf'), 'utf8')).toBe('two')
    expect(readFileSync(join(dir, '_.._escape.txt'), 'utf8')).toBe('three')
  })

  it('never writes through a link in the folder', async () => {
    const outside = join(dir, 'outside.txt')
    const folder = join(dir, 'picked')
    mkdirSync(folder)
    symlinkSync(outside, join(folder, 'notes.txt'))
    const { files } = host({ folder })
    await saveAppFiles([{ name: 'notes.txt', data: b64('page') }], files)
    expect(existsSync(outside)).toBe(false)
    expect(readFileSync(join(folder, 'notes 2.txt'), 'utf8')).toBe('page')
  })

  it('asks nothing for files over the limits, and writes nothing when cancelled', async () => {
    const { files, asked } = host({ folder: null })
    await expect(saveAppFiles([], files)).rejects.toThrow('a file at least')
    expect(await saveAppFiles([{ name: 'a.txt', data: b64('a') }], files)).toBe(false)
    expect(asked).toEqual(['folder for 1'])
    expect(readdirSync(dir)).toEqual([])
  })
})

describe('openAppFile', () => {
  it("opens a document from a copy in the app's opened folder, each in a folder of its own", async () => {
    const opened = join(dir, 'opened')
    const { files, opened: paths } = host()
    await openAppFile({ name: 'Q3 plan.pdf', data: b64('%PDF') }, opened, files)
    await openAppFile({ name: 'Q3 plan.pdf', data: b64('%PDF') }, opened, files)
    expect(paths).toHaveLength(2)
    expect(paths[0]).not.toBe(paths[1])
    for (const path of paths) {
      expect(path.startsWith(opened)).toBe(true)
      expect(path.endsWith('Q3 plan.pdf')).toBe(true)
      expect(readFileSync(path, 'utf8')).toBe('%PDF')
    }
  })

  it('refuses a program, a script, an archive or an unknown kind with a sentence the page can show, writing nothing', async () => {
    const opened = join(dir, 'opened')
    const { files, opened: paths } = host()
    for (const name of ['setup.exe', 'run.sh', 'page.html', 'bundle.zip', 'notes', 'invoice\u202efdp.exe'])
      await expect(openAppFile({ name, data: b64('x') }, opened, files), name).rejects.toThrow(NOT_OPENABLE)
    expect(paths).toEqual([])
    expect(existsSync(opened)).toBe(false)
  })

  it('removes what was opened more than a day ago', async () => {
    const opened = join(dir, 'opened')
    const { files } = host()
    const then = Date.now() - OPENED_KEPT_MS - 1000
    await openAppFile({ name: 'old.png', data: b64('x') }, opened, files, then)
    expect(readdirSync(opened)).toHaveLength(1)
    await openAppFile({ name: 'new.png', data: b64('y') }, opened, files)
    const left = readdirSync(opened)
    expect(left).toHaveLength(1)
    expect(readdirSync(join(opened, left[0]))).toEqual(['new.png'])
  })

  it('refuses an opened folder that is a link', async () => {
    const elsewhere = join(dir, 'elsewhere')
    mkdirSync(elsewhere)
    symlinkSync(elsewhere, join(dir, 'opened'))
    const { files } = host()
    await expect(openAppFile({ name: 'a.pdf', data: b64('x') }, join(dir, 'opened'), files)).rejects.toThrow('not a folder')
    expect(readdirSync(elsewhere)).toEqual([])
  })
})

describe('appFileUpload', () => {
  it("makes an item's file the upload's bytes: its safe name and type, never a path", () => {
    const upload = appFileUpload({ name: '/Users/someone/.ssh/id_rsa', type: 'application/pdf', data: b64('%PDF') })
    expect(upload).toEqual({ name: '_Users_someone_.ssh_id_rsa', mimeType: 'application/pdf', data: new Uint8Array(Buffer.from('%PDF')) })
    expect(appFileUpload({ name: 'photo.png', data: b64('x') }).mimeType).toBe('')
    expect(() => appFileUpload({ name: 'a', data: '***' })).toThrow('not base64')
  })
})
