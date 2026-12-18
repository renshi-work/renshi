import { describe, expect, it } from 'vitest'
import type { BranchChanges, GitFile } from '../shared'
import { commitView, nothingChanged, shownView, viewCommit } from './changes-view'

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
    // Picked, Uncommitted stays on a clean tree: an empty list, until the user picks another.
    expect(shownView('uncommitted', 0, changes())).toBe('uncommitted')
    expect(shownView('uncommitted', 0, undefined)).toBe('uncommitted')
    expect(shownView(commitView('c1'), 2, changes())).toBe('commit:c1')
    expect(shownView(commitView('c1'), 2, undefined)).toBe('commit:c1')
    // No longer listed (pushed, in the project folder): its files can still be read.
    expect(shownView(commitView('c1'), 0, changes({ files: [], commits: [] }))).toBe('commit:c1')
    expect(shownView(commitView('c0'), 2, changes(), true)).toBe('uncommitted')
    // One still listed shows why it cannot be read.
    expect(shownView(commitView('c1'), 2, changes(), true)).toBe('commit:c1')
  })

  it('gives the whole tab to "No changes yet" only where no other target could show some', () => {
    const none = changes({ files: [], commits: [] })
    const copy = { startKnown: true }
    expect(nothingChanged(0, none, copy)).toBe(true)
    expect(nothingChanged(0, none, { startKnown: false })).toBe(false)
    expect(nothingChanged(0, none, { startKnown: true, targetBranch: 'origin/fix' })).toBe(false)
    expect(nothingChanged(1, none, copy)).toBe(false)
    expect(nothingChanged(0, undefined, copy)).toBe(false)
    expect(nothingChanged(0, changes({ files: [] }), copy)).toBe(false)
    expect(nothingChanged(0, { ...none, error: 'gone' }, copy)).toBe(false)
  })

  it('tells a commit\'s view from the others', () => {
    expect([viewCommit(commitView('c1')), viewCommit('all'), viewCommit('uncommitted')]).toEqual(['c1', null, null])
  })
})
