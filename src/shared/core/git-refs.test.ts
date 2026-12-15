import { describe, expect, it } from 'vitest'
import { isCommitId, refLabel } from './git-refs'

describe('what a branch started from', () => {
  it('is named by its branch, or by its commit\'s short id', () => {
    expect(refLabel('origin/main')).toBe('origin/main')
    expect(refLabel('1a2b3c4d'.repeat(5))).toBe('commit 1a2b3c4')
    expect([isCommitId('1a2b3c4d'.repeat(5)), isCommitId('1a2b3c4'), isCommitId('HEAD')]).toEqual([true, false, false])
  })
})
