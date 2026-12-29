import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { deriveCookieKey } from './crypto'
import { ERR_SEC_AUTH_FAILED, ERR_SEC_ITEM_NOT_FOUND, ERR_SEC_USER_CANCELED, keychainAnswer, type KeychainAnswer, type KeychainRead } from './keychain'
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

/** A Keychain answering each item by its service, and remembering the items asked. */
function fakeKeychain(answer: (service: string) => KeychainAnswer) {
  const asked: [string, string][] = []
  const keychain: KeychainRead = async (service, account) => {
    asked.push([service, account])
    return answer(service)
  }
  return { keychain, asked }
}

const noKeychain: KeychainRead = async () => {
  throw new Error('the Keychain was read')
}
const noCommands: CommandRunner = async () => {
  throw new Error('a program was run')
}

const folders: string[] = []
afterEach(() => folders.splice(0).forEach((f) => rmSync(f, { recursive: true, force: true })))

describe('cookieKey', () => {
  it('macOS: reads the browser’s Keychain item in this process, no program run, and derives the key in 1003 iterations', async () => {
    const { keychain, asked } = fakeKeychain(() => ({ kind: 'found', password: 'keychain-password' }))
    const key = await cookieKey('edge', 'mac', { run: noCommands, keychain })
    expect(key).toEqual({ kind: 'key', v10: deriveCookieKey('keychain-password', 1003) })
    expect(asked).toEqual([['Microsoft Edge Safe Storage', 'Microsoft Edge']])
  })

  it('macOS: Deny or Cancel in the Keychain’s dialog is denied', async () => {
    const { keychain } = fakeKeychain(() => ({ kind: 'denied' }))
    expect(await cookieKey('chrome', 'mac', { run: noCommands, keychain })).toEqual({ kind: 'denied' })
  })

  it('macOS: an item missing is tried under the next name, then unavailable', async () => {
    const second = fakeKeychain((service) => (service === 'Helium Safe Storage' ? { kind: 'found', password: 'pw' } : { kind: 'missing' }))
    expect(await cookieKey('helium', 'mac', { run: noCommands, keychain: second.keychain })).toEqual({ kind: 'key', v10: deriveCookieKey('pw', 1003) })
    expect(second.asked).toHaveLength(2)
    const none = fakeKeychain(() => ({ kind: 'missing' }))
    expect((await cookieKey('chrome', 'mac', { run: noCommands, keychain: none.keychain })).kind).toBe('unavailable')
  })

  it('macOS: the Security framework’s statuses', () => {
    expect(keychainAnswer(0, () => 'pw')).toEqual({ kind: 'found', password: 'pw' })
    expect(keychainAnswer(ERR_SEC_ITEM_NOT_FOUND, () => 'x')).toEqual({ kind: 'missing' })
    expect(keychainAnswer(ERR_SEC_USER_CANCELED, () => 'x')).toEqual({ kind: 'denied' })
    expect(keychainAnswer(ERR_SEC_AUTH_FAILED, () => 'x')).toEqual({ kind: 'denied' })
  })

  it('Linux: v10 under "peanuts", v11 from libsecret when it answers', async () => {
    const peanuts = deriveCookieKey('peanuts', 1)
    const withSecret = fakeRunner(() => ({ stdout: 'libsecret-pw\n' }))
    expect(await cookieKey('chrome', 'linux', { run: withSecret.run, keychain: noKeychain })).toEqual({ kind: 'key', v10: peanuts, v11: deriveCookieKey('libsecret-pw', 1) })
    expect(withSecret.calls).toEqual([['secret-tool', 'lookup', 'application', 'chrome']])
    const noSecretTool = fakeRunner(() => ({ code: -1 }))
    expect(await cookieKey('chrome', 'linux', { run: noSecretTool.run, keychain: noKeychain })).toEqual({ kind: 'key', v10: peanuts })
  })

  it('Windows: unavailable, nothing run', async () => {
    const { run, calls } = fakeRunner(() => ({}))
    expect(await cookieKey('chrome', 'windows', { run, keychain: noKeychain })).toMatchObject({ kind: 'unavailable' })
    expect(calls).toEqual([])
  })

  it('a test root: its password file, no Keychain', async () => {
    const root = mkdtempSync(join(tmpdir(), 'renshi-keys-'))
    folders.push(root)
    writeFileSync(join(root, TEST_PASSWORD_FILE), 'fixture-pw')
    const { run, calls } = fakeRunner(() => ({}))
    expect(await cookieKey('chrome', 'mac', { run, keychain: noKeychain }, root)).toEqual({ kind: 'key', v10: deriveCookieKey('fixture-pw', 1003) })
    expect(calls).toEqual([])
  })
})
