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
    diff: vi.fn(async () => 'diff'),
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
  const folders: Record<string, { cwd: string; base?: string }> = { copy: { cwd: '/w/copy', base: 'origin/main' }, folder: { cwd: '/p' } }
  const folder = (id: string) => {
    if (!folders[id]) throw new Error('That session no longer exists.')
    return folders[id]
  }

  it('runs git in the session\'s folder, with its base branch for the status and a new pull request', async () => {
    const git = fakeGit()
    const handlers = changesHandlers({ folder, git })
    await handlers.status('copy')
    expect(git.status).toHaveBeenCalledWith('/w/copy', 'origin/main')
    const file: GitFile = { path: 'a.ts', status: 'modified', staged: false }
    expect(await handlers.diff('folder', file)).toBe('diff')
    expect(git.diff).toHaveBeenCalledWith('/p', file)
    expect(await handlers.createPullRequest('copy', true)).toBe('https://github.com/acme/shop/pull/7')
    expect(git.createPullRequest).toHaveBeenCalledWith('/w/copy', { base: 'origin/main', draft: true })
    expect(() => handlers.status('gone')).toThrow('That session no longer exists.')
  })

  it('commits then pushes only when asked', async () => {
    const git = fakeGit()
    const handlers = changesHandlers({ folder, git })
    await handlers.commit('folder', 'Fix the cart', ['a.ts'], false)
    await handlers.commit('copy', 'Pay', ['b.ts'], true)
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
    const handlers = changesHandlers({ folder, git, branchSeen: (id, branch) => seen.push([id, branch]) })
    const status = { branch: 'other', ahead: 0, behind: 0, unpushed: 0, files: [] }
    vi.mocked(git.status).mockResolvedValueOnce(status as never)
    expect(await handlers.status('copy')).toBe(status)
    vi.mocked(git.status).mockResolvedValueOnce({ ...status, branch: null, head: 'abcdef0' } as never)
    await handlers.status('copy')
    await handlers.status('copy')
    expect(seen).toEqual([['copy', 'other'], ['copy', 'abcdef0 (detached)']])

    const failing = changesHandlers({ folder, git, branchSeen: () => { throw new Error('gone') } })
    vi.mocked(git.status).mockResolvedValueOnce(status as never)
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    expect(await failing.status('copy')).toBe(status)
    warn.mockRestore()
  })
})
