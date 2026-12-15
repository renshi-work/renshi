import { describe, expect, it, vi } from 'vitest'
import type { GitFile } from '../shared'
import { changesHandlers } from './handlers'
import type { ChangesGit } from './ops'

function fakeGit(): ChangesGit & { calls: string[] } {
  const calls: string[] = []
  const log = (name: string) => async (...args: unknown[]) => void calls.push(`${name} ${JSON.stringify(args)}`)
  return {
    calls,
    status: vi.fn(async () => null),
    branchChanges: vi.fn(async () => ({ files: [], commits: [] })),
    commitFiles: vi.fn(async () => []),
    branches: vi.fn(async () => ['origin/main', 'origin/develop']),
    diff: vi.fn(async () => 'diff'),
    rangeDiff: vi.fn(async () => 'range diff'),
    commit: log('commit'),
    push: log('push'),
    pullRequest: vi.fn(async () => ({ pr: null })),
    pullRequestState: vi.fn(async () => null),
    createPullRequest: vi.fn(async () => 'https://github.com/acme/shop/pull/7'),
    mergePullRequest: log('merge'),
    markReady: log('ready')
  }
}

describe('changes handlers', () => {
  const folders: Record<string, { cwd: string; base?: string; target?: string }> = { copy: { cwd: '/w/copy', base: 'origin/main' }, folder: { cwd: '/p' } }
  const folder = (id: string) => {
    if (!folders[id]) throw new Error('That session no longer exists.')
    return folders[id]
  }
  const setTargetBranch = (id: string, branch: string) => void (folders[id] = { ...folder(id), target: branch })

  it('runs git in the session\'s folder, with its base branch for the status and a new pull request', async () => {
    const git = fakeGit()
    const handlers = changesHandlers({ folder, setTargetBranch, git })
    await handlers.status('copy')
    expect(git.status).toHaveBeenCalledWith('/w/copy', 'origin/main')
    const file: GitFile = { path: 'a.ts', status: 'modified', staged: false }
    expect(await handlers.diff('folder', file)).toBe('diff')
    expect(git.diff).toHaveBeenCalledWith('/p', file)
    expect(await handlers.createPullRequest('copy', true)).toBe('https://github.com/acme/shop/pull/7')
    expect(git.createPullRequest).toHaveBeenCalledWith('/w/copy', { base: 'origin/main', draft: true })
    expect(() => handlers.status('gone')).toThrow('That session no longer exists.')
  })

  it('compares the changes with the chosen target, only a branch the repository has', async () => {
    const git = fakeGit()
    const handlers = changesHandlers({ folder, setTargetBranch, git })
    await handlers.branchChanges('copy')
    expect(git.branchChanges).toHaveBeenLastCalledWith('/w/copy', { base: 'origin/main', target: undefined })
    await expect(handlers.setTargetBranch('copy', 'origin/gone')).rejects.toThrow('There is no branch origin/gone in this repository.')
    await handlers.setTargetBranch('copy', 'origin/develop')
    await handlers.branchChanges('copy')
    expect(git.branchChanges).toHaveBeenLastCalledWith('/w/copy', { base: 'origin/main', target: 'origin/develop' })
    // The pull request keeps its base.
    await handlers.createPullRequest('copy', false)
    expect(git.createPullRequest).toHaveBeenLastCalledWith('/w/copy', { base: 'origin/main', draft: false })
  })

  it('diffs a file in the range asked, a new one against nothing', async () => {
    const git = fakeGit()
    const handlers = changesHandlers({ folder, setTargetBranch, git })
    const file: GitFile = { path: 'a.ts', status: 'modified', staged: false }
    expect(await handlers.diff('folder', file, { commit: 'abc1234' })).toBe('range diff')
    expect(await handlers.diff('folder', { ...file, status: 'untracked' }, { from: 'abc1234' })).toBe('diff')
  })

  it('commits, pushes and acts on the pull request in the session\'s folder', async () => {
    const git = fakeGit()
    const handlers = changesHandlers({ folder, setTargetBranch, git })
    await handlers.commit('folder', 'Fix the cart', ['a.ts'])
    await handlers.commit('copy', 'Pay', ['b.ts'])
    await handlers.push('copy')
    await handlers.mergePullRequest('copy', 'squash')
    await handlers.markReady('copy')
    expect(git.calls).toEqual([
      'commit ["/p","Fix the cart",["a.ts"]]',
      'commit ["/w/copy","Pay",["b.ts"]]',
      'push ["/w/copy"]',
      'merge ["/w/copy","squash"]',
      'ready ["/w/copy"]'
    ])
  })

  it("tells main the pull request's state each read finds, and that one was merged", async () => {
    const git = fakeGit()
    const seen: unknown[] = []
    const merged: string[] = []
    const handlers = changesHandlers({
      folder,
      setTargetBranch,
      git,
      pullRequestSeen: (id, state) => seen.push([id, state]),
      pullRequestMerged: (id) => merged.push(id)
    })
    await handlers.pullRequest('copy')
    vi.mocked(git.pullRequest).mockResolvedValueOnce({ pr: { state: 'MERGED' } as never })
    await handlers.pullRequest('copy')
    vi.mocked(git.pullRequest).mockResolvedValueOnce({ pr: null, error: 'offline' })
    await handlers.pullRequest('copy')
    expect(seen).toEqual([['copy', null], ['copy', 'merged'], ['copy', undefined]])
    await handlers.mergePullRequest('copy', 'squash')
    expect(merged).toEqual(['copy'])
  })

  it('tells main the branch each status read finds, and still returns the status when main fails', async () => {
    const git = fakeGit()
    const seen: unknown[] = []
    const handlers = changesHandlers({ folder, setTargetBranch: () => {}, git, branchSeen: (id, branch) => seen.push([id, branch]) })
    const status = { branch: 'other', ahead: 0, behind: 0, unpushed: 0, files: [] }
    vi.mocked(git.status).mockResolvedValueOnce(status as never)
    expect(await handlers.status('copy')).toBe(status)
    vi.mocked(git.status).mockResolvedValueOnce({ ...status, branch: null, head: 'abcdef0' } as never)
    await handlers.status('copy')
    await handlers.status('copy')
    expect(seen).toEqual([['copy', 'other'], ['copy', 'abcdef0 (detached)']])

    const failing = changesHandlers({ folder, setTargetBranch: () => {}, git, branchSeen: () => { throw new Error('gone') } })
    vi.mocked(git.status).mockResolvedValueOnce(status as never)
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    expect(await failing.status('copy')).toBe(status)
    warn.mockRestore()
  })
})
