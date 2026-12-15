import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { GitStatus, PullRequest, PullRequestInfo } from '../shared'
import { afterFailedRead, branchState, commitAge, commitPaths, keepSame, fixChecksPrompt, gitRefreshFor as refreshFor, parseDiff, poll, sessionBranch, singleFlight, splitPath } from './lib'

const clean: GitStatus = { branch: 'renshi/pay', upstream: 'origin/renshi/pay', ahead: 0, behind: 0, unpushed: 0, files: [] }
const pr = (patch: Partial<PullRequest> = {}): PullRequestInfo => ({
  pr: {
    number: 7,
    url: 'https://github.com/acme/shop/pull/7',
    title: 'Pay',
    state: 'OPEN',
    isDraft: false,
    mergeable: 'MERGEABLE',
    reviewDecision: '',
    baseRefName: 'main',
    checks: [],
    ...patch
  }
})

describe('what the place line says about the branch', () => {
  it('puts local work first: conflicts, then uncommitted files, then unpushed commits', () => {
    const files = [{ path: 'a.ts', status: 'modified' as const, staged: false }]
    expect(branchState({ ...clean, files: [...files, { path: 'b.ts', status: 'conflicted', staged: false }] }, pr())).toMatchObject({ label: 'Merge conflicts', detail: '1 file', action: 'resolve-conflicts' })
    expect(branchState({ ...clean, files }, pr({ state: 'MERGED' }))).toEqual({ label: '1 change', tone: 'warning', action: 'commit' })
    expect(branchState({ ...clean, unpushed: 2 }, pr())).toEqual({ label: '2 commits to push', tone: 'info', action: 'push' })
  })

  it('offers a pull request only for a pushed feature branch where pull requests can be shown', () => {
    expect(branchState(clean, { pr: null })).toMatchObject({ label: 'No pull request', action: 'create-pr' })
    expect(branchState({ ...clean, branch: 'main', upstream: 'origin/main' }, { pr: null })).toEqual({ label: 'Up to date', tone: 'neutral' })
    expect(branchState(clean, { pr: null, unavailable: 'no-gh' })).toEqual({ label: 'Up to date', tone: 'neutral' })
    expect(branchState({ ...clean, upstream: undefined }, null)).toEqual({ label: 'No changes yet', tone: 'neutral' })
    expect(branchState({ ...clean, branch: null }, { pr: null })).toEqual({ label: 'Detached HEAD', tone: 'neutral' })
  })

  it('then follows the pull request: merged, closed, draft, conflicts, checks, review', () => {
    expect(branchState(clean, pr({ state: 'MERGED' }))).toEqual({ label: 'Merged', tone: 'merged' })
    expect(branchState(clean, pr({ state: 'CLOSED' }))).toEqual({ label: 'Closed', tone: 'neutral' })
    expect(branchState(clean, pr({ isDraft: true }))).toMatchObject({ label: 'Draft', action: 'ready' })
    expect(branchState(clean, pr({ mergeable: 'CONFLICTING' }))).toMatchObject({ label: 'Merge conflicts', detail: 'with main', action: 'resolve-conflicts' })
    const failing = pr({ checks: [{ name: 'lint', state: 'fail' }, { name: 'test', state: 'fail' }, { name: 'e2e', state: 'pending' }] })
    expect(branchState(clean, failing)).toMatchObject({ label: '2 checks failing', action: 'fix-checks' })
    expect(branchState(clean, pr({ checks: [{ name: 'e2e', state: 'pending' }] }))).toEqual({ label: 'Checks running', tone: 'info', pending: true })
    expect(branchState(clean, pr({ reviewDecision: 'CHANGES_REQUESTED' }))).toEqual({ label: 'Changes requested', tone: 'warning' })
    expect(branchState(clean, pr({ reviewDecision: 'REVIEW_REQUIRED' }))).toMatchObject({ label: 'Review required', action: 'merge' })
    expect(branchState(clean, pr({ reviewDecision: 'APPROVED' }))).toEqual({ label: 'Ready to merge', tone: 'success', action: 'merge' })
    expect(fixChecksPrompt(failing.pr!)).toContain('#7 are failing: lint, test.')
  })

  it('names the branch git reports, the worktree\'s own until the first status, a detached HEAD by its commit', () => {
    const meta = { worktree: { branch: 'renshi/pay', base: 'origin/main' } }
    expect(sessionBranch(meta, undefined)).toBe('renshi/pay')
    expect(sessionBranch(meta, { ...clean, branch: 'renshi/renamed' })).toBe('renshi/renamed')
    expect(sessionBranch(meta, { ...clean, branch: null, head: 'abc1234' })).toBe('abc1234 (detached)')
    const moved = { worktree: { ...meta.worktree, checkedOut: 'fix-login' } }
    expect(sessionBranch(moved, undefined)).toBe('fix-login')
    expect(sessionBranch(moved, clean)).toBe('renshi/pay')
    expect(sessionBranch({}, undefined)).toBeUndefined()
  })
})

