import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { chromiumBrowserName, type ChromiumBrowser } from '../../../shared'
import type { CookieKey } from '../types'
import { deriveCookieKey, LINUX_ITERATIONS, MAC_ITERATIONS } from './crypto'
import { TEST_PASSWORD_FILE, type CommandRunner, type ReaderOs } from './options'

/**
 * The key a browser's cookies are encrypted with. macOS: its password in the login Keychain (`security`; the system's
 * dialog shows and waits for the person). Linux: `v10` under the fixed password "peanuts", `v11` under libsecret's
 * (`secret-tool`; KWallet isn't read). Windows: none (app-bound encryption).
 */

/**
 * macOS Keychain items holding each browser's password, as service and account. Tried in order: a missing item shows
 * no dialog. Dia's and Helium's aren't documented (Dia's follows Arc's; for Helium both spellings forks use are tried).
 */
export const KEYCHAIN_ITEMS: Record<ChromiumBrowser, [service: string, account: string][]> = {
  chrome: [['Chrome Safe Storage', 'Chrome']],
  brave: [['Brave Safe Storage', 'Brave']],
  edge: [['Microsoft Edge Safe Storage', 'Microsoft Edge']],
  arc: [['Arc Safe Storage', 'Arc']],
  dia: [['Dia Safe Storage', 'Dia']],
  vivaldi: [['Vivaldi Safe Storage', 'Vivaldi']],
  helium: [['Helium Storage Key', 'Helium'], ['Helium Safe Storage', 'Helium']],
  chromium: [['Chromium Safe Storage', 'Chromium']]
}

/** libsecret's `application` attribute per browser on Linux (forks that keep Chromium's own name look it up as it). */
export const SECRET_TOOL_APPS: Partial<Record<ChromiumBrowser, string[]>> = {
  chrome: ['chrome'],
  chromium: ['chromium'],
  brave: ['brave'],
  edge: ['chromium', 'microsoft-edge'],
  vivaldi: ['chrome', 'vivaldi'],
  helium: ['chromium', 'helium']
}

/** `security`'s exit code for an item not found (errSecItemNotFound). */
const NOT_FOUND = 44
const KEYCHAIN_WAIT_MS = 2 * 60_000

export async function cookieKey(browser: ChromiumBrowser, os: ReaderOs, run: CommandRunner, testRoot?: string): Promise<CookieKey> {
  if (testRoot) {
    const password = await readFile(join(testRoot, TEST_PASSWORD_FILE), 'utf8').catch(() => '')
    return password ? { kind: 'key', v10: deriveCookieKey(password.trim(), MAC_ITERATIONS) } : { kind: 'unavailable', reason: 'The test profile has no password file.' }
  }
  const name = chromiumBrowserName(browser)
  if (os === 'windows') return { kind: 'unavailable', reason: `On Windows, ${name} keeps its sign-ins encrypted for itself.` }
  if (os === 'linux') {
    let v11: Buffer | undefined
    for (const app of SECRET_TOOL_APPS[browser] ?? []) {
      const { code, stdout } = await run('secret-tool', ['lookup', 'application', app], { timeout: 30_000 })
      const password = stdout.replace(/\r?\n$/, '')
      if (code === 0 && password) {
        v11 = deriveCookieKey(password, LINUX_ITERATIONS)
        break
      }
    }
    return { kind: 'key', v10: deriveCookieKey('peanuts', LINUX_ITERATIONS), ...(v11 ? { v11 } : {}) }
  }
  for (const [service, account] of KEYCHAIN_ITEMS[browser]) {
    const { code, stdout, stderr } = await run('/usr/bin/security', ['find-generic-password', '-w', '-s', service, '-a', account], { timeout: KEYCHAIN_WAIT_MS })
    if (code === NOT_FOUND || /could not be found/i.test(stderr)) continue
    const password = stdout.replace(/\r?\n$/, '')
    // Deny, Cancel, or no answer in time.
    if (code !== 0 || !password) return { kind: 'denied' }
    return { kind: 'key', v10: deriveCookieKey(password, MAC_ITERATIONS) }
  }
  return { kind: 'unavailable', reason: `${name}’s password for its sign-ins isn’t in the Keychain.` }
}
