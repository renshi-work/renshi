import { execSync, spawn } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { isWindows } from '../../../main/platform'
import { privateFolder, sweepKeyFiles, writeKeyFile } from './key-file'

const folder = () => join(mkdtempSync(join(tmpdir(), 'renshi-keys-test-')), 'agent-keys')

describe('writeKeyFile', () => {
  it('keeps the key in a file only this user reads, which its command prints and dispose removes', () => {
    const root = folder()
    const key = writeKeyFile(root, 'claude-key', "sk-ant-te'st")
    const file = readdirSync(root).map((dir) => join(root, dir, 'claude-key'))[0]
    expect(readFileSync(file, 'utf8')).toBe("sk-ant-te'st")
    if (!isWindows) {
      expect(statSync(file).mode & 0o777).toBe(0o600)
      expect(statSync(dirname(file)).mode & 0o777).toBe(0o700)
      expect(statSync(root).mode & 0o777).toBe(0o700)
      // What Claude Code does with an `apiKeyHelper`: run it through /bin/sh and read its output.
      expect(execSync(key.command, { shell: '/bin/sh', encoding: 'utf8' })).toBe("sk-ant-te'st")
    }
    key.dispose()
    expect(existsSync(file)).toBe(false)
    expect(readdirSync(root)).toEqual([])
  })

  it('gives every process its own file', () => {
    const root = folder()
    const a = writeKeyFile(root, 'claude-key', 'a')
    const b = writeKeyFile(root, 'claude-key', 'b')
    expect(a.command).not.toBe(b.command)
    a.dispose()
    expect(readdirSync(root)).toHaveLength(1)
    b.dispose()
  })
})

describe('privateFolder', () => {
  it('makes a folder only this user opens, named for this process so a sweep keeps it, which dispose removes', () => {
    const root = folder()
    const launch = privateFolder(root)
    expect(dirname(launch.dir)).toBe(root)
    expect(launch.dir.split(/[\\/]/).at(-1)).toMatch(new RegExp(`^${process.pid}-`))
    if (!isWindows) {
      expect(statSync(launch.dir).mode & 0o777).toBe(0o700)
      expect(statSync(root).mode & 0o777).toBe(0o700)
    }
    sweepKeyFiles(root)
    expect(existsSync(launch.dir)).toBe(true)
    launch.dispose()
    launch.dispose()
    expect(readdirSync(root)).toEqual([])
  })
})

describe('sweepKeyFiles', () => {
  it('removes what a Renshi no longer running left, and keeps a running one’s', async () => {
    const root = folder()
    const mine = writeKeyFile(root, 'claude-key', 'mine')
    // A process that has ended: its pid is free.
    const gone = spawn(process.execPath, ['-e', ''])
    await new Promise((done) => gone.on('exit', done))
    mkdirSync(join(root, `${gone.pid}-left`), { recursive: true })
    mkdirSync(join(root, 'not-ours'))
    sweepKeyFiles(root)
    expect(readdirSync(root)).toEqual([readdirSync(root).find((dir) => dir.startsWith(`${process.pid}-`))])
    mine.dispose()
  })

  it('does nothing when there is no folder yet', () => {
    expect(() => sweepKeyFiles(join(tmpdir(), 'renshi-no-such-folder', 'agent-keys'))).not.toThrow()
  })
})
