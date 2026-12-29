import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { deriveCookieKey, encryptCookie, MAC_ITERATIONS, toChromeTime } from './crypto'
import { TEST_PASSWORD_FILE } from './options'

/**
 * Writes a fake Chromium user data folder, for the tests and for a try run (`RENSHI_CHROME_ROOT`: read as Chrome, its
 * password in `Renshi Test Password`). Never used by the app itself. Two profiles: "Default" ("Anouar", signed in,
 * used a minute ago) holds everything below; "Profile 1" ("Work") one bookmark.
 *
 * Default's cookies (`v10`, the password's key): github.com (host-only `user_session`, session `logged_in`, an expired
 * `old`), .github.com (`_octo`), www.example.org (`pref`, and `broken` under another key), app.posthog.com (`ph_session`
 * and a partitioned `__Host-chip`), .google.com and accounts.google.com, .doubleclick.net (never visited). History: 5
 * pages within 90 days (a typed one, a bookmark's, a redirect's end), one older, a frame, chrome:// and file:// ones.
 * Bookmarks: 4 http(s) in nested folders and a second file, a bookmarklet. Extensions: two from the store (one named
 * with `__MSG_`), one unpacked, and a component, a theme, a turned-off and a default one, all left out.
 */

export interface TestUserData {
  root: string
  password: string
  /** The AES key the cookies were encrypted with (what `cookieKey` gives for `password`). */
  key: Buffer
  now: number
  ids: { store: string; prefsStore: string; unpacked: string; component: string; theme: string; turnedOff: string; byDefault: string }
}

export interface TestUserDataOptions {
  now?: number
  password?: string
  /** PBKDF2 iterations of the key: 1003 (macOS, default) or 1 (Linux, with "peanuts"). */
  iterations?: number
  /** The cookie database's meta version: from 24 values start with SHA-256(host_key). */
  metaVersion?: number
}

const HOUR = 60 * 60_000
const DAY = 24 * HOUR
const STORE_UPDATE = 'https://clients2.google.com/service/update2/crx'
/** Transition bits: chain start and end, a server redirect. As Chromium stores them, signed 32-bit. */
const CHAIN = 0x30000000
const REDIRECT_END = 0xa0000000 | 0

export function writeTestUserData(root: string, options: TestUserDataOptions = {}): TestUserData {
  const now = options.now ?? Date.UTC(2026, 11, 29, 12)
  const password = options.password ?? 'renshi-test-password'
  const version = options.metaVersion ?? 24
  const key = deriveCookieKey(password, options.iterations ?? MAC_ITERATIONS)
  const ids = {
    store: 'aeblfdkhhhdcdjpifhhbdiojplfjncoa',
    prefsStore: 'eimadpbcbfnmbkopoojfekhnkhdbieeh',
    unpacked: 'abcdefghijklmnopabcdefghijklmnop',
    component: 'mhjfbmdgcfjbbpaeojofohoefgiehjai',
    theme: 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb',
    turnedOff: 'cccccccccccccccccccccccccccccccc',
    byDefault: 'dddddddddddddddddddddddddddddddd'
  }
  const def = join(root, 'Default')
  const work = join(root, 'Profile 1')
  mkdirSync(def, { recursive: true })
  mkdirSync(work, { recursive: true })
  writeFileSync(join(root, TEST_PASSWORD_FILE), password)
  json(join(root, 'Local State'), {
    profile: {
      info_cache: {
        Default: {
          name: 'Anouar',
          user_name: 'anouar@example.com',
          active_time: (now - 60_000) / 1000,
          profile_highlight_color: -2890755,
          gaia_picture_file_name: 'Google Profile Picture.png'
        },
        'Profile 1': { name: 'Work', active_time: (now - DAY) / 1000, default_avatar_fill_color: -16033840 },
        'Profile 9': { name: 'Gone', active_time: now / 1000 }
      }
    }
  })
  writeFileSync(join(def, 'Google Profile Picture.png'), Buffer.from('89504e470d0a1a0a', 'hex'))

  writeCookies(join(def, 'Cookies'), version, key, now)
  writeHistory(join(def, 'History'), now)
  json(join(def, 'Bookmarks'), {
    roots: {
      bookmark_bar: folder('Bookmarks bar', [
        url('Renshi', 'https://renshi.work/'),
        folder('Work', [folder('Clients', [url('Acme', 'https://acme.test/')])]),
        url('Bookmarklet', 'javascript:void(0)')
      ]),
      other: folder('Other bookmarks', [url('Example docs', 'https://www.example.org/docs')]),
      synced: folder('Mobile bookmarks', [])
    }
  })
  json(join(def, 'AccountBookmarks'), {
    roots: { bookmark_bar: folder('Bookmarks bar', [url('Renshi', 'https://renshi.work/'), url('News', 'https://news.example/')]) }
  })
  writeExtensions(root, def, ids)

  json(join(work, 'Preferences'), {})
  json(join(work, 'Bookmarks'), { roots: { bookmark_bar: folder('Bookmarks bar', [url('Intranet', 'https://intranet.example/')]) } })
  return { root, password, key, now, ids }
}

