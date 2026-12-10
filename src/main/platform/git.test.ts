import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { gitTracksSync, runTool } from './git'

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
