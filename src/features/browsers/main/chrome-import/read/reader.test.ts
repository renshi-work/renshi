import { chmodSync, mkdtempSync, readdirSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, relative } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createChromeReader, devChromeRoot } from '.'
import type { KeychainRead } from './keychain'
import type { CommandRunner } from './options'
import { writeTestUserData, type TestUserData } from './test-profile'

const HOUR = 60 * 60_000
const DAY = 24 * HOUR
const noCommands: CommandRunner = async () => ({ code: -1, stdout: '', stderr: '' })
const noKeychain: KeychainRead = async () => {
  throw new Error('the Keychain was read')
}

let base: string
let tmp: string
let data: TestUserData

beforeEach(() => {
  base = mkdtempSync(join(tmpdir(), 'renshi-chrome-read-'))
  tmp = mkdtempSync(join(tmpdir(), 'renshi-chrome-tmp-'))
  data = writeTestUserData(join(base, 'Chrome'))
})
afterEach(() => {
  chmodSync(base, 0o755)
  rmSync(base, { recursive: true, force: true })
  rmSync(tmp, { recursive: true, force: true })
})

const reader = (os: 'mac' | 'linux' | 'windows' = 'mac') =>
  createChromeReader({ os, roots: { chrome: data.root, brave: join(base, 'Brave') }, tmp, run: noCommands, keychain: noKeychain, now: () => data.now })

/** Every file under a folder with its size and time: what reading must leave as it was. */
function snapshot(root: string): string[] {
  const out: string[] = []
  const walk = (dir: string) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const path = join(dir, entry.name)
      if (entry.isDirectory()) walk(path)
      else out.push(`${relative(root, path)} ${statSync(path).size} ${statSync(path).mtimeMs}`)
    }
  }
  walk(root)
  return out.sort()
}

describe('browsers', () => {
  it('lists the installed browsers’ profiles, most recently used first, with counts and no secret', async () => {
    const browsers = await reader().browsers()
    expect(browsers.map((b) => b.browser)).toEqual(['chrome'])
    const [anouar, work] = browsers[0].profiles
    expect(browsers[0].profiles).toHaveLength(2)
    expect(anouar).toMatchObject({
      browser: 'chrome',
      dir: 'Default',
      name: 'Anouar',
      email: 'anouar@example.com',
      color: '#d3e3fd',
      initial: 'A',
      lastUsedAt: data.now - 60_000,
      counts: { sites: 3, bookmarks: 4, pages: 5, extensions: 2 }
    })
    expect(anouar.picture).toMatch(/^data:image\/png;base64,/)
    expect(work).toMatchObject({ dir: 'Profile 1', name: 'Work', color: '#0b57d0', initial: 'W', counts: { sites: 0, bookmarks: 1, pages: 0, extensions: 0 } })
  })

  it('says why when a browser’s folder exists but can’t be read', async () => {
    if (process.getuid?.() === 0) return
    chmodSync(data.root, 0o000)
    try {
      await expect(reader().browsers()).rejects.toThrow(/can’t read Chrome’s profiles: macOS keeps their folder from it/)
    } finally {
      chmodSync(data.root, 0o755)
    }
  })

  it('reads a test root as Chrome, only when not packaged', async () => {
    expect(devChromeRoot(true, { RENSHI_CHROME_ROOT: data.root })).toBeUndefined()
    expect(devChromeRoot(false, { RENSHI_CHROME_ROOT: data.root })).toBe(data.root)
    const test = createChromeReader({ os: 'mac', testRoot: data.root, tmp, run: noCommands, keychain: noKeychain, now: () => data.now })
    expect((await test.browsers()).map((b) => b.browser)).toEqual(['chrome'])
    const key = await test.cookieKey('chrome')
    expect(key.kind).toBe('key')
    if (key.kind !== 'key') return
    expect((await test.cookies('chrome', 'Default', ['github.com'], key)).cookies.map((c) => c.value).sort()).toEqual(['GH1.1', 'gh-session', 'yes'])
  })
})

describe('contents', () => {
  it('offers the visited sites with cookies, newest first; the rest behind; Google apart', async () => {
    const contents = await reader().contents('chrome', 'Default')
    expect(contents.signInsUnavailable).toBeUndefined()
    expect(contents.sites).toEqual([
      { host: 'github.com', lastVisit: data.now - HOUR, cookies: 4 },
      { host: 'example.org', lastVisit: data.now - 5 * HOUR, cookies: 2 },
      { host: 'app.posthog.com', lastVisit: data.now - 3 * DAY, cookies: 2 }
    ])
    expect(contents.more).toEqual([{ host: 'doubleclick.net', cookies: 1 }])
    expect(contents.google).toEqual(['accounts.google.com'])
    expect(contents.bookmarks).toBe(4)
    expect(contents.pages).toBe(5)
    expect(contents.extensions).toEqual([
      { id: data.ids.store, name: '1Password – Password Manager', fromStore: true },
      { id: data.ids.prefsStore, name: 'Dark Reader', fromStore: true },
      { id: data.ids.unpacked, name: 'My Tool', fromStore: false }
    ])
    expect(contents.profile.counts).toEqual({ sites: 3, bookmarks: 4, pages: 5, extensions: 2 })
    expect(contents.again).toBeUndefined()
  })

  it('Bring over again: marks what is already here and what is new since the last import', async () => {
    const since = data.now - 6 * HOUR
    const contents = await reader().contents('chrome', 'Default', {
      sites: ['github.com'],
      bookmarks: ['https://renshi.work/'],
      extensions: [data.ids.store],
      since
    })
    expect(contents.sites.map((s) => [s.host, s.already, s.fresh])).toEqual([
      ['github.com', true, undefined],
      ['example.org', undefined, true],
      ['app.posthog.com', undefined, undefined]
    ])
    expect(contents.extensions.find((e) => e.id === data.ids.store)?.already).toBe(true)
    expect(contents.again).toEqual({ since, bookmarks: 3, pages: 2, extensions: [{ id: data.ids.prefsStore, name: 'Dark Reader', fromStore: true }] })
  })

  it('on Windows, says sign-ins can’t come over', async () => {
    expect((await reader('windows').contents('chrome', 'Default')).signInsUnavailable).toBe('windows')
  })

  it('refuses a profile that isn’t one', async () => {
    await expect(reader().contents('chrome', '../Chrome')).rejects.toThrow(/has no profile/)
    await expect(reader().contents('chrome', 'Profile 9')).rejects.toThrow(/has no profile/)
    await expect(reader().contents('edge', 'Default')).rejects.toThrow(/isn’t installed/)
  })
})

