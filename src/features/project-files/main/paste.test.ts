import { existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, readlinkSync, rmSync, statSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { copyName, freeName, PasteError, pasteEntries } from './paste'

describe('pasting files and folders into a session\'s folder', () => {
  let root: string
  let cwd: string
  let outside: string
  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'renshi-paste-'))
    cwd = join(root, 'shop')
    outside = join(root, 'desktop')
    mkdirSync(join(cwd, 'src'), { recursive: true })
    mkdirSync(join(cwd, '.git'))
    writeFileSync(join(cwd, 'README.md'), '# Shop\n')
    mkdirSync(join(outside, 'assets', 'icons'), { recursive: true })
    writeFileSync(join(outside, 'notes.txt'), 'notes\n')
    writeFileSync(join(outside, 'assets', 'logo.svg'), '<svg/>')
    writeFileSync(join(outside, 'assets', 'icons', 'a.svg'), '<svg/>')
  })
  afterEach(() => rmSync(root, { recursive: true, force: true }))

  const refused = (work: Promise<unknown>, message: string) => expect(work).rejects.toThrow(message)

  it('copies a file and a folder, keeping the sources and their times', async () => {
    utimesSync(join(outside, 'notes.txt'), new Date('2020-01-01'), new Date('2020-01-01'))
    expect(await pasteEntries(cwd, '', [join(outside, 'notes.txt'), join(outside, 'assets')])).toEqual(['notes.txt', 'assets'])
    expect(readFileSync(join(cwd, 'notes.txt'), 'utf8')).toBe('notes\n')
    expect(readFileSync(join(cwd, 'assets', 'icons', 'a.svg'), 'utf8')).toBe('<svg/>')
    expect(statSync(join(cwd, 'notes.txt')).mtime.getFullYear()).toBe(2020)
    expect(existsSync(join(outside, 'notes.txt'))).toBe(true)
    expect(await pasteEntries(cwd, 'src', [join(outside, 'notes.txt')])).toEqual(['src/notes.txt'])
  })

  it('names a clash Finder\'s way: "copy", "copy 2", before the last extension, a dotfile and a folder whole', async () => {
    writeFileSync(join(outside, '.env'), 'A=1\n')
    writeFileSync(join(outside, 'a.tar.gz'), 'x')
    const sources = [join(outside, 'notes.txt'), join(outside, 'assets'), join(outside, '.env'), join(outside, 'a.tar.gz')]
    await pasteEntries(cwd, '', sources)
    expect(await pasteEntries(cwd, '', sources)).toEqual(['notes copy.txt', 'assets copy', '.env copy', 'a.tar copy.gz'])
    expect(await pasteEntries(cwd, '', sources)).toEqual(['notes copy 2.txt', 'assets copy 2', '.env copy 2', 'a.tar copy 2.gz'])
    expect(readFileSync(join(cwd, 'assets copy 2', 'logo.svg'), 'utf8')).toBe('<svg/>')
    // A file pasted beside itself.
    expect(await pasteEntries(cwd, '', [join(cwd, 'README.md')])).toEqual(['README copy.md'])
    expect(await pasteEntries(cwd, '', [join(cwd, 'README copy.md')])).toEqual(['README copy 2.md'])
  })

  it('finds the next free name', async () => {
    expect(copyName('report.pdf', false, 1)).toBe('report copy.pdf')
    expect(copyName('report copy 3.pdf', false, 2)).toBe('report copy 2.pdf')
    expect(copyName('v1.2', true, 1)).toBe('v1.2 copy')
    expect(await freeName(cwd, 'README.md', false)).toEqual({ name: 'README copy.md', n: 1 })
    expect(await freeName(cwd, 'new.md', false)).toEqual({ name: 'new.md', n: 0 })
  })

  it('refuses a folder pasted inside itself or under itself', async () => {
    await refused(pasteEntries(cwd, 'src', [join(cwd, 'src')]), 'A folder cannot be pasted inside itself.')
    mkdirSync(join(cwd, 'src', 'deep'))
    await refused(pasteEntries(cwd, 'src/deep', [join(cwd, 'src')]), 'A folder cannot be pasted inside itself.')
    // Beside itself is a copy.
    expect(await pasteEntries(cwd, '', [join(cwd, 'src')])).toEqual(['src copy'])
  })

  it('refuses a destination outside, protected, missing or a file, and copies nothing', async () => {
    const notes = [join(outside, 'notes.txt')]
    await refused(pasteEntries(cwd, '../desktop', notes), 'outside the session folder')
    await refused(pasteEntries(cwd, '.git', notes), 'This belongs to git or to Renshi.')
    await refused(pasteEntries(cwd, '.renshi', notes), 'is no longer there.')
    await refused(pasteEntries(cwd, 'README.md', notes), 'README.md is a file.')
    if (process.platform !== 'win32') {
      symlinkSync(join(cwd, '.git'), join(cwd, 'hooks'))
      await refused(pasteEntries(cwd, 'hooks', notes), 'This belongs to git or to Renshi.')
    }
    expect(readdirSync(join(cwd, '.git'))).toEqual([])
  })

  it('refuses a name the tab would not show, a source gone or not absolute, before copying anything', async () => {
    mkdirSync(join(outside, 'repo', '.git'), { recursive: true })
    await refused(pasteEntries(cwd, '', [join(outside, 'notes.txt'), join(outside, 'repo', '.git')]), 'This name would hide it from the list.')
    await refused(pasteEntries(cwd, '', [join(outside, 'notes.txt'), join(outside, 'gone.txt')]), 'gone.txt is no longer there.')
    await refused(pasteEntries(cwd, '', ['notes.txt']), 'notes.txt is no longer there.')
    expect(existsSync(join(cwd, 'notes.txt'))).toBe(false)
  })

  it.skipIf(process.platform === 'win32')('keeps links as links, never following them', async () => {
    symlinkSync('logo.svg', join(outside, 'assets', 'link.svg'))
    symlinkSync(join(outside, 'notes.txt'), join(outside, 'notes-link'))
    await pasteEntries(cwd, '', [join(outside, 'assets'), join(outside, 'notes-link')])
    expect(lstatSync(join(cwd, 'assets', 'link.svg')).isSymbolicLink()).toBe(true)
    expect(readlinkSync(join(cwd, 'assets', 'link.svg'))).toBe('logo.svg')
    expect(lstatSync(join(cwd, 'notes-link')).isSymbolicLink()).toBe(true)
  })

  it('leaves git\'s and Renshi\'s folders out of a pasted folder at any depth, and out of its count', async () => {
    const repo = join(outside, 'repo')
    for (const dir of ['.git/objects', 'src/.git', 'src/.renshi', '.context', 'src/.DS_Store']) mkdirSync(join(repo, dir), { recursive: true })
    writeFileSync(join(repo, '.git', 'HEAD'), 'ref: refs/heads/main\n')
    for (let i = 0; i < 10; i++) writeFileSync(join(repo, '.git', 'objects', `${i}`), 'x')
    writeFileSync(join(repo, 'src', '.renshi', 'a.json'), '{}')
    writeFileSync(join(repo, '.context', 'notes.md'), '')
    writeFileSync(join(repo, 'src', 'a.ts'), 'export {}\n')
    expect(await pasteEntries(cwd, '', [repo], { files: 1, bytes: 1000 })).toEqual(['repo'])
    expect(readdirSync(join(cwd, 'repo'))).toEqual(['src'])
    expect(readdirSync(join(cwd, 'repo', 'src'))).toEqual(['a.ts'])
  })

  it('pastes a .context file or folder given at the top, with what it holds', async () => {
    mkdirSync(join(outside, 'context', '.context'), { recursive: true })
    writeFileSync(join(outside, 'context', '.context', 'notes.md'), 'n')
    writeFileSync(join(outside, '.context'), 'c')
    expect(await pasteEntries(cwd, 'src', [join(outside, '.context')])).toEqual(['src/.context'])
    expect(readFileSync(join(cwd, 'src', '.context'), 'utf8')).toBe('c')
    expect(await pasteEntries(cwd, '', [join(outside, 'context', '.context')])).toEqual(['.context'])
    expect(readFileSync(join(cwd, '.context', 'notes.md'), 'utf8')).toBe('n')
  })

  it('refuses more than the limits over the whole paste, copying nothing', async () => {
    const sources = [join(outside, 'notes.txt'), join(outside, 'assets')]
    await refused(pasteEntries(cwd, '', sources, { files: 2, bytes: 1000 }), 'That is more than 2 files or 0 MB.')
    await refused(pasteEntries(cwd, '', sources, { files: 10, bytes: 10 }), 'That is more than 10 files or 0 MB.')
    expect(existsSync(join(cwd, 'notes.txt'))).toBe(false)
    expect(await pasteEntries(cwd, '', sources, { files: 3, bytes: 100 })).toEqual(['notes.txt', 'assets'])
  })

  it.skipIf(process.platform === 'win32' || process.getuid?.() === 0)('a source failing midway leaves no copy of its own, the ones before stay', async () => {
    writeFileSync(join(outside, 'assets', 'icons', 'secret.svg'), 'x', { mode: 0o000 })
    const failed = await pasteEntries(cwd, '', [join(outside, 'notes.txt'), join(outside, 'assets')]).catch((err: unknown) => err)
    expect(failed).toBeInstanceOf(PasteError)
    expect((failed as PasteError).message).toMatch(/^Could not paste assets:/)
    expect((failed as PasteError).made).toEqual(['notes.txt'])
    expect(existsSync(join(cwd, 'notes.txt'))).toBe(true)
    expect(existsSync(join(cwd, 'assets'))).toBe(false)
  })
})
