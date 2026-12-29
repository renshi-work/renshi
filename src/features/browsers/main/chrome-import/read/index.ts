import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import { isLinux, isMac } from '../../../../../main/platform'
import { CHROMIUM_BROWSERS, chromiumBrowserName, type ChromeProfile, type ChromiumBrowser, type InstalledBrowser } from '../../../shared'
import type { ChromeReader } from '../types'
import { readBookmarks } from './bookmarks'
import { contentsOf, countsOf, readParts } from './contents'
import { cookiesFile, readCookies } from './cookies'
import { readExtensions } from './extensions'
import { withCopies, withDb } from './files'
import { readVisits } from './history'
import { readKeychain } from './keychain'
import { cookieKey } from './keys'
import { runCommand, type ChromeReaderOptions, type ReaderOs } from './options'
import { isProfileDir, readProfileInfos } from './profiles'
import { userDataRoots } from './roots'

export { devChromeRoot, TEST_PASSWORD_FILE, type ChromeReaderOptions, type CommandRunner, type CommandResult, type ReaderOs } from './options'

/**
 * The `ChromeReader` (`../types.ts`): a Chromium browser's profiles and files, read in plain Node. Nothing is written
 * to the browser's folder; its databases are read from copies, deleted after. No secret is logged.
 */
export function createChromeReader(options: ChromeReaderOptions = {}): ChromeReader {
  const os: ReaderOs = options.os ?? (isMac ? 'mac' : isLinux ? 'linux' : 'windows')
  const keys = { run: options.run ?? runCommand, keychain: options.keychain ?? readKeychain }
  const tmp = options.tmp ?? tmpdir()
  const now = options.now ?? Date.now
  const roots: Partial<Record<ChromiumBrowser, string>> = options.testRoot
    ? { chrome: options.testRoot }
    : (options.roots ?? userDataRoots(os, options.home ?? homedir(), options.env ?? process.env))

  /** A profile's folder, checked: `dir` comes from the window. */
  async function profileOf(browser: ChromiumBrowser, dir: string): Promise<{ path: string; info: Omit<ChromeProfile, 'counts'> }> {
    const root = roots[browser]
    const name = chromiumBrowserName(browser)
    if (!root) throw new Error(`${name} isn’t installed.`)
    const infos = await readProfileInfos(root, name, os)
    const info = infos?.find((p) => p.dir === dir)
    if (!info || !isProfileDir(root, dir)) throw new Error(`${name} has no profile “${dir}”.`)
    return { path: join(root, dir), info: { browser, ...info } }
  }

  async function database<T>(browser: ChromiumBrowser, file: string, what: string, read: (copy: string | null) => T): Promise<T> {
    try {
      return await withCopies(tmp, [file], ([copy]) => read(copy))
    } catch (err) {
      const name = chromiumBrowserName(browser)
      throw new Error(`${name}’s ${what} file couldn’t be read: ${name} may be updating it. Try again.`, { cause: err })
    }
  }

  return {
    async browsers(): Promise<InstalledBrowser[]> {
      const found: InstalledBrowser[] = []
      for (const { id } of CHROMIUM_BROWSERS) {
        const root = roots[id]
        if (!root) continue
        const infos = await readProfileInfos(root, chromiumBrowserName(id), os)
        if (!infos?.length) continue
        const profiles: ChromeProfile[] = []
        for (const info of infos) {
          const parts = await readParts(join(root, info.dir), tmp, now())
          profiles.push({ browser: id, ...info, counts: countsOf(parts) })
        }
        found.push({ browser: id, profiles })
      }
      return found
    },

    async contents(browser, dir, known) {
      const { path, info } = await profileOf(browser, dir)
      const parts = await readParts(path, tmp, now(), known?.since)
      return contentsOf({ ...info, counts: countsOf(parts) }, parts, os === 'windows', known)
    },

    cookieKey: (browser) => cookieKey(browser, os, keys, options.testRoot),

    async cookies(browser, dir, hosts, key) {
      const { path } = await profileOf(browser, dir)
      const empty = { cookies: [], partitioned: [], undecryptable: {} }
      return database(browser, cookiesFile(path), 'cookies', (copy) => (copy ? withDb(copy, (db) => readCookies(db, hosts, key, now())) : empty))
    },

    async bookmarks(browser, dir) {
      return readBookmarks((await profileOf(browser, dir)).path)
    },

    async visits(browser, dir, since) {
      const { path } = await profileOf(browser, dir)
      return database(browser, join(path, 'History'), 'history', (copy) => (copy ? withDb(copy, (db) => readVisits(db, since)) : []))
    },

    async extensions(browser, dir) {
      return readExtensions((await profileOf(browser, dir)).path)
    }
  }
}
