import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type * as Git from '../platform/git'
import { DEFAULT_SETTINGS } from '../../shared/settings'

/** A new session's separate copy, on a real repository and a real remote; only the fetch is watched (and held). */

const root = mkdtempSync(join(tmpdir(), 'renshi-worktrees-'))
vi.mock('electron', () => ({ app: { getPath: () => join(root, 'userData'), getAppPath: () => root, isPackaged: false, getVersion: () => '0' } }))
vi.mock('../telemetry', () => ({ track: () => {}, reportError: () => {}, appLog: { error: () => {}, line: () => {} } }))
const overrides = vi.hoisted(() => ({}) as Record<string, unknown>)
vi.mock('../settings', () => ({ getSettings: () => ({ ...DEFAULT_SETTINGS, branchPrefix: 'none', ...overrides }), agentEnv: () => process.env }))
vi.mock('./projects', () => ({ workspacesDir: () => join(root, 'workspaces') }))
const { fetchBase } = vi.hoisted(() => ({ fetchBase: vi.fn<(root: string, base: string) => Promise<boolean>>() }))
vi.mock('../platform/git', async (importOriginal) => {
  const real = await importOriginal<typeof Git>()
  fetchBase.mockImplementation(real.fetchBase)
  return { ...real, fetchBase }
})

const { createWorktree, disposeWorktree, nameBranch, pickUpWorktree, prepareBase, undoWorktree } = await import('./worktrees')
const realFetch = fetchBase.getMockImplementation()!

