import { describe, expect, it } from 'vitest'
import { fileFacts, fileMark, folderMarks, type FileStates } from './file-marks'

const states = (more: Partial<FileStates>): FileStates => ({ changes: new Map(), unsaved: new Set(), writing: new Set(), comments: new Map(), ...more })

describe('a file\'s one mark', () => {
  const all = states({ changes: new Map([['a.ts', 'added']]), comments: new Map([['a.ts', 2]]), unsaved: new Set(['a.ts']), writing: new Set(['a.ts']) })

  it('is the most urgent of what applies, in one order', () => {
    expect(fileMark('a.ts', all)).toEqual({ kind: 'writing' })
    expect(fileMark('a.ts', { ...all, writing: new Set() })).toEqual({ kind: 'unsaved' })
    expect(fileMark('a.ts', { ...all, writing: new Set(), unsaved: new Set() })).toEqual({ kind: 'comments', count: 2 })
    expect(fileMark('a.ts', { ...all, writing: new Set(), unsaved: new Set(), comments: new Map([['a.ts', 0]]) })).toEqual({ kind: 'git', status: 'added' })
    expect(fileMark('b.ts', all)).toBeNull()
  })

  it('leaves the rest to the tooltip', () => {
    expect(fileFacts('a.ts', { ...all, writing: new Set() })).toBe('Added · 2 open comments · Unsaved')
    expect(fileFacts('a.ts', states({ comments: new Map([['a.ts', 1]]) }))).toBe('1 open comment')
    expect(fileFacts('b.ts', all)).toBe('')
  })
})

describe('a closed folder\'s mark', () => {
  it('tells of the files at any depth under it: unsaved, else the comments added up, else changes', () => {
    const marks = folderMarks(
      states({
        changes: new Map([
          ['src/promo/rules.ts', 'modified'],
          ['tests/cart/cart.ts', 'untracked'],
          ['readme.md', 'modified']
        ]),
        comments: new Map([
          ['src/promo/rules.ts', 2],
          ['src/cart.ts', 1],
          ['docs/old.md', 0]
        ]),
        unsaved: new Set(['src/cart/lines.ts'])
      })
    )
    expect(Object.fromEntries(marks)).toEqual({
      src: { kind: 'unsaved' },
      'src/cart': { kind: 'unsaved' },
      'src/promo': { kind: 'comments', count: 2 },
      tests: { kind: 'changes' },
      'tests/cart': { kind: 'changes' }
    })
  })

  it('adds the comments of every file under it', () => {
    expect(folderMarks(states({ comments: new Map([['a/x', 2], ['a/b/y', 3]]) })).get('a')).toEqual({ kind: 'comments', count: 5 })
  })
})
