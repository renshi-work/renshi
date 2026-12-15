import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, realpathSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { branchChanges, commitFiles, compareBranches, parseBranches, parseNameStatus, rangeDiff } from './branch-changes'
import { gitStatus } from './git'
import { worktreeBase } from '../../../main/platform/git'

const root = realpathSync(mkdtempSync(join(tmpdir(), 'renshi-changes-')))
afterAll(() => rmSync(root, { recursive: true, force: true }))

const run = (cwd: string, ...args: string[]) => execFileSync('git', args, { cwd, encoding: 'utf8' }).trim()

function repository(name: string) {
  const cwd = join(root, name)
  run(root, 'init', '-q', '-b', 'main', cwd)
  for (const [key, value] of [['user.name', 'Test'], ['user.email', 'test@example.com'], ['commit.gpgsign', 'false']]) run(cwd, 'config', key, value)
  const write = (file: string, text: string) => {
    mkdirSync(dirname(join(cwd, file)), { recursive: true })
    writeFileSync(join(cwd, file), text)
  }
  const commit = (subject: string) => {
    run(cwd, 'add', '-A')
    run(cwd, 'commit', '-q', '-m', subject)
    return run(cwd, 'rev-parse', 'HEAD')
  }
  return { cwd, write, commit }
}

/** A branch `fix` made from `origin/main`, whose `origin` is a local bare repository. */
function session(name: string) {
  const repo = repository(name)
  const remote = join(root, `${name}.git`)
  run(root, 'init', '-q', '--bare', remote)
  repo.write('readme.md', 'one\n')
  repo.write('src/old name.ts', 'a\nb\nc\nd\n')
  repo.commit('Start')
  run(repo.cwd, 'remote', 'add', 'origin', remote)
  run(repo.cwd, 'push', '-q', 'origin', 'main')
  run(repo.cwd, 'checkout', '-q', '--no-track', '-b', 'fix', 'origin/main')
  return repo
}

const brief = (files: { path: string; status: string }[]) => files.map((f) => `${f.status} ${f.path}`)

