import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { deriveCookieKey } from './crypto'
import { cookieKey } from './keys'
import { TEST_PASSWORD_FILE, type CommandResult, type CommandRunner } from './options'

/** A runner answering each program by its arguments, and remembering the calls. */
function fakeRunner(answer: (command: string, args: string[]) => Partial<CommandResult>) {
  const calls: string[][] = []
  const run: CommandRunner = async (command, args) => {
    calls.push([command, ...args])
    return { code: 0, stdout: '', stderr: '', ...answer(command, args) }
  }
  return { run, calls }
}

const folders: string[] = []
afterEach(() => folders.splice(0).forEach((f) => rmSync(f, { recursive: true, force: true })))

describe('cookieKey', () => {
  it('macOS: reads the browser’s Keychain item and derives the key in 1003 iterations', async () => {
    const { run, calls } = fakeRunner(() => ({ stdout: 'keychain-password\n' }))
    const key = await cookieKey('edge', 'mac', run)
    expect(key).toEqual({ kind: 'key', v10: deriveCookieKey('keychain-password', 1003) })
    expect(calls).toEqual([['/usr/bin/security', 'find-generic-password', '-w', '-s', 'Microsoft Edge Safe Storage', '-a', 'Microsoft Edge']])
  })

  it('macOS: Deny or Cancel in the Keychain’s dialog is denied', async () => {
    const { run } = fakeRunner(() => ({ code: 128, stderr: 'security: SecKeychainSearchCopyNext: User canceled the operation.' }))
    expect(await cookieKey('chrome', 'mac', run)).toEqual({ kind: 'denied' })
  })

  it('macOS: an item missing is tried under the next name, then unavailable', async () => {
    const missing = { code: 44, stderr: 'The specified item could not be found in the keychain.' }
    const second = fakeRunner((_, args) => (args.includes('Helium Safe Storage') ? { stdout: 'pw\n' } : missing))
    expect(await cookieKey('helium', 'mac', second.run)).toEqual({ kind: 'key', v10: deriveCookieKey('pw', 1003) })
    expect(second.calls).toHaveLength(2)
    const none = fakeRunner(() => missing)
    expect((await cookieKey('chrome', 'mac', none.run)).kind).toBe('unavailable')
  })

  it('Linux: v10 under "peanuts", v11 from libsecret when it answers', async () => {
    const peanuts = deriveCookieKey('peanuts', 1)
    const withSecret = fakeRunner(() => ({ stdout: 'libsecret-pw\n' }))
    expect(await cookieKey('chrome', 'linux', withSecret.run)).toEqual({ kind: 'key', v10: peanuts, v11: deriveCookieKey('libsecret-pw', 1) })
    expect(withSecret.calls).toEqual([['secret-tool', 'lookup', 'application', 'chrome']])
    const noSecretTool = fakeRunner(() => ({ code: -1 }))
    expect(await cookieKey('chrome', 'linux', noSecretTool.run)).toEqual({ kind: 'key', v10: peanuts })
  })

  it('Windows: unavailable, nothing run', async () => {
    const { run, calls } = fakeRunner(() => ({}))
    expect(await cookieKey('chrome', 'windows', run)).toMatchObject({ kind: 'unavailable' })
    expect(calls).toEqual([])
  })

  it('a test root: its password file, no Keychain', async () => {
    const root = mkdtempSync(join(tmpdir(), 'renshi-keys-'))
    folders.push(root)
    writeFileSync(join(root, TEST_PASSWORD_FILE), 'fixture-pw')
    const { run, calls } = fakeRunner(() => ({}))
    expect(await cookieKey('chrome', 'mac', run, root)).toEqual({ kind: 'key', v10: deriveCookieKey('fixture-pw', 1003) })
    expect(calls).toEqual([])
  })
})
