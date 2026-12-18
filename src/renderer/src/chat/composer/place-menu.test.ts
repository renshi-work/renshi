import { describe, expect, it } from 'vitest'
import type { BranchRow } from '../../../../shared/core/projects'
import { branchGroups, copyLabel, currentChoice, openingStep, placeLabel, previousStep, sameChoice, useReason, whereLabel } from './place-menu'

describe('the pill', () => {
  it('says the whole choice', () => {
    expect(placeLabel({ kind: 'copy', copy: {} }, 'acceptance-testing', 'main')).toBe('New branch from main')
    expect(placeLabel({ kind: 'copy', copy: { base: 'release/2.4' } }, 'acceptance-testing', 'main')).toBe('New branch from release/2.4')
    expect(placeLabel({ kind: 'copy', copy: { existing: 'feature/checkout-redesign' } }, 'acceptance-testing', 'main')).toBe('feature/checkout-redesign')
    expect(placeLabel({ kind: 'folder' }, 'acceptance-testing')).toBe('Project folder · acceptance-testing')
  })

  it('a detached folder, a long name, and names not read yet', () => {
    expect(placeLabel({ kind: 'folder' }, 'abc1234 (detached)')).toBe('Project folder · abc1234 (detached)')
    const long = 'feature/payments-refund-partial-capture-and-void'
    expect(placeLabel({ kind: 'copy', copy: { base: long } })).toBe(`New branch from ${long}`)
    expect(placeLabel({ kind: 'copy', copy: {} })).toBe('New branch')
    expect(placeLabel({ kind: 'folder' })).toBe('Project folder')
  })

  it('the copy row of step 1 says what the copy holds', () => {
    expect(copyLabel({}, 'main')).toBe('New branch from main')
    expect(copyLabel({ existing: 'feature/x' })).toBe('Existing branch feature/x')
  })
})

describe('the steps', () => {
  it('open on step 1 for the project folder, on step 2 for a copy; back goes one step', () => {
    expect(openingStep({ kind: 'folder' })).toBe('where')
    expect(openingStep({ kind: 'copy', copy: {} })).toBe('kind')
    expect([previousStep('new'), previousStep('existing'), previousStep('kind')]).toEqual(['kind', 'kind', 'where'])
  })

  it('tell a choice that changes nothing', () => {
    expect(sameChoice({ kind: 'copy', copy: {} }, { kind: 'copy', copy: {} })).toBe(true)
    expect(sameChoice({ kind: 'copy', copy: { base: 'main' } }, { kind: 'copy', copy: {} })).toBe(false)
    expect(sameChoice({ kind: 'copy', copy: { existing: 'a' } }, { kind: 'copy', copy: { base: 'a' } })).toBe(false)
    expect(sameChoice({ kind: 'folder' }, { kind: 'folder' })).toBe(true)
  })
})

describe('the choice in use', () => {
  it("a draft's", () => {
    expect(currentChoice({ draft: { separate: false, git: true } })).toEqual({ kind: 'folder' })
    expect(currentChoice({ draft: { separate: true, git: true } })).toEqual({ kind: 'copy', copy: {} })
    expect(currentChoice({ draft: { separate: true, git: true, copy: { base: 'develop' } } })).toEqual({ kind: 'copy', copy: { base: 'develop' } })
  })

  it("a blank session's, from its copy", () => {
    expect(currentChoice({ worktree: undefined })).toEqual({ kind: 'folder' })
    expect(currentChoice({ worktree: { branch: 'oslo', base: 'origin/main', autoNamed: true } })).toEqual({ kind: 'copy', copy: {} })
    expect(currentChoice({ worktree: { branch: 'oslo', base: 'origin/release/2.4', baseChosen: true } })).toEqual({ kind: 'copy', copy: { base: 'release/2.4' } })
    expect(currentChoice({ worktree: { branch: 'feature/x', base: 'origin/main', existing: true } })).toEqual({ kind: 'copy', copy: { existing: 'feature/x' } })
  })
})

describe('the branch lists', () => {
  const rows: BranchRow[] = [
    { name: 'release/2.5', local: true, remote: true, usedBy: { kind: 'worktree', path: '/home/ada/elsewhere/release-25' } },
    { name: 'develop', local: true, remote: true },
    { name: 'hotfix/2.3.1', local: false, remote: true },
    { name: 'acceptance-testing', local: true, remote: true, usedBy: { kind: 'folder' } },
    { name: 'feature/checkout-redesign', local: true, remote: false, usedBy: { kind: 'session', id: 's1', title: 'Fix login timeout' } },
    { name: 'main', local: true, remote: true }
  ]

  it('a new branch lists every name once, sorted; picking up, free ones, then those in use, then those only on origin', () => {
    const groups = branchGroups(rows)
    expect(groups.names).toEqual(['acceptance-testing', 'develop', 'feature/checkout-redesign', 'hotfix/2.3.1', 'main', 'release/2.5'])
    expect(groups.free.map((r) => r.name)).toEqual(['develop', 'main'])
    expect(groups.inUse.map((r) => r.name)).toEqual(['acceptance-testing', 'feature/checkout-redesign', 'release/2.5'])
    expect(groups.remoteOnly.map((r) => r.name)).toEqual(['hotfix/2.3.1'])
  })

  it('a branch in use says where, and why on hover', () => {
    const uses = rows.flatMap((r) => (r.usedBy ? [r.usedBy] : []))
    expect(uses.map(whereLabel)).toEqual(['release-25', 'Project folder', 'Fix login timeout'])
    expect(uses.map(useReason)).toEqual([
      'This branch is open in another folder, /home/ada/elsewhere/release-25. A branch can be open in only one place at a time.',
      'Your project folder is on this branch. To work on it there, choose Work in project folder.',
      'The session “Fix login timeout” is working on this branch. A branch can be open in only one place at a time.'
    ])
  })
})