describe('what a session\'s branch changed', () => {
  it('lists committed, pushed and uncommitted files together since the branch left its base, with its commits', async () => {
    const s = session('all')
    s.write('src/pay.ts', 'pay\n')
    const first = s.commit('Pay')
    run(s.cwd, 'push', '-q', '-u', 'origin', 'fix')
    renameSync(join(s.cwd, 'src/old name.ts'), join(s.cwd, 'src/new name.ts'))
    const second = s.commit('Rename: "it"')
    s.write('readme.md', 'one\ntwo\n')
    s.write('notes.md', 'new\n')
    // The base moves on: what is new there is not the session's.
    const start = run(s.cwd, 'rev-parse', 'origin/main')
    s.write('theirs.md', 'theirs\n')
    const tree = execFileSync('git', ['mktree'], { cwd: s.cwd, encoding: 'utf8', input: `100644 blob ${run(s.cwd, 'hash-object', '-w', 'theirs.md')}\ttheirs.md\n` }).trim()
    rmSync(join(s.cwd, 'theirs.md'))
    run(s.cwd, 'update-ref', 'refs/remotes/origin/main', run(s.cwd, 'commit-tree', tree, '-p', start, '-m', 'Theirs'))
    const changes = await branchChanges(s.cwd, { base: 'origin/main' })
    expect(changes).toMatchObject({ target: 'origin/main', from: start })
    expect(changes.error).toBeUndefined()
    expect(brief(changes.files)).toEqual(['untracked notes.md', 'modified readme.md', 'renamed src/new name.ts', 'added src/pay.ts'])
    expect(changes.files[1]).toMatchObject({ additions: 1, deletions: 0 })
    expect(changes.files[2].oldPath).toBe('src/old name.ts')
    expect(changes.commits.map((c) => [c.sha, c.subject, c.pushed])).toEqual([
      [second, 'Rename: "it"', false],
      [first, 'Pay', true]
    ])
    expect(Math.abs(changes.commits[0].at - Date.now())).toBeLessThan(60_000)

    expect(await rangeDiff(s.cwd, changes.files[3], { from: changes.from! })).toContain('+pay')
    expect(await rangeDiff(s.cwd, changes.files[1], { from: changes.from! })).toContain('+two')
  })

  it('compares with the target the user chose, the commits staying the branch\'s own', async () => {
    const s = session('target')
    run(s.cwd, 'checkout', '-q', '-b', 'release')
    s.write('release.md', 'r\n')
    s.commit('Release')
    run(s.cwd, 'checkout', '-q', 'fix')
    run(s.cwd, 'merge', '-q', '--ff-only', 'release')
    s.write('fix.ts', 'x\n')
    s.commit('Fix')
    const changes = await branchChanges(s.cwd, { base: 'origin/main', target: 'release' })
    expect(changes.target).toBe('release')
    expect(brief(changes.files)).toEqual(['added fix.ts'])
    expect(changes.commits.map((c) => c.subject)).toEqual(['Fix', 'Release'])
  })

  it('says why when the target is gone or unrelated, and still gives the commits', async () => {
    const s = session('gone')
    s.write('fix.ts', 'x\n')
    s.commit('Fix')
    const gone = await branchChanges(s.cwd, { base: 'origin/main', target: 'origin/gone' })
    expect(gone).toMatchObject({ target: 'origin/gone', files: [], error: 'Could not read the changes since origin/gone: the branch is not in this repository any more.' })
    expect(gone.commits.map((c) => c.subject)).toEqual(['Fix'])
    run(s.cwd, 'checkout', '-q', '--orphan', 'island')
    s.commit('Island')
    run(s.cwd, 'checkout', '-q', 'fix')
    expect((await branchChanges(s.cwd, { base: 'origin/main', target: 'island' })).error).toContain('it has no commit in common with this branch')
  })

  it('in the project folder, starts from the remote branch of the branch checked out, else the default branch', async () => {
    const s = session('folder')
    run(s.cwd, 'checkout', '-q', 'main')
    run(s.cwd, 'branch', '-q', '-u', 'origin/main')
    s.write('a.ts', 'a\n')
    s.commit('A')
    expect(await branchChanges(s.cwd, {})).toMatchObject({ target: 'origin/main', commits: [{ subject: 'A', pushed: false }] })
    run(s.cwd, 'checkout', '-q', '--no-track', '-b', 'own')
    expect(await branchChanges(s.cwd, {})).toMatchObject({ target: 'origin/main', files: [{ path: 'a.ts' }] })
  })

  it('with the remote branch deleted, starts from the default branch, and counts the commits to push from the base', async () => {
    const s = session('pruned')
    s.write('a.ts', 'a\n')
    s.commit('A')
    run(s.cwd, 'push', '-q', '-u', 'origin', 'fix')
    expect((await gitStatus(s.cwd, 'origin/main'))?.unpushed).toBe(0)
    run(s.cwd, 'update-ref', '-d', 'refs/remotes/origin/fix')
    const changes = await branchChanges(s.cwd, {})
    expect(changes).toMatchObject({ target: 'origin/main', files: [{ path: 'a.ts' }], commits: [{ subject: 'A' }] })
    expect(changes.error).toBeUndefined()
    expect(await gitStatus(s.cwd, 'origin/main')).toMatchObject({ upstream: 'origin/fix', unpushed: 1 })
  })

  it('in the project folder, lists the pushed commits once a target is chosen', async () => {
    const s = session('pushed')
    s.write('a.ts', 'a\n')
    s.commit('A')
    run(s.cwd, 'push', '-q', '-u', 'origin', 'fix')
    expect(await branchChanges(s.cwd, {})).toMatchObject({ target: 'origin/fix', files: [], commits: [] })
    expect(await branchChanges(s.cwd, { target: 'origin/main' })).toMatchObject({ files: [{ path: 'a.ts' }], commits: [{ subject: 'A', pushed: true }] })
  })

  it('in a copy made from a detached HEAD, starts from the commit kept, and from nothing when only "HEAD" was', async () => {
    const local = repository('detached')
    local.write('a.ts', 'a\n')
    const start = local.commit('A')
    run(local.cwd, 'checkout', '-q', '--detach')
    expect(await worktreeBase(local.cwd)).toBe(start)
    expect(await worktreeBase(local.cwd, 'main')).toBe('main')
    run(local.cwd, 'checkout', '-q', '-b', 'copy')
    local.write('b.ts', 'b\n')
    local.commit('B')
    expect(await branchChanges(local.cwd, { base: start })).toMatchObject({ target: start, files: [{ path: 'b.ts' }], commits: [{ subject: 'B', pushed: false }] })
    expect((await gitStatus(local.cwd, start))?.unpushed).toBe(1)
    const old = await branchChanges(local.cwd, { base: 'HEAD' })
    expect(old.target).toBeUndefined()
    expect(await branchChanges(local.cwd, { base: 'HEAD', target: 'main' })).toMatchObject({ files: [{ path: 'b.ts' }], commits: [{ subject: 'B' }] })
  })

  it('works without a remote and without a commit', async () => {
    const local = repository('local')
    local.write('a.ts', 'a\n')
    expect(await branchChanges(local.cwd, {})).toEqual({ files: [{ path: 'a.ts', status: 'untracked', staged: false }], commits: [] })
    local.commit('A')
    // The branch itself is nothing to compare with.
    const own = await branchChanges(local.cwd, {})
    expect(own).toMatchObject({ files: [], commits: [] })
    expect(own.target).toBeUndefined()
    run(local.cwd, 'checkout', '-q', '-b', 'fix')
    local.write('b.ts', 'b\n')
    local.commit('B')
    expect(await branchChanges(local.cwd, { target: 'main' })).toMatchObject({ target: 'main', files: [{ path: 'b.ts' }], commits: [{ subject: 'B' }] })
  })
})

