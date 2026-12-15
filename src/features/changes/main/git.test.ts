import { execFileSync } from 'node:child_process'
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { gitStatus, parseNumstat, parseStatus } from './git'

const z = (...fields: string[]) => fields.join('\0') + '\0'

describe('reading git status', () => {
  it('reads the branch, its upstream and sync state, and every kind of uncommitted file', () => {
    const out = z(
      '# branch.oid 1234567890abcdef1234567890abcdef12345678',
      '# branch.head renshi/checkout-flow',
      '# branch.upstream origin/renshi/checkout-flow',
      '# branch.ab +2 -1',
      '1 .M N... 100644 100644 100644 aaa bbb src/pay.ts',
      '1 A. N... 000000 100644 100644 000 ccc src/new file.ts',
      '1 .D N... 100644 100644 000000 ddd ddd old.ts',
      '2 R. N... 100644 100644 100644 eee eee R100 src/cart.ts',
      'src/basket.ts',
      'u UU N... 100644 100644 100644 100644 f1 f2 f3 conflict.ts',
      '? notes.md'
    )
    expect(parseStatus(out)).toEqual({
      branch: 'renshi/checkout-flow',
      head: '1234567',
      upstream: 'origin/renshi/checkout-flow',
      ahead: 2,
      behind: 1,
      files: [
        { path: 'src/pay.ts', status: 'modified', staged: false },
        { path: 'src/new file.ts', status: 'added', staged: true },
        { path: 'old.ts', status: 'deleted', staged: false },
        { path: 'src/cart.ts', oldPath: 'src/basket.ts', status: 'renamed', staged: true },
        { path: 'conflict.ts', status: 'conflicted', staged: false },
        { path: 'notes.md', status: 'untracked', staged: false }
      ]
    })
  })

  it('reads a detached HEAD and a repository without a commit', () => {
    expect(parseStatus(z('# branch.oid abcdef0123456789', '# branch.head (detached)'))).toEqual({ branch: null, head: 'abcdef0', ahead: 0, behind: 0, files: [] })
    expect(parseStatus(z('# branch.oid (initial)', '# branch.head main'))).toEqual({ branch: 'main', ahead: 0, behind: 0, files: [] })
  })

  it('counts added and removed lines per file, renames under their new path, binary files as none', () => {
    const counts = parseNumstat(z('3\t1\tsrc/pay.ts', '2\t0\t', 'src/basket.ts', 'src/cart.ts', '-\t-\tlogo.png'))
    expect(Object.fromEntries(counts)).toEqual({
      'src/pay.ts': { additions: 3, deletions: 1 },
      'src/cart.ts': { additions: 2, deletions: 0 },
      'logo.png': { additions: 0, deletions: 0 }
    })
  })
})

describe('the status of a real repository', () => {
  it('follows a checkout: the branch under the message box is what git has checked out now', async () => {
    const cwd = realpathSync(mkdtempSync(join(tmpdir(), 'renshi-status-')))
    try {
      const run = (...args: string[]) => execFileSync('git', args, { cwd, encoding: 'utf8' })
      run('init', '-q', '-b', 'renshi/oslo')
      for (const [key, value] of [['user.name', 'Test'], ['user.email', 'test@example.com'], ['commit.gpgsign', 'false']]) run('config', key, value)
      writeFileSync(join(cwd, 'readme.md'), 'hi')
      run('add', 'readme.md')
      run('commit', '-q', '-m', 'readme')
      expect((await gitStatus(cwd))?.branch).toBe('renshi/oslo')
      run('checkout', '-q', '-b', 'fix-login')
      expect((await gitStatus(cwd))?.branch).toBe('fix-login')
    } finally {
      rmSync(cwd, { recursive: true, force: true })
    }
  })
})