describe('diffs and files', () => {
  it('turns a unified diff into rows with line numbers, without its headers', () => {
    const diff = ['diff --git a/a.ts b/a.ts', '--- a/a.ts', '+++ b/a.ts', '@@ -1,3 +1,3 @@ fn', ' keep', '-old', '+new', '\\ No newline at end of file'].join('\n')
    expect(parseDiff(diff)).toEqual([
      { kind: 'hunk', text: '@@ -1,3 +1,3 @@ fn' },
      { kind: 'context', text: 'keep', oldLine: 1, newLine: 1 },
      { kind: 'del', text: 'old', oldLine: 2 },
      { kind: 'add', text: 'new', newLine: 2 },
      { kind: 'note', text: 'No newline at end of file' }
    ])
    expect(parseDiff('diff --git a/x.png b/x.png\nBinary files a/x.png and b/x.png differ')).toEqual([{ kind: 'note', text: 'Binary file changed' }])
  })

  it('commits both sides of a rename, and splits a path into its folder and name', () => {
    expect(commitPaths({ path: 'b.ts', oldPath: 'a.ts', status: 'renamed', staged: true })).toEqual(['a.ts', 'b.ts'])
    expect(splitPath('src/pay/a.ts')).toEqual({ dir: 'src/pay/', name: 'a.ts' })
    expect(splitPath('a.ts')).toEqual({ dir: '', name: 'a.ts' })
  })
})

describe('a read of the branch\'s changes that fails', () => {
  it('keeps the last one of the session, else says why', () => {
    const read = { sessionId: 's1', value: { target: 'origin/main', files: [], commits: [{ sha: 'c1', subject: 'Pay', at: 0, pushed: true }] } }
    expect(afterFailedRead(read, 's1', 'timed out')).toBe(read)
    const error = { sessionId: 's2', value: { files: [], commits: [], error: 'timed out' } }
    expect(afterFailedRead(undefined, 's2', 'timed out')).toEqual(error)
    expect(afterFailedRead(read, 's2', 'timed out')).toEqual(error)
  })
})

describe('when a commit was made', () => {
  it('says how long ago within a day, then the day', () => {
    const now = new Date(2026, 5, 15, 18, 0).getTime()
    const ago = (minutes: number) => commitAge(now - minutes * 60_000, now)
    expect([ago(0), ago(5), ago(60), ago(150), ago(23 * 60), ago(25 * 60)]).toEqual(['just now', '5 min ago', '1 h ago', '2 h ago', '23 h ago', 'Yesterday'])
  })
})

describe('what looks at git again while agents work (gitRefreshFor)', () => {
  // The agents feature's toolKind, for the names used here.
  const KINDS: Record<string, string> = { Read: 'read', Grep: 'search', Glob: 'search', WebFetch: 'web', Edit: 'edit', Write: 'edit', 'Edit files': 'edit', Bash: 'shell' }
  const kindOf = (name: string) => (name.startsWith('browser_') ? 'browser' : (KINDS[name] ?? 'other'))
  const gitRefreshFor = (chats: Parameters<typeof refreshFor>[0]) => refreshFor(chats, kindOf)
  const tool = (id: string, name: string, status = 'done') => ({ id, kind: 'tool', name, status })
  const end = (id: string) => ({ id, kind: 'turn-end' })

  it('a finished call that may write asks for the status; a read, search, browser or web call does not', () => {
    const before = gitRefreshFor([[tool('t0', 'Edit')]])
    for (const name of ['Read', 'Grep', 'Glob', 'browser_click', 'WebFetch']) {
      expect(gitRefreshFor([[tool('t0', 'Edit'), tool('t1', name)]]).status).toBe(before.status)
    }
    for (const name of ['Edit', 'Bash', 'Write', 'Edit files', 'mcp__linear__save_issue', 'Agent']) {
      expect(gitRefreshFor([[tool('t0', 'Edit'), tool('t1', name)]]).status).not.toBe(before.status)
    }
  })

  it('a running call asks for nothing; it does when it ends, failed or not, even after a later one ended', () => {
    const running = gitRefreshFor([[tool('t0', 'Bash'), tool('t1', 'Bash', 'running'), tool('t2', 'Bash')]])
    expect(gitRefreshFor([[tool('t0', 'Bash'), tool('t2', 'Bash')]]).status).toBe(running.status)
    expect(gitRefreshFor([[tool('t0', 'Bash'), tool('t1', 'Bash', 'error'), tool('t2', 'Bash')]]).status).not.toBe(running.status)
  })

  it("a turn's end asks for the pull request; a call does not", () => {
    const one = gitRefreshFor([[tool('t0', 'Bash'), end('e1')]])
    expect(gitRefreshFor([[tool('t0', 'Bash'), end('e1'), tool('t1', 'Bash')]]).pr).toBe(one.pr)
    expect(gitRefreshFor([[tool('t0', 'Bash'), end('e1'), tool('t1', 'Bash'), end('e2')]]).pr).not.toBe(one.pr)
  })

  it('counts each chat on its own: a call ending in one chat is seen while another has later calls', () => {
    const a = [tool('a1', 'Edit', 'running')]
    const b = [tool('b1', 'Edit'), tool('b2', 'Edit')]
    const before = gitRefreshFor([a, b]).status
    expect(gitRefreshFor([[tool('a1', 'Edit')], b]).status).not.toBe(before)
  })
})