describe('one commit', () => {
  it('lists its files and their diff against the commit before, a first commit and a merge included', async () => {
    const s = session('commit')
    s.write('src/pay.ts', 'one\n')
    s.commit('Pay')
    s.write('src/pay.ts', 'one\ntwo\n')
    const second = s.commit('Pay again')
    const files = await commitFiles(s.cwd, second)
    expect(files).toEqual([{ path: 'src/pay.ts', status: 'modified', staged: false, additions: 1, deletions: 0 }])
    const diff = await rangeDiff(s.cwd, files[0], { commit: second })
    expect(diff).toContain('+two')
    expect(diff).not.toContain('+one')
    expect(brief(await commitFiles(s.cwd, run(s.cwd, 'rev-parse', 'origin/main')))).toEqual(['added readme.md', 'added src/old name.ts'])
    run(s.cwd, 'checkout', '-q', '-b', 'other', 'origin/main')
    s.write('other.ts', 'o\n')
    s.commit('Other')
    run(s.cwd, 'checkout', '-q', 'fix')
    run(s.cwd, 'merge', '-q', '-m', 'Merge other', 'other')
    expect(brief(await commitFiles(s.cwd, run(s.cwd, 'rev-parse', 'HEAD')))).toEqual(['added other.ts'])
  })

  it('takes only commit ids', async () => {
    await expect(commitFiles(root, '--output=/tmp/x')).rejects.toThrow('That commit does not exist.')
  })
})

describe('reading git', () => {
  it('reads every kind of change, a conflicted file once', () => {
    expect(brief(parseNameStatus('M\0a\0U\0b\0M\0b\0T\0c\0D\0d\0R090\0old\0new\0C100\0x\0y\0'))).toEqual(['modified a', 'conflicted b', 'modified c', 'deleted d', 'renamed new', 'added y'])
    expect(parseNameStatus('')).toEqual([])
  })

  it('names the remotes\' branches in full and the local ones no remote has', async () => {
    const line = (ref: string, symref = '') => `${ref}\t${symref}`
    const out = [line('refs/heads/fix/a'), line('refs/remotes/origin/main'), line('refs/heads/main'), line('refs/remotes/origin/HEAD', 'refs/remotes/origin/main'), line('refs/remotes/fork/dev')].join('\n')
    expect(parseBranches(out)).toEqual(['fix/a', 'origin/main', 'fork/dev'])
    const s = session('branches')
    expect((await compareBranches(s.cwd)).sort()).toEqual(['fix', 'origin/main'])
  })
})
