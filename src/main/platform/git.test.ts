import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { branchRefs, gitTracksSync, listWorktrees, runTool } from './git'

// Outside any repository: git exits before it reads stdin.
const dir = realpathSync(mkdtempSync(join(tmpdir(), 'renshi-git-')))
afterAll(() => rmSync(dir, { recursive: true, force: true }))

// Far past a pipe's buffer, so the write is still going when git exits.
const input = 'x'.repeat(8 * 1024 * 1024)

describe('runTool when git exits before reading its input', () => {
  it('resolves with git output, not a write error', async () => {
    await expect(runTool('git', ['--version'], dir, { input })).resolves.toMatch(/^git version/)
  })

  it('an accepted exit code resolves', async () => {
    await expect(runTool('git', ['check-ignore', '-z', '--stdin'], dir, { ok: [1, 128], input })).resolves.toBe('')
  })

  it('a failure rejects with the error text git printed', async () => {
    await expect(runTool('git', ['check-ignore', '-z', '--stdin'], dir, { input })).rejects.toThrow(/not a git repository/)
  })
})

describe('gitTracksSync', () => {
  it('tells a folder holding committed files from an ignored one, and says no outside a repository', () => {
    const repo = join(dir, 'repo')
    mkdirSync(join(repo, 'sub', '.kept'), { recursive: true })
    mkdirSync(join(repo, 'sub', '.ignored'), { recursive: true })
    writeFileSync(join(repo, 'sub', '.kept', 'a.md'), 'a')
    writeFileSync(join(repo, 'sub', '.ignored', 'b.md'), 'b')
    execFileSync('git', ['init', '-q', repo])
    execFileSync('git', ['-C', repo, 'add', join('sub', '.kept', 'a.md')])
    expect(gitTracksSync(join(repo, 'sub'), '.kept')).toBe(true)
    expect(gitTracksSync(join(repo, 'sub'), '.ignored')).toBe(false)
    expect(gitTracksSync(dir, '.kept')).toBe(false)
  })
})

/** A clone of a bare origin, with commits made under a fixed name. */
function clonedRepo(name: string) {
  const g = (cwd: string, ...args: string[]) => execFileSync('git', ['-C', cwd, '-c', 'user.name=T', '-c', 'user.email=t@example.com', ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim()
  const origin = join(dir, `${name}-origin.git`)
  execFileSync('git', ['init', '-q', '--bare', '-b', 'main', origin])
  const repo = join(dir, name)
  execFileSync('git', ['clone', '-q', origin, repo], { stdio: 'ignore' })
  g(repo, 'commit', '-q', '--allow-empty', '-m', 'First')
  g(repo, 'push', '-q', 'origin', 'main')
  return { repo, g }
}

describe('listWorktrees', () => {
  it('lists the main folder, a linked worktree, a detached one and one whose folder is gone', async () => {
    const { repo, g } = clonedRepo('worktrees')
    g(repo, 'worktree', 'add', '-q', '-b', 'linked', join(dir, 'linked'))
    g(repo, 'worktree', 'add', '-q', '--detach', join(dir, 'detached'))
    g(repo, 'worktree', 'add', '-q', '-b', 'gone', join(dir, 'gone'))
    rmSync(join(dir, 'gone'), { recursive: true })
    const [main, ...linked] = await listWorktrees(repo)
    expect(main).toEqual({ path: repo, branch: 'main', detached: false, prunable: false, locked: undefined })
    expect(linked.sort((a, b) => a.path.localeCompare(b.path))).toEqual([
      { path: join(dir, 'detached'), branch: undefined, detached: true, prunable: false, locked: undefined },
      { path: join(dir, 'gone'), branch: 'gone', detached: false, prunable: true, locked: undefined },
      { path: join(dir, 'linked'), branch: 'linked', detached: false, prunable: false, locked: undefined }
    ])
  })
})

describe('branchRefs', () => {
  it('tells local branches, origin ones and those on both', async () => {
    const { repo, g } = clonedRepo('refs')
    g(repo, 'branch', 'local-only')
    g(repo, 'push', '-q', 'origin', 'main:remote-only')
    g(repo, 'fetch', '-q', 'origin')
    expect(await branchRefs(repo)).toEqual([
      { name: 'local-only', local: true, remote: false },
      { name: 'main', local: true, remote: true },
      { name: 'remote-only', local: false, remote: true }
    ])
  })

  it("rejects with git's words outside a repository", async () => {
    await expect(branchRefs(dir)).rejects.toThrow(/not a git repository/)
  })
})