function json(file: string, value: unknown): void {
  writeFileSync(file, JSON.stringify(value, null, 2))
}
const url = (name: string, address: string) => ({ type: 'url', name, url: address })
const folder = (name: string, children: unknown[]) => ({ type: 'folder', name, children })

function writeCookies(file: string, version: number, key: Buffer, now: number): void {
  const db = new DatabaseSync(file)
  db.exec(`create table meta(key LONGVARCHAR NOT NULL UNIQUE PRIMARY KEY, value LONGVARCHAR);
    create table cookies(creation_utc INTEGER NOT NULL,host_key TEXT NOT NULL,top_frame_site_key TEXT NOT NULL,name TEXT NOT NULL,
      value TEXT NOT NULL,encrypted_value BLOB NOT NULL,path TEXT NOT NULL,expires_utc INTEGER NOT NULL,is_secure INTEGER NOT NULL,
      is_httponly INTEGER NOT NULL,last_access_utc INTEGER NOT NULL,has_expires INTEGER NOT NULL,is_persistent INTEGER NOT NULL,
      priority INTEGER NOT NULL,samesite INTEGER NOT NULL,source_scheme INTEGER NOT NULL,source_port INTEGER NOT NULL,
      last_update_utc INTEGER NOT NULL,source_type INTEGER NOT NULL,has_cross_site_ancestor INTEGER NOT NULL)`)
  db.prepare("insert into meta values ('version', ?), ('last_compatible_version', ?)").run(String(version), String(version))
  const other = deriveCookieKey('another-password', MAC_ITERATIONS)
  const insert = db.prepare(`insert into cookies values (?, ?, ?, ?, '', ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, 2, 443, ?, 0, 0)`)
  const at = toChromeTime(now - DAY)
  const add = (host: string, name: string, value: string, c: { path?: string; expires?: number; secure?: boolean; httpOnly?: boolean; sameSite?: number; partition?: string; key?: Buffer } = {}) => {
    const expires = c.expires === undefined ? toChromeTime(now + 30 * DAY) : c.expires === 0 ? 0n : toChromeTime(c.expires)
    const persistent = expires === 0n ? 0 : 1
    insert.run(at, host, c.partition ?? '', name, encryptCookie(value, host, version, c.key ?? key), c.path ?? '/', expires, (c.secure ?? true) ? 1 : 0,
      c.httpOnly ? 1 : 0, at, persistent, persistent, c.sameSite ?? -1, at)
  }
  add('github.com', 'user_session', 'gh-session', { httpOnly: true, sameSite: 1 })
  add('github.com', 'logged_in', 'yes', { expires: 0, sameSite: 2 })
  add('github.com', 'old', 'gone', { expires: now - DAY })
  add('.github.com', '_octo', 'GH1.1', { expires: now + 365 * DAY })
  add('www.example.org', 'pref', 'dark', { path: '/docs', secure: false, sameSite: 0 })
  add('www.example.org', 'broken', 'unreadable', { key: other })
  add('app.posthog.com', 'ph_session', 'ph1', { sameSite: 1 })
  add('app.posthog.com', '__Host-chip', 'chip', { partition: 'https://github.com' })
  add('.google.com', 'SID', 'google-secret')
  add('accounts.google.com', 'LSID', 'google-secret-2', { httpOnly: true })
  add('.doubleclick.net', 'IDE', 'ad')
  db.close()
}

