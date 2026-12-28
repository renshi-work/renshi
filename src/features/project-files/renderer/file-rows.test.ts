import { describe, expect, it } from 'vitest'
import type { GitFileStatus } from '../../changes/shared'
import type { DirEntry } from '../shared'
import { createFolder, fileRows, pasteFolder, foldersOf, parentOf, renamedSelection, underPath, withDraft, DRAFT_KEY, type FileRow } from './file-rows'

const file = (path: string): DirEntry => ({ name: path.split('/').at(-1)!, path, dir: false })
const dir = (path: string): DirEntry => ({ ...file(path), dir: true })
const listed = new Map<string, DirEntry[]>([
  ['', [dir('docs'), dir('src'), file('README.md')]],
  ['src', [dir('src/promo'), file('src/cart.ts')]]
])

describe('the rows of the Files tree', () => {
  it('holds what each open folder lists, a level deeper; one not listed yet is just open', () => {
    const rows = fileRows(listed, new Set(['', 'src', 'src/promo']), new Map())
    expect(rows.map((r) => [r.key, r.level, r.expanded, r.parent])).toEqual([
      ['docs', 1, false, null],
      ['src', 1, true, null],
      ['src/promo', 2, true, 'src'],
      ['src/cart.ts', 2, undefined, 'src'],
      ['README.md', 1, undefined, null]
    ])
  })

  it('keeps the files git says were deleted in their place, with a folder that went with them', () => {
    const changes = new Map<string, GitFileStatus>([
      ['src/apply.ts', 'deleted'],
      ['lib/old/a.ts', 'deleted'],
      ['lib/b.ts', 'deleted'],
      ['src/cart.ts', 'modified']
    ])
    const rows = fileRows(new Map([...listed, ['lib', []]]), new Set(['', 'src', 'lib']), changes)
    expect(rows.map((r) => [r.key, !!r.deleted])).toEqual([
      ['docs', false],
      ['lib', true],
      ['lib/old', true],
      ['lib/b.ts', true],
      ['src', false],
      ['src/promo', false],
      ['src/apply.ts', true],
      ['src/cart.ts', false],
      ['README.md', false]
    ])
  })

  it('names the folders to open for a path to show', () => {
    expect(foldersOf('src/promo/apply.ts')).toEqual(['src', 'src/promo'])
    expect(foldersOf('README.md')).toEqual([])
  })
})

describe('what a rename or a deletion takes along', () => {
  it('is the path itself and what is inside it, never a name that merely starts the same', () => {
    expect(underPath(['a', 'a/x', 'a/b/c.md', 'ab', 'b/a'], 'a')).toEqual(['a', 'a/x', 'a/b/c.md'])
    expect(underPath(['src/a.ts'], 'src/a.ts')).toEqual(['src/a.ts'])
  })

  it('knows the folder holding a path', () => {
    expect(parentOf('a/b/c.md')).toBe('a/b')
    expect(parentOf('README.md')).toBe('')
  })

  it('moves the selection along when it is the path or inside it, else leaves it', () => {
    expect(renamedSelection('a/b.md', 'a', 'z')).toBe('z/b.md')
    expect(renamedSelection('a', 'a', 'z')).toBe('z')
    expect(renamedSelection('ab.md', 'a', 'z')).toBeUndefined()
    expect(renamedSelection(null, 'a', 'z')).toBeUndefined()
  })
})

describe('the row of a file or folder being made', () => {
  const tree = () => fileRows(listed, new Set(['', 'src', 'src/promo']), new Map())
  const draftAt = (parent: string, kind: 'file' | 'folder', rows = tree()) => {
    const all = withDraft(rows, { parent, kind })
    const at = all.findIndex((r) => r.key === DRAFT_KEY)
    return { before: all[at - 1]?.key ?? null, after: all[at + 1]?.key ?? null, level: all[at].level }
  }

  it('puts a file first among its folder\'s files, after the folders and what they show', () => {
    expect(draftAt('src', 'file')).toEqual({ before: 'src/promo', after: 'src/cart.ts', level: 2 })
    expect(draftAt('', 'file')).toEqual({ before: 'src/cart.ts', after: 'README.md', level: 1 })
  })

  it('puts a folder first among its folders', () => {
    expect(draftAt('src', 'folder')).toEqual({ before: 'src', after: 'src/promo', level: 2 })
    expect(draftAt('', 'folder')).toEqual({ before: null, after: 'docs', level: 1 })
  })

  it('opens an empty folder, an empty project, and an unlisted folder', () => {
    expect(draftAt('src/promo', 'file')).toEqual({ before: 'src/promo', after: 'src/cart.ts', level: 3 })
    expect(draftAt('', 'file', [])).toEqual({ before: null, after: null, level: 1 })
    // A closed folder's rows are not there: the caller opens it first; meanwhile nothing is drawn.
    expect(withDraft(tree(), { parent: 'docs/inner', kind: 'file' }).some((r) => r.draft)).toBe(false)
  })
})

describe('where the list\'s + makes a new entry', () => {
  const row = (entry: DirEntry, deleted?: boolean): FileRow => ({ key: entry.path, entry, name: entry.name, level: entry.path.split('/').length, parent: null, deleted })
  const rows = [row(dir('src')), row(file('src/cart.ts')), row(dir('src/old'), true), row(file('src/old/a.ts'), true), row(file('README.md'))]

  it('goes in the folder with the keyboard, beside a file, else beside the open file, else at the top', () => {
    expect(createFolder(rows, 'src', null)).toBe('src')
    expect(createFolder(rows, 'src/cart.ts', null)).toBe('src')
    expect(createFolder(rows, null, 'src/cart.ts')).toBe('src')
    expect(createFolder(rows, null, null)).toBe('')
  })

  it('never in a folder git shows as deleted, which it would make again', () => {
    expect(createFolder(rows, 'src/old', null)).toBe('src')
    expect(createFolder(rows, 'src/old/a.ts', null)).toBe('src')
    expect(createFolder(rows, null, 'src/old/a.ts')).toBe('src')
  })

  it('pastes into the folder row, beside a file, at the top with no row, never in a struck folder', () => {
    expect(pasteFolder(rows, 'src')).toBe('src')
    expect(pasteFolder(rows, 'src/cart.ts')).toBe('src')
    expect(pasteFolder(rows, 'README.md')).toBe('')
    expect(pasteFolder(rows, null)).toBe('')
    expect(pasteFolder(rows, 'gone')).toBe('')
    expect(pasteFolder(rows, 'src/old')).toBe('src')
    expect(pasteFolder(rows, 'src/old/a.ts')).toBe('src')
  })
})
