import { describe, expect, it } from 'vitest'
import { perSession, renamedPath } from './lib'

describe('a path after a rename inside a folder artifact', () => {
  it('follows the renamed file, or the folder it is under', () => {
    expect(renamedPath('notes/a.md', 'notes/a.md', 'notes/b.md')).toBe('notes/b.md')
    expect(renamedPath('notes/d/a.md', 'notes', 'docs')).toBe('docs/d/a.md')
  })

  it('leaves another path, also one that only starts with the same letters', () => {
    expect(renamedPath('notes-old/a.md', 'notes', 'docs')).toBeUndefined()
    expect(renamedPath('a.md', 'b.md', 'c.md')).toBeUndefined()
  })
})

describe('what the panel keeps per session', () => {
  it('gives back what was kept for that session, and the initial value for another', () => {
    const kept = perSession(() => ({ openPaths: {} as Record<string, string> }))
    kept.set('s1', { openPaths: { a: 'notes/b.md' } })
    expect(kept.get('s1')).toEqual({ openPaths: { a: 'notes/b.md' } })
    expect(kept.get('s2')).toEqual({ openPaths: {} })
  })

  it('keeps a falsy value as it was', () => {
    const kept = perSession<string | null>(() => 'first')
    kept.set('s1', null)
    expect(kept.get('s1')).toBeNull()
  })
})
