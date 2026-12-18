import { describe, expect, it } from 'vitest'
import { entryNameError, entrySiblings, newEntryPathError, projectFileHidden, type EntrySibling } from './entry-name'

const siblings: EntrySibling[] = [
  { name: 'notes.md', type: 'file' },
  { name: 'data', type: 'dir' },
  { name: 'old.md', type: 'file' }
]
const check = (name: string, current = 'plan.md') => entryNameError(name, current, siblings)

describe('entryNameError', () => {
  it('says nothing, and keeps Rename off, for an empty or unchanged name', () => {
    expect(check('')).toBe('')
    expect(check('   ')).toBe('')
    expect(check('plan.md')).toBe('')
  })

  it('accepts a new name, another extension, and a change of case alone', () => {
    expect(check('checkout.md')).toBeNull()
    expect(check('plan.txt')).toBeNull()
    expect(check('Plan.md')).toBeNull()
  })

  it('refuses a name taken by a file, a folder or a gone row, whatever its case', () => {
    expect(check('notes.md')).toBe('A file named notes.md already exists.')
    expect(check('Notes.MD')).toBe('A file named notes.md already exists.')
    expect(check('data')).toBe('A folder named data already exists.')
    expect(check('old.md')).toBe('A file named old.md already exists.')
  })

  it('refuses a slash or a backslash', () => {
    expect(check('a/b.md')).toBe('A name cannot contain / or \\.')
    expect(check('a\\b.md')).toBe('A name cannot contain / or \\.')
    expect(check('../x.md')).toBe('A name cannot contain / or \\.')
  })

  it('refuses a name the list would hide', () => {
    for (const name of ['.', '..', '.plan.md', 'node_modules', '.git']) expect(check(name)).toBe('This name would hide it from the list.')
  })

  it('refuses what Windows does not allow', () => {
    for (const name of ['CON', 'nul.txt', 'com1', 'LPT9.md', 'a.', 'a ', 'a:b', 'a<b', 'a?', 'a*b', 'a|b', 'a"b']) {
      expect(check(name)).toBe('This name is not allowed on Windows.')
    }
    expect(check('console.md')).toBeNull()
  })
})

describe('the Files tab\'s hidden rule', () => {
  const files = (name: string) => entryNameError(name, 'plan.md', siblings, projectFileHidden)

  it('allows dot files and node_modules, which the Files tab lists', () => {
    for (const name of ['.env', '.gitignore', 'node_modules']) expect(files(name)).toBeNull()
  })

  it('refuses .git, .DS_Store and Renshi\'s own folder, whatever their case', () => {
    for (const name of ['.git', '.GIT', '.renshi', '.DS_Store']) expect(files(name)).toBe('This name would hide it from the list.')
  })
})

describe('newEntryPathError', () => {
  const folder: EntrySibling[] = [
    { name: 'styles', type: 'dir' },
    { name: 'notes.md', type: 'file' }
  ]
  const path = (value: string, s = folder) => newEntryPathError(value, s, projectFileHidden)

  it('accepts a name, or a path whose folders are made or gone into', () => {
    expect(path('reset.css')).toBeNull()
    expect(path('base/reset.css')).toBeNull()
    expect(path('styles/x.css')).toBeNull()
  })

  it('refuses a taken last name, and a file on the way', () => {
    expect(path('styles')).toBe('A folder named styles already exists.')
    expect(path('Notes.md')).toBe('A file named notes.md already exists.')
    expect(path('styles/x.css', [{ name: 'styles', type: 'file' }])).toBe('A file named styles already exists.')
  })

  it('says nothing for an empty part', () => {
    for (const value of ['', ' ', 'a//b', '/a', 'a/']) expect(path(value)).toBe('')
  })

  it('refuses a backslash, a name Windows keeps and a dot name', () => {
    expect(path('a\\b')).toBe('A name cannot contain / or \\.')
    expect(path('aux/x')).toBe('This name is not allowed on Windows.')
    expect(path('..')).toBe('This name is not allowed on Windows.')
    expect(path('a/../b')).toBe('This name is not allowed on Windows.')
    expect(path('.git/x')).toBe('This name would hide it from the list.')
  })
})

describe('entrySiblings', () => {
  const entries = [
    { path: 'media', type: 'dir' as const },
    { path: 'media/a.png', type: 'file' as const },
    { path: 'README.md', type: 'file' as const },
    { path: 'old/gone.md', type: 'file' as const },
    { path: 'media/b.png', type: 'file' as const }
  ]

  it('lists the other names of the folder, a gone row deeper down naming its folder', () => {
    expect(entrySiblings(entries, 'README.md')).toEqual([
      { name: 'media', type: 'dir' },
      { name: 'old', type: 'dir' }
    ])
    expect(entrySiblings(entries, 'media/a.png')).toEqual([{ name: 'b.png', type: 'file' }])
    expect(entrySiblings(entries, 'media').map((s) => s.name)).toEqual(['README.md', 'old'])
  })
})
