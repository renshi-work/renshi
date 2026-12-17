import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, realpathSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type * as Git from '../platform/git'
import { DEFAULT_SETTINGS } from '../../shared/settings'

/** The branch list of the new session's picker, on a real repository and a real remote. */

const root = realpathSync(mkdtempSync(join(tmpdir(), 'renshi-branches-')))
vi.mock('electron', () => ({ app: { getPath: () => join(root, 'userData'), getAppPath: () => root, isPackaged: false, getVersion: () => '0' } }))
vi.mock('../telemetry', () => ({ track: () => {}, reportError: () => {}, appLog: { error: () => {}, line: () => {} } }))
vi.mock('../settings', () => ({ getSettings: () => DEFAULT_SETTINGS, agentEnv: () => process.env }))
vi.mock('./projects', () => ({ workspacesDir: () => join(root, 'workspaces') }))
const { fetchOrigin } = vi.hoisted(() => ({ fetchOrigin: vi.fn<(root: string) => Promise<boolean>>() }))
vi.mock('../platform/git', async (importOriginal) => {
  const real = await importOriginal<typeof Git>()
  fetchOrigin.mockImplementation(real.fetchOrigin)
  return { ...real, fetchOrigin }
})

const { branchList, refreshBranches } = await import('./branches')

const git = (cwd: string, ...args: string[]) =>
  execFileSync('git', ['-C', cwd, '-c', 'user.name=T', '-c', 'user.email=t@example.com', ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim()

let count = 0
let remote: string
let path: string

beforeEach(() => {
  const dir = join(root, `r${++count}`)
  remote = join(dir, 'remote')
  mkdirSync(remote, { recursive: true })
  git(remote, 'init', '-b', 'main')
  git(remote, 'commit', '--allow-empty', '-m', 'First')
  git(remote, 'branch', 'remote-only')
  path = join(dir, 'app')
  git(dir, 'clone', remote, path)
  fetchOrigin.mockClear()
})
afterAll(() => rmSync(root, { recursive: true, force: true }))

describe('branchList', () => {
  it('says where each branch is checked out: the project folder, a session, another folder', async () => {
    git(path, 'branch', 'free')
    const copy = join(root, `copy-${count}`)
    git(path, 'worktree', 'add', '-b', 'in-session', copy)
    const other = join(root, `other-${count}`)
    git(path, 'worktree', 'add', '-b', 'elsewhere', other)
    git(path, 'worktree', 'add', '--detach', join(root, `detached-${count}`))
    expect(await branchList(path, [{ id: 's1', title: 'Fix the login', cwd: copy }])).toEqual([
      { name: 'elsewhere', local: true, remote: false, usedBy: { kind: 'worktree', path: other } },
      { name: 'free', local: true, remote: false },
      { name: 'in-session', local: true, remote: false, usedBy: { kind: 'session', id: 's1', title: 'Fix the login' } },
      { name: 'main', local: true, remote: true, usedBy: { kind: 'folder' } },
      { name: 'remote-only', local: false, remote: true }
    ])
  })

  it("rejects with git's words when git cannot read the repository", async () => {
    await expect(branchList(join(root, 'nowhere'), [])).rejects.toThrow()
  })
})

describe('refreshBranches', () => {
  it('fetches once for two calls within a minute, and brings a branch pushed since', async () => {
    git(remote, 'branch', 'pushed-since')
    expect(await Promise.all([refreshBranches(path), refreshBranches(path)])).toEqual([true, true])
    await refreshBranches(path)
    expect(fetchOrigin).toHaveBeenCalledTimes(1)
    expect((await branchList(path, [])).find((b) => b.name === 'pushed-since')).toEqual({ name: 'pushed-since', local: false, remote: true })
    // The project folder stays where it was.
    expect(git(path, 'branch', '--show-current')).toBe('main')
  })
})
