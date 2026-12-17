import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { FolderMarks } from './folder-marks'

describe('FolderMarks', () => {
  let root: string
  let repo: string
  let marks: FolderMarks
  const git = (...args: string[]) => execFileSync('git', ['-C', repo, '-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { encoding: 'utf8' }).trim()
  const write = (file: string, text: string | Buffer) => {
    mkdirSync(join(repo, file, '..'), { recursive: true })
    writeFileSync(join(repo, file), text)
  }

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'renshi-marks-'))
    repo = join(root, 'repo')
    mkdirSync(repo)
    git('init', '-q')
    write('a.txt', 'one\ntwo\nthree\n')
    write('b.txt', 'long enough to be followed\nthrough a rename\nby git\n')
    write('web/c.txt', 'c\n')
    write('.gitignore', 'dist/\n')
    git('add', '.')
    git('commit', '-qm', 'first')
    marks = new FolderMarks({ cwd: () => repo, dir: join(root, 'marks') })
  })
  afterEach(() => rmSync(root, { recursive: true, force: true }))

  it('lists what changed since, uncommitted and untracked files included, ignored ones left out', async () => {
    write('a.txt', 'one\nmine\nthree\n')
    write('new.txt', 'written before the mark\n')
    const mark = await marks.mark()
    expect(await marks.changedSince(mark)).toEqual([])

    write('a.txt', 'one\nmine\nthree\nfour\n')
    write('né w.txt', 'x\ny\n')
    write('pic.png', Buffer.from([0x89, 0x50, 0, 0, 1, 2, 3]))
    write('dist/out.js', 'built')
    renameSync(join(repo, 'b.txt'), join(repo, 'web', 'b.txt'))
    rmSync(join(repo, 'new.txt'))
    expect(await marks.changedSince(mark)).toEqual([
      { path: 'a.txt', status: 'modified', added: 1, removed: 0 },
      { path: 'né w.txt', status: 'added', added: 2, removed: 0 },
      { path: 'new.txt', status: 'deleted', added: 0, removed: 1 },
      { path: 'pic.png', status: 'added' },
      { path: 'web/b.txt', status: 'renamed', added: 0, removed: 0 }
    ])
    // A commit changes no file.
    const later = await marks.mark()
    git('add', '.')
    git('commit', '-qm', 'second')
    expect(await marks.changedSince(later)).toEqual([])
  })

  it('sees a change of the same size in the same instant', async () => {
    for (let i = 0; i < 5; i++) {
      write('a.txt', `${i}ne\ntwo\nthree\n`)
      git('add', 'a.txt')
      const mark = await marks.mark()
      write('a.txt', `${i}no\ntwo\nthree\n`)
      expect(await marks.changedSince(mark)).toEqual([{ path: 'a.txt', status: 'modified', added: 1, removed: 1 }])
    }
  })

  it('touches neither the index, the refs, the stash nor the objects of the repository, and runs no hook', async () => {
    write('a.txt', 'staged\n')
    git('add', 'a.txt')
    write('a.txt', 'not staged\n')
    write('new.txt', 'new\n')
    write('.git/hooks/post-index-change', '#!/bin/sh\ntouch hooked\n')
    const files = () =>
      readdirSync(join(repo, '.git'), { recursive: true, withFileTypes: true })
        .filter((e) => e.isFile())
        .map((e) => join(e.parentPath, e.name))
        .sort()
        .map((path) => [path, readFileSync(path, 'base64')])
    const before = files()
    const index = statSync(join(repo, '.git', 'index')).mtimeMs
    const mark = await marks.mark()
    write('new.txt', 'newer\n')
    await marks.changedSince(mark)
    expect(files()).toEqual(before)
    expect(statSync(join(repo, '.git', 'index')).mtimeMs).toBe(index)
    expect(git('diff', '--cached', '--name-only')).toBe('a.txt')
    expect(readdirSync(join(root, 'marks')).filter((name) => name.startsWith('index'))).toEqual([])
  })

  it('works in a worktree, before the first commit, and in a folder of a repository (its files only)', async () => {
    git('worktree', 'add', '-q', join(root, 'copy'))
    const main = repo
    for (const folder of [join(root, 'copy'), join(root, 'empty'), join(main, 'web')]) {
      repo = folder
      if (folder.endsWith('empty')) {
        mkdirSync(folder)
        git('init', '-q')
      }
      const own = new FolderMarks({ cwd: () => folder, dir: join(root, `marks-${folder.length}`) })
      const mark = await own.mark()
      write('d.txt', 'd\n')
      writeFileSync(join(main, 'a.txt'), `${folder}\n`)
      expect(await own.changedSince(mark)).toEqual([{ path: 'd.txt', status: 'added', added: 1, removed: 0 }])
    }
  })

  it('leaves a repository inside the folder alone', async () => {
    const mark = await marks.mark()
    mkdirSync(join(repo, 'inner'))
    execFileSync('git', ['-C', join(repo, 'inner'), 'init', '-q'])
    write('inner/x.txt', 'x\n')
    expect(await marks.changedSince(mark)).toEqual([])
  })

  it('has no answer for a mark that is gone or never was, and refuses a folder without Git', async () => {
    const mark = await marks.mark()
    expect(await marks.changedSince('0'.repeat(40))).toBeUndefined()
    expect(await marks.changedSince('--output=x')).toBeUndefined()
    write('a.txt', 'changed\n')
    const gone = await marks.mark()
    rmSync(join(root, 'marks'), { recursive: true })
    git('checkout', '--', 'a.txt')
    expect(await marks.changedSince(gone)).toBeUndefined()
    expect(await marks.changedSince(mark)).toBeDefined()
    await expect(new FolderMarks({ cwd: () => root, dir: join(root, 'none') }).mark()).rejects.toThrow('not a git repository')
  })
})