describe('cookies', () => {
  it('decrypts the sites’ cookies as Electron sets them, skipping partitioned and expired ones, never Google’s', async () => {
    const before = snapshot(data.root)
    const read = await reader().cookies('chrome', 'Default', ['github.com', 'example.org', 'app.posthog.com', 'accounts.google.com', 'google.com'], {
      kind: 'key',
      v10: data.key
    })
    const byName = Object.fromEntries(read.cookies.map((c) => [c.name, c]))
    expect(Object.keys(byName).sort()).toEqual(['_octo', 'logged_in', 'ph_session', 'pref', 'user_session'])
    expect(byName.user_session).toEqual({
      url: 'https://github.com/',
      name: 'user_session',
      value: 'gh-session',
      path: '/',
      secure: true,
      httpOnly: true,
      expirationDate: (data.now + 30 * DAY) / 1000,
      sameSite: 'lax'
    })
    expect(byName.logged_in).toMatchObject({ value: 'yes', sameSite: 'strict' })
    expect(byName.logged_in.expirationDate).toBeUndefined()
    expect(byName._octo).toMatchObject({ url: 'https://github.com/', domain: '.github.com', value: 'GH1.1', sameSite: 'unspecified' })
    // SameSite=None without Secure: Chromium refuses to set it, so it comes as unspecified.
    expect(byName.pref).toMatchObject({ url: 'http://www.example.org/docs', path: '/docs', secure: false, sameSite: 'unspecified' })
    expect(byName.pref.domain).toBeUndefined()
    expect(read.partitioned).toEqual(['app.posthog.com'])
    expect(read.undecryptable).toEqual({ 'www.example.org': 1 })
    expect(JSON.stringify(read)).not.toMatch(/google/)
    // Nothing written in the browser's folder, and the copies are gone.
    expect(snapshot(data.root)).toEqual(before)
    expect(readdirSync(tmp)).toEqual([])
  })

  it('reads Linux’s v10 ("peanuts") and a database before meta version 24', async () => {
    data = writeTestUserData(join(base, 'Linux'), { password: 'peanuts', iterations: 1, metaVersion: 23 })
    const linux = reader('linux')
    const key = await linux.cookieKey('chrome')
    expect(key.kind).toBe('key')
    if (key.kind !== 'key') return
    const read = await linux.cookies('chrome', 'Default', ['github.com'], key)
    expect(read.cookies.map((c) => c.value).sort()).toEqual(['GH1.1', 'gh-session', 'yes'])
    expect(read.undecryptable).toEqual({})
  })
})

describe('bookmarks, visits, extensions', () => {
  it('flattens bookmarks with their folders, each address once', async () => {
    expect(await reader().bookmarks('chrome', 'Default')).toEqual([
      { name: 'Renshi', url: 'https://renshi.work/', folders: ['Bookmarks bar'] },
      { name: 'Acme', url: 'https://acme.test/', folders: ['Bookmarks bar', 'Work', 'Clients'] },
      { name: 'Example docs', url: 'https://www.example.org/docs', folders: ['Other bookmarks'] },
      { name: 'News', url: 'https://news.example/', folders: ['Bookmarks bar'] }
    ])
  })

  it('gives the http(s) pages since a time, oldest first, typed ones marked', async () => {
    const all = await reader().visits('chrome', 'Default', 0)
    expect(all.map((v) => [v.url, v.typed])).toEqual([
      ['https://github.com/', false],
      ['https://app.posthog.com/home', true],
      ['https://www.example.org/docs', false],
      ['https://accounts.google.com/', false],
      ['https://www.example.org/landing', false],
      ['https://github.com/renshi-work/renshi', true]
    ])
    expect(all.at(-1)).toEqual({ url: 'https://github.com/renshi-work/renshi', title: 'renshi', at: data.now - HOUR, typed: true })
    expect(await reader().visits('chrome', 'Default', data.now - 90 * DAY)).toHaveLength(5)
    expect(readdirSync(tmp)).toEqual([])
  })

  it('lists the person’s extensions with their names and versions', async () => {
    expect(await reader().extensions('chrome', 'Default')).toEqual([
      { id: data.ids.store, name: '1Password – Password Manager', version: '8.10.0', fromStore: true },
      { id: data.ids.prefsStore, name: 'Dark Reader', version: '4.9.1', fromStore: true },
      { id: data.ids.unpacked, name: 'My Tool', version: '0.1.0', fromStore: false }
    ])
  })
})