function writeHistory(file: string, now: number): void {
  const db = new DatabaseSync(file)
  db.exec(`create table urls(id INTEGER PRIMARY KEY AUTOINCREMENT,url LONGVARCHAR,title LONGVARCHAR,visit_count INTEGER DEFAULT 0 NOT NULL,
      typed_count INTEGER DEFAULT 0 NOT NULL,last_visit_time INTEGER NOT NULL,hidden INTEGER DEFAULT 0 NOT NULL);
    create table visits(id INTEGER PRIMARY KEY AUTOINCREMENT,url INTEGER NOT NULL,visit_time INTEGER NOT NULL,from_visit INTEGER,
      external_referrer_url TEXT,transition INTEGER DEFAULT 0 NOT NULL,segment_id INTEGER,visit_duration INTEGER DEFAULT 0 NOT NULL)`)
  const addUrl = db.prepare('insert into urls (url, title, visit_count, last_visit_time, hidden) values (?, ?, 1, ?, ?)')
  const addVisit = db.prepare('insert into visits (url, visit_time, transition) values (?, ?, ?)')
  const page = (address: string, title: string, visits: [at: number, transition: number][], hidden = 0) => {
    const last = Math.max(...visits.map(([at]) => at))
    const id = addUrl.run(address, title, toChromeTime(last), hidden).lastInsertRowid
    for (const [at, transition] of visits) addVisit.run(id, toChromeTime(at), transition)
  }
  page('https://github.com/renshi-work/renshi', 'renshi', [[now - HOUR, CHAIN | 1]])
  page('https://github.com/', 'GitHub', [[now - 100 * DAY, CHAIN]])
  page('https://www.example.org/docs', 'Docs', [[now - 2 * DAY, CHAIN]])
  page('https://short.example/abc', '', [[now - 5 * HOUR, 0x10000000]])
  page('https://www.example.org/landing', 'Landing', [[now - 5 * HOUR, REDIRECT_END]])
  page('https://app.posthog.com/home', 'PostHog', [[now - 3 * DAY, CHAIN | 2]])
  page('https://accounts.google.com/', 'Google', [[now - DAY, CHAIN]])
  page('https://ads.example.net/frame', '', [[now - HOUR, CHAIN | 3]], 1)
  page('chrome://settings/', 'Settings', [[now - HOUR, CHAIN | 1]])
  page('file:///Users/anouar/a.html', 'a', [[now - HOUR, CHAIN | 1]])
  db.close()
}

function writeExtensions(root: string, profile: string, ids: TestUserData['ids']): void {
  const installed = join(profile, 'Extensions', ids.store, '8.10.0_0')
  mkdirSync(join(installed, '_locales', 'en'), { recursive: true })
  const storeManifest = { name: '__MSG_extName__', default_locale: 'en', version: '8.10.0', manifest_version: 3, update_url: STORE_UPDATE }
  json(join(installed, 'manifest.json'), storeManifest)
  json(join(installed, '_locales', 'en', 'messages.json'), { extName: { message: '1Password – Password Manager' } })
  const unpacked = join(root, 'Unpacked', 'my-tool')
  mkdirSync(unpacked, { recursive: true })
  json(join(unpacked, 'manifest.json'), { name: 'My Tool', version: '0.1.0', manifest_version: 3 })
  const store = (name: string, extra: Record<string, unknown> = {}) => ({
    location: 1,
    from_webstore: true,
    disable_reasons: [],
    path: `${ids.store}/8.10.0_0`,
    manifest: { name, version: '1.0', update_url: STORE_UPDATE },
    ...extra
  })
  json(join(profile, 'Secure Preferences'), {
    extensions: {
      settings: {
        [ids.store]: store('', { manifest: storeManifest }),
        [ids.unpacked]: { location: 4, from_webstore: false, path: unpacked },
        [ids.component]: { location: 5, from_webstore: false, path: '/Applications/Chrome/pdf', manifest: { name: 'Chrome PDF Viewer', version: '1' } },
        [ids.theme]: store('Ocean', { manifest: { name: 'Ocean', version: '1', theme: {}, update_url: STORE_UPDATE } }),
        [ids.turnedOff]: store('Turned off', { disable_reasons: [1] }),
        [ids.byDefault]: store('Docs offline', { location: 6, was_installed_by_default: true }),
        // A leftover entry with no location: ignored.
        ffffffffffffffffffffffffffffffff: { lastpingday: '1' }
      }
    }
  })
  json(join(profile, 'Preferences'), {
    extensions: {
      settings: {
        [ids.prefsStore]: { location: 1, from_webstore: false, path: `${ids.prefsStore}/4.9.1_0`, manifest: { name: 'Dark Reader', version: '4.9.1', update_url: STORE_UPDATE } }
      }
    }
  })
}
