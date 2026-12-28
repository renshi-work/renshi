import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ChatId } from '../../../shared/core/ids'
import { FILES_FOLDER, LEGACY_FILES_FOLDER } from '../../../shared/core/legacy-names'
import type { FileRef } from '../shared'
import { projectFilesHandlers } from './handlers'
import { SessionProjectFiles } from './slice'

const chat = 'c1' as ChatId
const other = 'c2' as ChatId

describe('a session\'s project files', () => {
  let root: string
  let cwd: string
  let refs: FileRef[]
  let drafts: Record<string, string[]>
  let changed: ReturnType<typeof vi.fn<() => void>>
  let files: SessionProjectFiles
  let edited: ReturnType<typeof vi.fn<() => void>>
  let draft: boolean
  beforeEach(() => {
    edited = vi.fn<() => void>()
    draft = false
    root = mkdtempSync(join(tmpdir(), 'renshi-file-refs-'))
    cwd = join(root, 'shop')
    mkdirSync(join(cwd, 'src'), { recursive: true })
    writeFileSync(join(cwd, 'src', 'pay.ts'), 'export {}\n')
    writeFileSync(join(cwd, '.gitignore'), 'dist\n')
    refs = []
    drafts = { [chat]: [], [other]: [] }
    changed = vi.fn<() => void>()
    files = new SessionProjectFiles({
      attachables: {
        list: () => refs,
        add: (ref, chatId) => {
          refs.push(ref)
          if (chatId) drafts[chatId].push(ref.id)
        },
        changed,
        attachedTo: (chatId) => drafts[chatId].flatMap((id) => refs.filter((r) => r.id === id)),
        folder: (_kind, id) => {
          const dir = join(cwd, '.renshi', 'file-refs', id)
          mkdirSync(dir, { recursive: true })
          return dir
        }
      },
      sessionId: 's1',
      cwd: () => cwd,
      appRepository: () => undefined,
      agentWorking: () => false,
      data: { fileComments: [] },
      events: { fileChanged: () => {}, commentsChanged: () => {} },
      unsavedDir: join(root, 'unsaved'),
      draft: () => draft,
      edited,
      save: () => {}
    })
  })
  afterEach(() => {
    files.dispose()
    rmSync(root, { recursive: true, force: true })
  })

  it('attaches a file as a reference (its path, ref.json beside it), once per chat\'s next message', () => {
    const path = join(cwd, 'src', 'pay.ts')
    const id = files.attach(chat, path)
    expect(refs).toEqual([expect.objectContaining({ kind: 'file-ref', id, path, file: 'src/pay.ts', type: 'file', size: 10, capturedIn: chat })])
    expect(JSON.parse(readFileSync(join(refs[0].dir, 'ref.json'), 'utf8'))).toMatchObject({ path, file: 'src/pay.ts' })
    expect(changed).toHaveBeenCalledOnce()
    expect(files.attach(chat, path)).toBe(id)
    // Another chat's message gets its own.
    expect(files.attach(other, path)).not.toBe(id)
    expect(files.attach(chat, join(cwd, 'src'))).not.toBe(id)
    expect(refs.at(-1)).toMatchObject({ file: 'src', type: 'dir', size: 0 })
  })

  it('refuses a path outside the project or one that is gone', () => {
    expect(() => files.attach(chat, join(root, 'elsewhere.txt'))).toThrow('That file is not in the project.')
    expect(() => files.attach(chat, join(cwd, 'src', 'gone.ts'))).toThrow('That file is not in the project.')
    expect(refs).toEqual([])
  })

  it('lists a folder level (folders first) and reads a file, never outside the session\'s folder', async () => {
    mkdirSync(join(cwd, 'dist'))
    const top = await files.list('')
    expect(top.map((e) => [e.name, e.dir])).toEqual([
      ['dist', true],
      ['src', true],
      ['.gitignore', false]
    ])
    expect(await files.list('src')).toEqual([{ name: 'pay.ts', path: 'src/pay.ts', dir: false }])
    expect(await files.read('src/pay.ts')).toEqual({ kind: 'text', text: 'export {}\n', size: 10 })
    await expect(files.read('../elsewhere.txt')).rejects.toThrow('outside the session folder')
    expect(() => files.path('../..')).toThrow('outside the session folder')
  })

  it('keeps copies of unsaved edits outside the project, until they are saved or dropped, and the session with them', async () => {
    expect(files.blocksBlank()).toBe(false)
    const base = { text: 'export {}\n', version: 'v1' }
    files.keepUnsaved('src/pay.ts', { text: 'one', base })
    files.keepUnsaved('src/pay.ts', { text: 'two', base })
    files.keepUnsaved('gone.ts', { text: 'x', base })
    expect(files.blocksBlank()).toBe(true)
    expect(files.unsaved.list()).toContainEqual({ path: 'src/pay.ts', text: 'two', base })
    if (process.platform !== 'win32') for (const name of readdirSync(join(root, 'unsaved'))) expect(statSync(join(root, 'unsaved', name)).mode & 0o777).toBe(0o600)
    writeFileSync(join(root, 'unsaved', 'broken.json'), '{"path":')
    expect(files.unsaved.list()).toHaveLength(2)
    files.keepUnsaved('src/pay.ts', null)
    files.keepUnsaved('gone.ts', null)
    expect(files.unsaved.list()).toEqual([])
    files.dispose()
    files.keepUnsaved('src/pay.ts', { text: 'late', base })
    expect(files.unsaved.list()).toEqual([])
  })

  it('says the user edited the folder at a save, not at a refused one, and never makes a folder that is gone', async () => {
    const read = await files.readText('src/pay.ts')
    if (read.kind !== 'text') throw new Error(read.kind)
    expect((await files.write('src/pay.ts', 'x', 'other')).ok).toBe(false)
    expect(edited).not.toHaveBeenCalled()
    expect((await files.write('src/pay.ts', 'x\n', read.version)).ok).toBe(true)
    expect(edited).toHaveBeenCalledTimes(1)
    rmSync(cwd, { recursive: true })
    await expect(files.write('src/pay.ts', 'y\n', null)).rejects.toThrow('no longer there')
    expect(existsSync(cwd)).toBe(false)
  })

  it('writes nothing before the first message, then like any session', async () => {
    draft = true
    const read = await files.readText('src/pay.ts')
    if (read.kind !== 'text') throw new Error(read.kind)
    const refused = 'Files are read-only until the first message.'
    await expect(files.write('src/pay.ts', 'x\n', read.version)).rejects.toThrow(refused)
    await expect(files.create('new.ts', 'file')).rejects.toThrow(refused)
    await expect(files.rename('src/pay.ts', 'src/paid.ts')).rejects.toThrow(refused)
    await expect(files.trash('src/pay.ts', async () => {})).rejects.toThrow(refused)
    await expect(files.addMedia('README.md', { data: Buffer.from('x') }, async () => null)).rejects.toThrow(refused)
    files.keepUnsaved('src/pay.ts', { text: 'x', base: { text: read.text, version: read.version } })
    expect(files.unsaved.list()).toEqual([])
    expect(readdirSync(cwd).sort()).toEqual(['.gitignore', 'src'])
    expect(readFileSync(join(cwd, 'src', 'pay.ts'), 'utf8')).toBe('export {}\n')
    expect(edited).not.toHaveBeenCalled()
    // Sent: the same files are written.
    draft = false
    expect((await files.write('src/pay.ts', 'x\n', read.version)).ok).toBe(true)
    await files.create('new.ts', 'file')
    expect(readdirSync(cwd).sort()).toEqual(['.gitignore', 'new.ts', 'src'])
  })

  it.skipIf(process.platform === 'win32')('says where a file really is when a link leads out of the folder', async () => {
    writeFileSync(join(root, 'shared.yaml'), 'a: 1\n')
    symlinkSync(join(root, 'shared.yaml'), join(cwd, 'config.yaml'))
    symlinkSync(join(cwd, 'src'), join(cwd, 'inside'))
    expect(await files.readText('config.yaml')).toMatchObject({ kind: 'text', linkedTo: join(realpathSync(root), 'shared.yaml') })
    expect(await files.readText('inside/pay.ts')).not.toHaveProperty('linkedTo')
    expect(await files.readText('src/pay.ts')).not.toHaveProperty('linkedTo')
  })

  it('hides Renshi\'s files folder, under both its names, at the top only; .context stays', async () => {
    for (const dir of [FILES_FOLDER, LEGACY_FILES_FOLDER, '.context', join('src', FILES_FOLDER)]) mkdirSync(join(cwd, dir), { recursive: true })
    expect((await files.list('')).map((e) => e.name)).toEqual(['.context', 'src', '.gitignore'])
    expect((await files.list('src')).map((e) => e.name)).toEqual([FILES_FOLDER, 'pay.ts'])
  })

  describe('media added to a document', () => {
    const PNG = (rest = '') => Buffer.from(`\x89PNG\r\n\x1a\n${rest}`, 'latin1')
    const web = vi.fn(async () => new Response(PNG('web')))
    beforeEach(() => writeFileSync(join(cwd, 'README.md'), '# Shop\n'))

    it('is copied into media/ beside it and makes the session one where something happened; what is there already does not', async () => {
      const handlers = projectFilesHandlers({ files: () => files, chatFiles: () => files, openPath: async () => '', showInFolder: () => {}, trash: async () => {}, writeClipboardFiles: async () => {}, fileManager: 'Finder', webGet: web, captureTarget: () => 'on_screen', track: () => {} })
      writeFileSync(join(cwd, 'src', 'logo.png'), PNG('logo'))
      expect(await handlers.addMedia('s1', 'README.md', { path: join(cwd, 'src', 'logo.png') })).toEqual({ src: 'src/logo.png' })
      expect(edited).not.toHaveBeenCalled()
      expect(await handlers.addMedia('s1', 'README.md', { url: 'https://example.com/web.png' })).toEqual({ src: 'media/web.png' })
      expect(readFileSync(join(cwd, 'media', 'web.png'))).toEqual(PNG('web'))
      expect(files.servedFile('media/web.png')).toBe(join(realpathSync.native(cwd), 'media', 'web.png'))
      expect(edited).toHaveBeenCalledTimes(1)
      await handlers.addMedia('s1', 'README.md', { name: 'web.png', data: PNG('web') })
      expect(edited).toHaveBeenCalledTimes(1)
    })

    it('never goes out of the folder, nor into what git or Renshi keeps', async () => {
      await expect(files.addMedia('../README.md', { data: PNG() }, web)).rejects.toThrow('outside the session folder')
      for (const dir of ['.git', join('src', FILES_FOLDER)]) {
        mkdirSync(join(cwd, dir), { recursive: true })
        await expect(files.addMedia(`${dir}/notes.md`, { data: PNG() }, web), dir).rejects.toThrow('belongs to git or to Renshi')
        expect(readdirSync(join(cwd, dir))).toEqual([])
        // Shown from there, it would not load: the document gets a copy.
        writeFileSync(join(cwd, dir, 'shot.png'), PNG('shot'))
        expect((await files.addMedia('README.md', { path: join(cwd, dir, 'shot.png') }, web)).src).toBe('media/shot.png')
        rmSync(join(cwd, dir), { recursive: true })
      }
      if (process.platform === 'win32') return
      mkdirSync(join(cwd, '.git', 'hooks'), { recursive: true })
      rmSync(join(cwd, 'media'), { recursive: true })
      symlinkSync(join(cwd, '.git', 'hooks'), join(cwd, 'media'))
      await expect(files.addMedia('README.md', { data: PNG() }, web)).rejects.toThrow('belongs to git or to Renshi')
      expect(readdirSync(join(cwd, '.git', 'hooks'))).toEqual([])
    })

    it('is refused once the folder is gone or the session is closed, also during a download', async () => {
      const closing = files.addMedia('README.md', { url: 'https://example.com/a.png' }, async () => {
        files.dispose()
        return new Response(PNG())
      })
      await expect(closing).rejects.toThrow('This session is closed.')
      expect(readdirSync(cwd).sort()).toEqual(['.gitignore', 'README.md', 'src'])
    })

    it('never makes a removed folder again', async () => {
      rmSync(cwd, { recursive: true })
      await expect(files.addMedia('README.md', { data: PNG() }, web)).rejects.toThrow('no longer there')
      expect(existsSync(cwd)).toBe(false)
    })
  })

  it('reads, saves and watches through the handlers; a save after the session is gone writes nothing', async () => {
    const handlers = projectFilesHandlers({ files: () => files, chatFiles: () => files, openPath: async () => '', showInFolder: () => {}, trash: async () => {}, writeClipboardFiles: async () => {}, fileManager: 'Finder', webGet: async () => null, captureTarget: () => 'on_screen', track: () => {} })
    const read = await handlers.readText('s1', 'src/pay.ts')
    if (read.kind !== 'text') throw new Error(read.kind)
    await handlers.watch('s1', [{ path: 'src/pay.ts', version: read.version }])
    expect(await handlers.write('s1', 'src/pay.ts', 'export const a = 1\n', read.version)).toMatchObject({ ok: true })
    expect(readFileSync(join(cwd, 'src', 'pay.ts'), 'utf8')).toBe('export const a = 1\n')
    await expect(files.watch([{ path: '../elsewhere.txt' }])).rejects.toThrow('outside the session folder')
    rmSync(join(cwd, 'src'), { recursive: true })
    files.dispose()
    await expect(files.write('src/pay.ts', 'x', null)).rejects.toThrow('This session is closed.')
    expect(existsSync(join(cwd, 'src'))).toBe(false)
  })

  it('answers the contract through the chat\'s or the session\'s files, and opens a file with the default app', async () => {
    const openPath = vi.fn(async (path: string) => (path.endsWith('gone.csv') ? 'No application knows how to open it.' : ''))
    const showInFolder = vi.fn<(path: string) => void>()
    const handlers = projectFilesHandlers({ files: () => files, chatFiles: () => files, openPath, showInFolder, trash: async () => {}, writeClipboardFiles: async () => {}, fileManager: 'Finder', webGet: async () => null, captureTarget: () => 'on_screen', track: () => {} })
    expect(await handlers.search(chat, 'pay')).toEqual([{ path: join(cwd, 'src', 'pay.ts'), file: 'src/pay.ts', type: 'file' }])
    const id = await handlers.attach(chat, join(cwd, 'src', 'pay.ts'))
    expect(drafts[chat]).toEqual([id])
    const cwdReal = realpathSync.native(cwd)
    writeFileSync(join(cwd, 'src', 'prices.csv'), 'a')
    await handlers.open('s1', 'src/prices.csv')
    await handlers.open('s1', 'src')
    expect(openPath.mock.calls).toEqual([[join(cwdReal, 'src', 'prices.csv')], [join(cwdReal, 'src')]])
    await expect(handlers.open('s1', 'gone.csv')).rejects.toThrow('No application knows how to open it.')
    await handlers.reveal('s1', 'src')
    expect(showInFolder).toHaveBeenCalledWith(join(cwd, 'src'))
    await expect(handlers.reveal('s1', '../..')).rejects.toThrow('outside the session folder')
    expect(await handlers.find('s1', 'pay')).toEqual({ files: ['src/pay.ts'], more: false })
  })

  it('pastes into the folder and marks the session, and refuses once the folder is gone', async () => {
    const outside = join(root, 'notes.txt')
    writeFileSync(outside, 'n')
    const track = vi.fn()
    const handlers = projectFilesHandlers({ files: () => files, chatFiles: () => files, openPath: async () => '', showInFolder: () => {}, trash: async () => {}, writeClipboardFiles: async () => {}, fileManager: 'Finder', webGet: async () => null, captureTarget: () => 'on_screen', track })
    expect(await handlers.paste('s1', '', [outside, join(cwd, 'src')])).toEqual(['notes.txt', 'src copy'])
    expect(readFileSync(join(cwd, 'src copy', 'pay.ts'), 'utf8')).toBe('export {}\n')
    expect(edited).toHaveBeenCalledOnce()
    expect(track).toHaveBeenCalledWith('project_files_pasted', { count: 2, folders: true })
    rmSync(cwd, { recursive: true })
    await expect(files.paste('', [outside])).rejects.toThrow('The folder this session works in is no longer there.')
    expect(existsSync(cwd)).toBe(false)
    expect(edited).toHaveBeenCalledOnce()
  })

  it.skipIf(process.platform === 'win32' || process.getuid?.() === 0)('marks the session and tells telemetry when a paste fails after copying some', async () => {
    const first = join(root, 'first.txt')
    const locked = join(root, 'locked')
    writeFileSync(first, 'f')
    mkdirSync(locked)
    writeFileSync(join(locked, 'secret.txt'), 's', { mode: 0o000 })
    const track = vi.fn()
    const handlers = projectFilesHandlers({ files: () => files, chatFiles: () => files, openPath: async () => '', showInFolder: () => {}, trash: async () => {}, writeClipboardFiles: async () => {}, fileManager: 'Finder', webGet: async () => null, captureTarget: () => 'on_screen', track })
    await expect(handlers.paste('s1', '', [first, locked])).rejects.toThrow('Could not paste locked:')
    expect(existsSync(join(cwd, 'first.txt'))).toBe(true)
    expect(existsSync(join(cwd, 'locked'))).toBe(false)
    expect(edited).toHaveBeenCalledOnce()
    expect(track).toHaveBeenCalledWith('project_files_pasted', { count: 1, folders: false })
  })

  it('copies files of the folder to the clipboard by their absolute paths, never one leaving it or gone', async () => {
    const writeClipboardFiles = vi.fn(async () => {})
    const track = vi.fn()
    const handlers = projectFilesHandlers({ files: () => files, chatFiles: () => files, openPath: async () => '', showInFolder: () => {}, trash: async () => {}, writeClipboardFiles, fileManager: 'Finder', webGet: async () => null, captureTarget: () => 'on_screen', track })
    await handlers.copy('s1', ['src', 'src/pay.ts'])
    expect(writeClipboardFiles).toHaveBeenCalledWith([join(cwd, 'src'), join(cwd, 'src', 'pay.ts')])
    expect(track).toHaveBeenCalledWith('project_files_copied', { folder: true })
    await expect(handlers.copy('s1', ['../..'])).rejects.toThrow('outside the session folder')
    await expect(handlers.copy('s1', ['gone.md'])).rejects.toThrow('gone.md is no longer there.')
    expect(writeClipboardFiles).toHaveBeenCalledOnce()
  })

  it('never opens a program with the default app, under its own name or a document’s', async () => {
    const openPath = vi.fn(async () => '')
    const handlers = projectFilesHandlers({ files: () => files, chatFiles: () => files, openPath, showInFolder: () => {}, trash: async () => {}, writeClipboardFiles: async () => {}, fileManager: 'Finder', webGet: async () => null, captureTarget: () => 'on_screen', track: () => {} })
    writeFileSync(join(cwd, 'run.command'), '#!/bin/sh\n')
    mkdirSync(join(cwd, 'Tool.app'))
    const asked = ['run.command', 'src/pay.ts', 'Tool.app']
    if (process.platform !== 'win32') {
      symlinkSync(join(cwd, 'run.command'), join(cwd, 'notes.txt'))
      asked.push('notes.txt')
    }
    for (const path of asked) await expect(handlers.open('s1', path), path).rejects.toThrow('Show it in Finder instead.')
    expect(openPath).not.toHaveBeenCalled()
  })
})
