import { describe, expect, it } from 'vitest'
import type { BranchChanges, GitFile } from '../shared'
import { commitView, shownView, viewCommit } from './changes-view'

const file: GitFile = { path: 'a.ts', status: 'modified', staged: false }
const changes = (patch: Partial<BranchChanges> = {}): BranchChanges => ({
  target: 'origin/main',
  from: 'abc',
  files: [file],
  commits: [{ sha: 'c1', subject: 'Pay', at: 0, pushed: false }],
  ...patch
})

describe('which changes the tab shows', () => {
  it('opens on the uncommitted files while there are some, else on all the changes', () => {
    expect(shownView(undefined, 2, undefined)).toBe('uncommitted')
    expect(shownView(undefined, 2, changes())).toBe('uncommitted')
    expect(shownView(undefined, 0, changes())).toBe('all')
    expect(shownView(undefined, 0, undefined)).toBe('all')
  })

  it('keeps what the user picked until it has nothing left to show', () => {
    expect(shownView('all', 2, changes())).toBe('all')
    expect(shownView('all', 1, changes({ files: [] }))).toBe('uncommitted')
    expect(shownView('all', 1, changes({ files: [], error: 'gone' }))).toBe('all')
    expect(shownView('uncommitted', 1, changes())).toBe('uncommitted')
    expect(shownView('uncommitted', 0, changes())).toBe('all')
    expect(shownView(commitView('c1'), 2, changes())).toBe('commit:c1')
    expect(shownView(commitView('c1'), 2, undefined)).toBe('commit:c1')
    // Amended or rebased away.
    expect(shownView(commitView('c0'), 2, changes())).toBe('uncommitted')
  })

  it('tells a commit\'s view from the others', () => {
    expect([viewCommit(commitView('c1')), viewCommit('all'), viewCommit('uncommitted')]).toEqual(['c1', null, null])
  })
})
