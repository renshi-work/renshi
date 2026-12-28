import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { projectFilesHandlers } from './handlers'
import { SessionProjectFiles } from './slice'

describe('creating, renaming and trashing files of a session\'s folder', () => {
  let root: string
  let cwd: string
  let files: SessionProjectFiles
  let edited: ReturnType<typeof vi.fn<() => void>>
  beforeEach(() => {
    edited = vi.fn<() => void>()
    root = mkdtempSync(join(tmpdir(), 'renshi-entries-'))
    cwd = join(root, 'shop')
    mkdirSync(join(cwd, 'src'), { recursive: true })
    writeFileSync(join(cwd, 'src', 'pay.ts'), 'export {}\n')
    writeFileSync(join(cwd, 'README.md'), '# Shop\n')
    files = new SessionProjectFiles({
      attachables: { list: () => [], add: () => {}, changed: () => {}, attachedTo: () => [], folder: () => root },
      sessionId: 's1',
      draft: () => false,
      cwd: () => cwd,
      appRepository: () => undefined,
      agentWorking: () => false,
      data: { fileComments: [] },
      events: { fileChanged: () => {}, commentsChanged: () => {} },
      unsavedDir: join(root, 'unsaved'),
      edited,
      save: () => {}
    })
  })
  afterEach(() => {
    files.dispose()
    rmSync(root, { recursive: true, force: true })
  })

  const refused = async (work: Promise<unknown>, message: string) => {
    await expect(work).rejects.toThrow(message)
  }

  it('creates an empty file, a folder, and the folders missing on the way', async () => {
    await files.create('notes.md', 'file')
    await files.create('drafts', 'folder')
    await files.create('base/styles/reset.css', 'file')
    await files.create('src/new', 'folder')
    expect(readFileSync(join(cwd, 'notes.md'), 'utf8')).toBe('')
    expect(readdirSync(join(cwd, 'drafts'))).toEqual([])
    expect(readFileSync(join(cwd, 'base', 'styles', 'reset.css'), 'utf8')).toBe('')
    expect(existsSync(join(cwd, 'src', 'new'))).toBe(true)
    expect(edited).toHaveBeenCalledTimes(4)
  })

  it('refuses to create over anything, through a file, outside, protected or with a bad name, changing nothing', async () => {
    await refused(files.create('README.md', 'file'), 'A file named README.md already exists.')
    await refused(files.create('src', 'folder'), 'A folder named src already exists.')
    await refused(files.create('README.md/x.md', 'file'), 'README.md is a file.')
    await refused(files.create('../x', 'file'), 'This name is not allowed on Windows.')
    await refused(files.create('', 'file'), 'That is the folder this session works in.')
    await refused(files.create('a//b', 'file'), 'Type a name.')
    await refused(files.create('.git/x', 'file'), 'This belongs to git or to Renshi.')
    await refused(files.create('.renshi', 'folder'), 'This belongs to git or to Renshi.')
    await refused(files.create('a:b', 'file'), 'This name is not allowed on Windows.')
    await refused(files.create('new/aux', 'file'), 'This name is not allowed on Windows.')
    expect(existsSync(join(cwd, 'new'))).toBe(false)
    expect(readFileSync(join(cwd, 'README.md'), 'utf8')).toBe('# Shop\n')
    expect(edited).not.toHaveBeenCalled()
  })

  it('refuses everything once the session is closed or its folder gone', async () => {
    rmSync(cwd, { recursive: true })
    await refused(files.create('x.md', 'file'), 'The folder this session works in is no longer there.')
    await refused(files.rename('README.md', 'x.md'), 'The folder this session works in is no longer there.')
    expect(existsSync(cwd)).toBe(false)
    files.dispose()
    await refused(files.create('x.md', 'file'), 'This session is closed.')
    await refused(files.trash('README.md', async () => {}), 'This session is closed.')
    expect(edited).not.toHaveBeenCalled()
  })

  it('renames a file and a folder in their folder, and a change of case alone', async () => {
    await files.rename('src/pay.ts', 'src/payment.ts')
    expect(readdirSync(join(cwd, 'src'))).toEqual(['payment.ts'])
    await files.rename('src', 'lib')
    expect(readFileSync(join(cwd, 'lib', 'payment.ts'), 'utf8')).toBe('export {}\n')
    writeFileSync(join(cwd, 'Read.md'), 'r')
    await files.rename('Read.md', 'READ.md')
    expect(readdirSync(cwd).sort()).toEqual(['READ.md', 'README.md', 'lib'])
    expect(edited).toHaveBeenCalledTimes(3)
  })

  it('refuses a move, a taken name, a missing source, a protected target and the folder itself', async () => {
    await refused(files.rename('src/pay.ts', 'pay.ts'), 'Moving files is not supported.')
    await refused(files.rename('src', 'README.md'), 'A file named README.md already exists.')
    await refused(files.rename('gone.md', 'here.md'), 'gone.md is no longer there.')
    await refused(files.rename('src', '.git'), 'This belongs to git or to Renshi.')
    await refused(files.rename('src', 'a/b'), 'Moving files is not supported.')
    await refused(files.rename('', 'x'), 'That is the folder this session works in.')
    await refused(files.rename('README.md', 'README.md'), 'Type a name.')
    await refused(files.rename('README.md', 'con.md'), 'This name is not allowed on Windows.')
    expect(readdirSync(cwd).sort()).toEqual(['README.md', 'src'])
    expect(edited).not.toHaveBeenCalled()
  })

  it('moves a file or folder to the trash through the dep, never deleting it itself', async () => {
    const trashItem = vi.fn(async () => {})
    await files.trash('src', trashItem)
    expect(trashItem).toHaveBeenCalledWith(join(cwd, 'src'))
    expect(edited).toHaveBeenCalledOnce()
    // The dep did nothing: everything is still there.
    expect(existsSync(join(cwd, 'src', 'pay.ts'))).toBe(true)
    await refused(files.trash('gone.md', trashItem), 'gone.md is no longer there.')
    await refused(files.trash('.git', trashItem), 'This belongs to git or to Renshi.')
    await refused(files.trash('', trashItem), 'That is the folder this session works in.')
    await refused(files.trash('../shop', trashItem), 'This name is not allowed on Windows.')
    await refused(files.trash('README.md', async () => Promise.reject(new Error('Trashing on system internal mounts is not supported'))), 'Trashing on system internal mounts is not supported')
    expect(existsSync(join(cwd, 'README.md'))).toBe(true)
    expect(trashItem).toHaveBeenCalledOnce()
    expect(edited).toHaveBeenCalledOnce()
  })

  it('tells telemetry what was created, renamed or trashed, and whether it was a folder', async () => {
    const track = vi.fn()
    const trash = vi.fn(async () => {})
    const handlers = projectFilesHandlers({
      files: () => files,
      chatFiles: () => files,
      openPath: async () => '',
      showInFolder: () => {},
      trash,
      writeClipboardFiles: async () => {},
      fileManager: 'Finder',
      webGet: async () => null,
      captureTarget: () => 'on_screen',
      track
    })
    await handlers.create('s1', 'drafts', 'folder')
    await handlers.create('s1', 'a.md', 'file')
    await handlers.rename('s1', 'src', 'lib')
    await handlers.trash('s1', 'a.md')
    await expect(handlers.rename('s1', 'gone', 'x')).rejects.toThrow('gone is no longer there.')
    expect(track.mock.calls).toEqual([
      ['project_file_created', { folder: true }],
      ['project_file_created', { folder: false }],
      ['project_file_renamed', { folder: true }],
      ['project_file_trashed', { folder: false }]
    ])
    expect(trash).toHaveBeenCalledWith(join(cwd, 'a.md'))
  })
})