const git = (cwd: string, ...args: string[]) =>
  execFileSync('git', ['-C', cwd, '-c', 'user.name=T', '-c', 'user.email=t@example.com', ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim()

let count = 0
let remote: string
let project: { path: string; name: string; git: boolean }

/** A commit made on the remote after the project was cloned. */
const commitOnRemote = (subject: string) => {
  writeFileSync(join(remote, 'file.txt'), subject)
  git(remote, 'add', '.')
  git(remote, 'commit', '-m', subject)
}

beforeEach(() => {
  const dir = join(root, `r${++count}`)
  remote = join(dir, 'remote')
  mkdirSync(remote, { recursive: true })
  git(remote, 'init', '-b', 'main')
  commitOnRemote('First')
  const path = join(dir, 'app')
  git(dir, 'clone', remote, path)
  project = { path, name: `app${count}`, git: true }
  fetchBase.mockClear()
})
afterEach(() => {
  for (const key of Object.keys(overrides)) delete overrides[key]
  vi.useRealTimers()
  fetchBase.mockImplementation(realFetch)
})
afterAll(() => rmSync(root, { recursive: true, force: true }))

describe('prepareBase', () => {
  it('two calls share one fetch, running or just ended', async () => {
    const both = [prepareBase(project.path, 'origin/main'), prepareBase(project.path, 'origin/main')]
    expect(await Promise.all(both)).toEqual([true, true])
    await prepareBase(project.path, 'origin/main')
    expect(fetchBase).toHaveBeenCalledTimes(1)
  })

  it('fetches again once the last one is over a minute old', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    await prepareBase(project.path, 'origin/main')
    vi.setSystemTime(Date.now() + 61_000)
    await prepareBase(project.path, 'origin/main')
    expect(fetchBase).toHaveBeenCalledTimes(2)
  })

  it('a failed fetch is tried again', async () => {
    fetchBase.mockResolvedValueOnce(false)
    expect(await prepareBase(project.path, 'origin/main')).toBe(false)
    expect(await prepareBase(project.path, 'origin/main')).toBe(true)
  })
})

describe('createWorktree', () => {
  it('starts from the remote’s latest commit, and says which', async () => {
    commitOnRemote('Second one')
    const made = await createWorktree(project as never, 'Fix the login', undefined)
    expect(made).toMatchObject({ remoteAnswered: true, worktree: { branch: 'fix-the-login', base: 'origin/main', autoNamed: false }, start: { subject: 'Second one' } })
    expect(git(made.cwd, 'log', '-1', '--format=%h')).toBe(made.start.sha)
  })

  it('a remote that never answers is waited for up to the limit, then the last commit fetched is used', async () => {
    commitOnRemote('Never fetched')
    fetchBase.mockReturnValue(new Promise(() => {}))
    const made = await createWorktree(project as never, 'Offline', undefined, { waitMs: 30 })
    expect(made).toMatchObject({ remoteAnswered: false, start: { subject: 'First' } })
  })

  it('names the branch and claims the folder, empty, before the remote is waited for', async () => {
    let fetched = (_: boolean) => {}
    fetchBase.mockReturnValue(new Promise((resolve) => (fetched = resolve)))
    const seen: string[][] = []
    const made = await createWorktree(project as never, 'Early name', undefined, {
      onBranch: ({ branch, cwd }) => {
        expect(branch).toBe('early-name')
        seen.push(readdirSync(cwd), [git(project.path, 'branch', '--list', branch)])
        fetched(true)
      }
    })
    expect(seen).toEqual([[], ['']])
    expect(existsSync(made.cwd)).toBe(true)
  })

  it('a local base reaches no remote', async () => {
    git(project.path, 'remote', 'set-url', 'origin', join(root, 'gone'))
    git(project.path, 'branch', 'local-only')
    const made = await createWorktree(project as never, 'Local', 'local-only')
    expect(made).toMatchObject({ remoteAnswered: true, worktree: { base: 'local-only' } })
  })

  it('two at once get two branches and two folders', async () => {
    const [a, b] = await Promise.all([1, 2].map(() => createWorktree(project as never, 'Same words', undefined)))
    expect([a.worktree.branch, b.worktree.branch].sort()).toEqual(['same-words', 'same-words-2'])
    expect(a.cwd).not.toBe(b.cwd)
  })

  it('a failure leaves no branch and no folder', async () => {
    let cwd = ''
    const failed = createWorktree(project as never, 'Cannot be made', 'main', {
      onBranch: (planned) => {
        cwd = planned.cwd
        // The copy is made, then its hook fails.
        writeFileSync(join(project.path, '.git', 'hooks', 'post-checkout'), '#!/bin/sh\ntouch made-by-the-hook\nexit 1\n', { mode: 0o755 })
      }
    })
    await expect(failed).rejects.toThrow()
    expect(git(project.path, 'branch', '--list', 'cannot-be-made')).toBe('')
    expect(git(project.path, 'worktree', 'list').split('\n')).toHaveLength(1)
    expect(existsSync(cwd)).toBe(false)
  })

  it('a failure removes nothing it did not make: files put in the folder during the wait, a branch of that name', async () => {
    let cwd = ''
    const filled = createWorktree(project as never, 'Filled meanwhile', 'main', {
      onBranch: (planned) => {
        cwd = planned.cwd
        mkdirSync(cwd, { recursive: true })
        writeFileSync(join(cwd, 'work.txt'), 'Mine')
      }
    })
    await expect(filled).rejects.toThrow(/already exists/)
    expect(readFileSync(join(cwd, 'work.txt'), 'utf8')).toBe('Mine')
    expect(git(project.path, 'branch', '--list', 'filled-meanwhile')).toBe('')

    const taken = createWorktree(project as never, 'Taken meanwhile', 'main', {
      onBranch: (planned) => {
        cwd = planned.cwd
        git(project.path, 'branch', planned.branch)
      }
    })
    await expect(taken).rejects.toThrow(/already exists/)
    expect(git(project.path, 'branch', '--list', 'taken-meanwhile')).toContain('taken-meanwhile')
    expect(existsSync(cwd)).toBe(false)
  })

  it('a folder made by something else just before is left, another name taken', async () => {
    const parent = join(root, 'workspaces', project.name)
    const random = vi.spyOn(Math, 'random').mockReturnValue(0)
    const first = await createWorktree(project as never, 'One', undefined)
    const next = await createWorktree(project as never, 'Two', undefined)
    await undoWorktree(project.path, { cwd: next.cwd, ...next.worktree })
    mkdirSync(next.cwd)
    writeFileSync(join(next.cwd, 'work.txt'), '')
    const third = await createWorktree(project as never, 'Three', undefined)
    random.mockRestore()
    expect(new Set([first.cwd, next.cwd, third.cwd]).size).toBe(3)
    expect(readdirSync(parent)).toHaveLength(3)
    expect(existsSync(join(next.cwd, 'work.txt'))).toBe(true)
  })

  it('undoing a copy keeps a branch that holds work of its own', async () => {
    const made = await createWorktree(project as never, 'With work', undefined)
    writeFileSync(join(made.cwd, 'work.txt'), '')
    git(made.cwd, 'add', '.')
    git(made.cwd, 'commit', '-m', 'Work')
    await undoWorktree(project.path, { cwd: made.cwd, ...made.worktree })
    expect(existsSync(made.cwd)).toBe(false)
    expect(git(project.path, 'branch', '--list', 'with-work')).toContain('with-work')
  })

  it("git locks the copy it is making with the word looked for after a crash, whatever the user's language", async () => {
    // A French catalogue of that one word, where this git and this system can translate.
    const pairs = [['', 'Content-Type: text/plain; charset=UTF-8\n'], ['initializing', 'initialisation']].map((pair) => pair.map((t) => Buffer.from(t)))
    const tables = [0, 1].map(() => Buffer.alloc(16))
    const texts: Buffer[] = []
    let at = 28 + 32
    for (const column of [0, 1])
      for (const [row, pair] of pairs.entries()) {
        tables[column].writeUInt32LE(pair[column].length, row * 8)
        tables[column].writeUInt32LE(at, row * 8 + 4)
        texts.push(pair[column], Buffer.alloc(1))
        at += pair[column].length + 1
      }
    const header = Buffer.alloc(28)
    for (const [i, n] of [0x950412de, 0, 2, 28, 44, 0, 60].entries()) header.writeUInt32LE(n, i * 4)
    const locales = join(root, 'locales')
    mkdirSync(join(locales, 'fr', 'LC_MESSAGES'), { recursive: true })
    writeFileSync(join(locales, 'fr', 'LC_MESSAGES', 'git.mo'), Buffer.concat([header, ...tables, ...texts]))
    for (const [key, value] of Object.entries({ GIT_TEXTDOMAINDIR: locales, LANGUAGE: 'fr', LC_ALL: 'en_US.UTF-8' })) vi.stubEnv(key, value)

    // Read during the checkout, where a crash leaves it.
    const seen = join(project.path, '..', 'seen').replaceAll('\\', '/')
    writeFileSync(join(project.path, '.git', 'info', 'attributes'), '*.txt filter=seen\n')
    git(project.path, 'config', 'filter.seen.smudge', `{ echo "$LANGUAGE"; cat "$(git rev-parse --git-dir)/locked"; } > '${seen}'; cat`)
    await createWorktree(project as never, 'In French', undefined)
    vi.unstubAllEnvs()
    expect(readFileSync(seen, 'utf8').trim().split('\n')).toEqual(['en', 'initializing'])
  })
})

describe('a branch that was there before the session', () => {
  /** A copy on `feature`, a branch the user made, equal to its base (so "untouched" by the measure of a branch of ours). */
  const existingCopy = () => {
    git(project.path, 'branch', 'feature', 'origin/main')
    const cwd = join(root, 'workspaces', `existing-${count}`)
    git(project.path, 'worktree', 'add', cwd, 'feature')
    return { cwd, branch: 'feature', base: 'origin/main', existing: true as const }
  }

  it('undoing the copy removes the folder and keeps the branch', async () => {
    const planned = existingCopy()
    await undoWorktree(project.path, planned)
    expect(existsSync(planned.cwd)).toBe(false)
    expect(git(project.path, 'branch', '--list', 'feature')).toContain('feature')
  })

  it('deleting its session keeps the branch, whatever Settings › Git says', async () => {
    overrides.deleteBranches = true
    const { cwd, ...worktree } = existingCopy()
    await disposeWorktree(project.path, cwd, worktree)
    expect(existsSync(cwd)).toBe(false)
    expect(git(project.path, 'branch', '--list', 'feature')).toContain('feature')
  })

  it('is never renamed after the session', async () => {
    const { cwd, ...worktree } = existingCopy()
    expect(await nameBranch(cwd, project.path, { ...worktree, autoNamed: true }, 'Fix the login')).toBeNull()
    expect(git(cwd, 'branch', '--show-current')).toBe('feature')
  })

  it('a branch Renshi made is still deleted with its session when Settings › Git says so', async () => {
    overrides.deleteBranches = true
    const made = await createWorktree(project as never, 'Made here', undefined)
    await disposeWorktree(project.path, made.cwd, made.worktree)
    expect(git(project.path, 'branch', '--list', 'made-here')).toBe('')
  })
})

describe('a base the user picked', () => {
  it('only on origin: origin’s, fetched; only local: the local one', async () => {
    git(remote, 'branch', 'release')
    commitOnRemote('After release')
    git(project.path, 'fetch', 'origin')
    git(project.path, 'branch', 'local-only')
    const fromRemote = await createWorktree(project as never, 'From remote', undefined, { base: 'release' })
    expect(fromRemote.worktree).toMatchObject({ base: 'origin/release', baseChosen: true })
    expect(fromRemote.start.subject).toBe('First')
    expect(fetchBase).toHaveBeenCalledWith(project.path, 'origin/release')
    const fromLocal = await createWorktree(project as never, 'From local', undefined, { base: 'local-only' })
    expect(fromLocal.worktree).toMatchObject({ base: 'local-only', baseChosen: true })
  })

  it('on both: origin’s when the local one is behind, the local one when it has commits origin lacks', async () => {
    git(project.path, 'branch', 'behind')
    git(remote, 'branch', 'behind')
    commitOnRemote('Remote only')
    git(remote, 'branch', '-f', 'behind', 'main')
    git(project.path, 'fetch', 'origin')
    expect((await createWorktree(project as never, 'Behind', undefined, { base: 'behind' })).worktree.base).toBe('origin/behind')

    git(project.path, 'branch', 'ahead', 'origin/main')
    git(project.path, 'push', '-q', 'origin', 'ahead')
    git(project.path, 'checkout', '-q', 'ahead')
    git(project.path, 'commit', '--allow-empty', '-m', 'Local work')
    git(project.path, 'checkout', '-q', 'main')
    const ahead = await createWorktree(project as never, 'Ahead', undefined, { base: 'ahead' })
    expect(ahead.worktree.base).toBe('ahead')
    expect(ahead.start.subject).toBe('Local work')
  })

  it('gone, it fails in plain words and leaves nothing', async () => {
    await expect(createWorktree(project as never, 'Gone', undefined, { base: 'gone' })).rejects.toThrow('The branch gone to start from no longer exists. Choose another one.')
    expect(git(project.path, 'worktree', 'list').split('\n')).toHaveLength(1)
    expect(existsSync(join(root, 'workspaces', project.name))).toBe(false)
  })
})

describe('pickUpWorktree', () => {
  const head = (cwd: string) => git(cwd, 'rev-parse', 'HEAD')

  it('picks up a local branch as it is: no new branch, no fetch, no upstream, the project folder untouched', async () => {
    git(project.path, 'branch', 'feature', 'main')
    git(project.path, 'remote', 'set-url', 'origin', join(root, 'gone'))
    const before = git(project.path, 'branch', '--format=%(refname:short) %(upstream)')
    const made = await pickUpWorktree(project as never, 'feature', undefined)
    expect(made).toMatchObject({ worktree: { branch: 'feature', base: 'origin/main', existing: true }, remoteAnswered: true, start: { subject: 'First' } })
    expect(made.tracked).toBeUndefined()
    expect(git(made.cwd, 'branch', '--show-current')).toBe('feature')
    expect(head(made.cwd)).toBe(head(project.path))
    expect(git(project.path, 'branch', '--format=%(refname:short) %(upstream)')).toBe(before)
    expect(git(project.path, 'branch', '--show-current')).toBe('main')
    expect(fetchBase).not.toHaveBeenCalled()
  })

  it('a branch only on origin becomes a local one following it', async () => {
    git(remote, 'branch', 'hotfix')
    git(project.path, 'fetch', 'origin')
    const made = await pickUpWorktree(project as never, 'hotfix', undefined)
    expect(made).toMatchObject({ tracked: 'origin/hotfix', worktree: { branch: 'hotfix', existing: true } })
    expect(git(project.path, 'rev-parse', '--abbrev-ref', 'hotfix@{upstream}')).toBe('origin/hotfix')
  })

  it('refuses a branch open in the project folder, a session or another folder, in plain words, leaving nothing', async () => {
    const other = join(root, `other-${count}`)
    git(project.path, 'worktree', 'add', '-b', 'elsewhere', other)
    const session = join(root, `session-${count}`)
    git(project.path, 'worktree', 'add', '-b', 'in-session', session)
    const sessions = [{ id: 's1', title: 'Fix the login', cwd: session }]
    await expect(pickUpWorktree(project as never, 'main', undefined, { sessions })).rejects.toThrow('main is now open in your project folder, so this session cannot pick it up. Choose another branch.')
    await expect(pickUpWorktree(project as never, 'in-session', undefined, { sessions })).rejects.toThrow('in-session is now open in the session “Fix the login”, so this session cannot pick it up. Choose another branch.')
    await expect(pickUpWorktree(project as never, 'elsewhere', undefined, { sessions })).rejects.toThrow(`elsewhere is now open in ${realpathSync(other)}, so this session cannot pick it up.`)
    await expect(pickUpWorktree(project as never, 'nowhere', undefined)).rejects.toThrow('The branch nowhere no longer exists. Choose another branch.')
    expect(git(project.path, 'worktree', 'list').split('\n')).toHaveLength(3)
    expect(existsSync(join(root, 'workspaces', project.name))).toBe(false)
  })

  it('a branch taken between the check and the copy: git refuses it, the words are the same, the folder goes', async () => {
    git(project.path, 'branch', 'raced', 'main')
    const other = join(root, `raced-${count}`)
    let cwd = ''
    const picked = pickUpWorktree(project as never, 'raced', undefined, {
      onBranch: (planned) => {
        cwd = planned.cwd
        git(project.path, 'worktree', 'add', other, 'raced')
      }
    })
    const failed = await picked.then(() => undefined, (e: Error) => e)
    expect(failed?.message).toBe(`raced is now open in ${realpathSync(other)}, so this session cannot pick it up. Choose another branch.`)
    expect(existsSync(cwd)).toBe(false)
    expect(git(project.path, 'branch', '--list', 'raced')).toContain('raced')
  })

  it('a failure after the copy is made removes the folder and keeps the branch', async () => {
    git(project.path, 'branch', 'feature', 'main')
    writeFileSync(join(project.path, '.git', 'hooks', 'post-checkout'), '#!/bin/sh\nexit 1\n', { mode: 0o755 })
    let cwd = ''
    await expect(pickUpWorktree(project as never, 'feature', undefined, { onBranch: (planned) => (cwd = planned.cwd) })).rejects.toThrow()
    expect(existsSync(cwd)).toBe(false)
    expect(git(project.path, 'branch', '--list', 'feature')).toContain('feature')
    expect(git(project.path, 'worktree', 'list').split('\n')).toHaveLength(1)
  })
})
