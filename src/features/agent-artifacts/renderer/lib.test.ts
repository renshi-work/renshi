import { describe, expect, it } from 'vitest'
import { renamedPath } from './lib'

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
