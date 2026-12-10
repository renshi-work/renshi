import { execFileSync } from 'node:child_process'
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { renameBranch } from '../../../main/platform/git'
import { push } from './git'

const root = realpathSync(mkdtempSync(join(tmpdir(), 'renshi-push-')))
afterAll(() => rmSync(root, { recursive: true, force: true }))

const run = (cwd: string, ...args: string[]) => execFileSync('git', args, { cwd, encoding: 'utf8' }).trim()

/** A repository on `main` whose `origin` is a local bare repository, on a session's placeholder branch. */
function session(name: string) {
  const remote = join(root, `${name}.git`)
  const cwd = join(root, name)
  run(root, 'init', '-q', '--bare', remote)
  run(root, 'init', '-q', '-b', 'main', cwd)
  for (const [key, value] of [['user.name', 'Test'], ['user.email', 'test@example.com'], ['commit.gpgsign', 'false'], ['push.default', 'simple']]) {
    run(cwd, 'config', key, value)
  }
  const commit = (file: string) => {
    writeFileSync(join(cwd, file), file)
    run(cwd, 'add', file)
    run(cwd, 'commit', '-q', '-m', file)
  }
  commit('readme.md')
  run(cwd, 'remote', 'add', 'origin', remote)
  run(cwd, 'push', '-q', 'origin', 'main')
  run(cwd, 'checkout', '-q', '--no-track', '-b', 'renshi/oslo')
  return { cwd, remote, commit, head: () => run(cwd, 'rev-parse', 'HEAD') }
}

describe('push after the placeholder branch got its name', () => {
  it('a branch pushed before the first message, then renamed, pushes under its new name', async () => {
    const s = session('renamed')
    s.commit('a.txt')
    await push(s.cwd)
    await renameBranch(s.cwd, 'renshi/oslo', 'renshi/fix-login')
    s.commit('b.txt')
    await push(s.cwd)
    expect(run(s.remote, 'rev-parse', 'refs/heads/renshi/fix-login')).toBe(s.head())
    expect(run(s.cwd, 'rev-parse', '--abbrev-ref', '@{u}')).toBe('origin/renshi/fix-login')
  })

  it('a branch renamed before this fix (still tracking the placeholder) pushes too', async () => {
    const s = session('stale')
    s.commit('a.txt')
    await push(s.cwd)
    run(s.cwd, 'branch', '-m', 'renshi/oslo', 'renshi/fix-login')
    s.commit('b.txt')
    await push(s.cwd)
    expect(run(s.remote, 'rev-parse', 'refs/heads/renshi/fix-login')).toBe(s.head())
  })

  it('a branch that tracks its own name pushes as it always did', async () => {
    const s = session('plain')
    s.commit('a.txt')
    await push(s.cwd)
    s.commit('b.txt')
    await push(s.cwd)
    expect(run(s.remote, 'rev-parse', 'refs/heads/renshi/oslo')).toBe(s.head())
  })
})
