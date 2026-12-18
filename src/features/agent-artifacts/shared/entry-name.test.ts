import { describe, expect, it } from 'vitest'
import { entryNameError, entrySiblings, type EntrySibling } from './entry-name'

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
