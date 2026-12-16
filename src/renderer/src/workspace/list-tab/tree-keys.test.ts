import { describe, expect, it } from 'vitest'
import { nearestKept, treeKeyMove, typeAhead, type TreeKeyRow } from './tree-keys'

/** docs (open) > guide.md, src (closed), readme.md */
const rows: TreeKeyRow[] = [
  { key: 'docs', name: 'docs', expanded: true, parent: null },
  { key: 'docs/guide.md', name: 'guide.md', parent: 'docs' },
  { key: 'src', name: 'src', expanded: false, parent: null },
  { key: 'readme.md', name: 'README.md', parent: null }
]

describe('a tree\'s keys', () => {
  it('↑ ↓ Home End walk the rows shown and stop at the ends', () => {
    expect(treeKeyMove(rows, 0, 'ArrowDown')).toEqual({ focus: 'docs/guide.md' })
    expect(treeKeyMove(rows, 3, 'ArrowDown')).toEqual({ focus: undefined })
    expect(treeKeyMove(rows, 0, 'ArrowUp')).toEqual({ focus: undefined })
    expect(treeKeyMove(rows, 2, 'Home')).toEqual({ focus: 'docs' })
    expect(treeKeyMove(rows, 0, 'End')).toEqual({ focus: 'readme.md' })
  })

  it('→ unfolds a closed folder, then steps in; ← folds an open one, else goes to the folder', () => {
    expect(treeKeyMove(rows, 2, 'ArrowRight')).toEqual({ fold: 'src', open: true })
    expect(treeKeyMove(rows, 0, 'ArrowRight')).toEqual({ focus: 'docs/guide.md' })
    expect(treeKeyMove(rows, 3, 'ArrowRight')).toEqual({ focus: undefined })
    expect(treeKeyMove(rows, 0, 'ArrowLeft')).toEqual({ fold: 'docs', open: false })
    expect(treeKeyMove(rows, 1, 'ArrowLeft')).toEqual({ focus: 'docs' })
  })

  it('↵ and Space open; other keys are left alone', () => {
    expect(treeKeyMove(rows, 1, 'Enter')).toEqual({ activate: 'docs/guide.md' })
    expect(treeKeyMove(rows, 2, ' ')).toEqual({ activate: 'src' })
    expect(treeKeyMove(rows, 1, 'Tab')).toBeNull()
    expect(treeKeyMove(rows, -1, 'ArrowDown')).toBeNull()
  })

  it('a row that leaves gives the focus to the next one left, else the one before', () => {
    const order = ['a', 'b', 'c', 'd']
    expect(nearestKept(order, 'b', ['a', 'c', 'd'])).toBe('c')
    expect(nearestKept(order, 'b', ['a', 'd'])).toBe('d')
    expect(nearestKept(order, 'd', ['a', 'b'])).toBe('b')
    expect(nearestKept(order, 'a', [])).toBeUndefined()
  })

  it('typing goes to the next name that starts so, around the end', () => {
    expect(typeAhead(rows, 0, 'r')).toBe('readme.md')
    expect(typeAhead(rows, 3, 'd')).toBe('docs')
    // A second letter keeps the row it already reached.
    expect(typeAhead(rows, 3, 're')).toBe('readme.md')
    expect(typeAhead(rows, 0, 'x')).toBeUndefined()
  })
})
