import { describe, expect, it } from 'vitest'
import { NO_PROJECT } from '../../../shared/core/no-project'
import { renderReport, type FindingsSessionMeta } from './report'

describe('the report', () => {
  const meta = (worktree: FindingsSessionMeta['worktree']): FindingsSessionMeta =>
    ({ id: 's1', title: 'Checkout', project: '/p', worktree, chats: [] })

  it('names the branch checked out in the separate copy, with the base it was created from', () => {
    expect(renderReport(meta({ branch: 'renshi/pay', base: 'origin/main' }), [], () => '')).toContain('- Branch: `renshi/pay` (from origin/main)')
    expect(renderReport(meta({ branch: 'renshi/pay', base: 'origin/main', checkedOut: 'fix-login' }), [], () => '')).toContain('- Branch: `fix-login` (from origin/main)')
  })

  it('names No project as such, never its stored value', () => {
    const report = renderReport({ ...meta(undefined), project: NO_PROJECT }, [], () => '')
    expect(report).toContain('- Project: No project\n')
    expect(report).not.toContain('`no-project`')
  })
})
