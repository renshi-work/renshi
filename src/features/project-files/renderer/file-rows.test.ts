import { describe, expect, it } from 'vitest'
import type { GitFileStatus } from '../../changes/shared'
import type { DirEntry } from '../shared'
import { fileRows, foldersOf, foundParts } from './file-rows'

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

describe('a search result', () => {
  const read = (path: string, query: string) => {
    const mark = (parts: { text: string; hit: boolean }[]) => parts.map((p) => (p.hit ? `[${p.text}]` : p.text)).join('')
    const { name, folder } = foundParts(path, query)
    return [mark(name), mark(folder)]
  }

  it('marks the match in the name first, whatever its case', () => {
    expect(read('src/promo/apply-Promo.ts', 'promo')).toEqual(['apply-[Promo].ts', 'src/promo'])
    expect(read('README.md', 'read')).toEqual(['[READ]ME.md', ''])
  })

  it('marks it along the path otherwise, across the folder and the name', () => {
    expect(read('src/promo/rules.ts', 'promo')).toEqual(['rules.ts', 'src/[promo]'])
    expect(read('src/promo/rules.ts', 'promo/ru')).toEqual(['[ru]les.ts', 'src/[promo]'])
    expect(read('src/promo/rules.ts', 'spr')).toEqual(['rules.ts', 'src/promo'])
  })
})