describe('polling git (singleFlight, poll)', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())

  /** A call the test settles by hand, counting how many run at once. */
  function gate() {
    let running = 0
    let most = 0
    let calls = 0
    const pending: Array<() => void> = []
    const run = () => {
      calls++
      running++
      most = Math.max(most, running)
      return new Promise<void>((resolve) => pending.push(() => (running--, resolve())))
    }
    const settle = async () => {
      pending.shift()?.()
      await vi.advanceTimersByTimeAsync(0)
    }
    return { run, settle, stats: () => ({ calls, most, running }) }
  }

  it('singleFlight never runs two calls at once and runs the ones asked meanwhile once', async () => {
    const g = gate()
    const refresh = singleFlight(g.run)
    void refresh()
    void refresh()
    void refresh()
    expect(g.stats()).toEqual({ calls: 1, most: 1, running: 1 })
    await g.settle()
    expect(g.stats()).toEqual({ calls: 2, most: 1, running: 1 })
    await g.settle()
    expect(g.stats()).toEqual({ calls: 2, most: 1, running: 0 })
    void refresh()
    expect(g.stats().calls).toBe(3)
  })

  it('a queued call still runs when the one before failed', async () => {
    let calls = 0
    const refresh = singleFlight(() => (++calls === 1 ? Promise.reject(new Error('git')) : Promise.resolve()))
    const first = refresh()
    const second = refresh()
    await expect(first).rejects.toThrow('git')
    await second
    expect(calls).toBe(2)
  })

  it('poll schedules the next call when the last one settles, never on top of it', async () => {
    const g = gate()
    const stop = poll(g.run, 3000)
    expect(g.stats().calls).toBe(1)
    await vi.advanceTimersByTimeAsync(10_000)
    expect(g.stats()).toEqual({ calls: 1, most: 1, running: 1 })
    await g.settle()
    await vi.advanceTimersByTimeAsync(2999)
    expect(g.stats().calls).toBe(1)
    await vi.advanceTimersByTimeAsync(1)
    expect(g.stats().calls).toBe(2)
    stop()
    await g.settle()
    await vi.advanceTimersByTimeAsync(10_000)
    expect(g.stats().calls).toBe(2)
  })

  it('poll skips a tick while the window is hidden, and goes on', async () => {
    const g = gate()
    let visible = false
    const stop = poll(g.run, 3000, () => visible)
    expect(g.stats().calls).toBe(0)
    visible = true
    await vi.advanceTimersByTimeAsync(3000)
    expect(g.stats().calls).toBe(1)
    stop()
  })
})

describe('keepSame: a poll that finds what it found before keeps the object, so the session view does not re-render', () => {
  it('keeps the same status, a folder outside git (null) included, and only for the same session', () => {
    const first = keepSame(undefined, 's1', clean)
    expect(keepSame(first, 's1', { ...clean })).toBe(first)
    const none = keepSame(undefined, 's1', null)
    expect(keepSame(none, 's1', null)).toBe(none)
    expect(keepSame(first, 's1', { ...clean, ahead: 1 })).not.toBe(first)
    expect(keepSame(none, 's2', null)).toEqual({ sessionId: 's2', value: null })
  })
})
