/**
 * The seams of Import from Chrome (docs/architecture/chrome-import-plan.md). `read/` reads a Chromium browser's files
 * (`ChromeReader`, plain Node, tested on fixture profiles); `index.ts` runs an import (`ChromeImports`) on the host the
 * app gives (`ChromeImportHost`: settings, the identity's cookies, the history store, the extension installer).
 */
import type {
  ChromeImportProgress,
  ChromeProfileContents,
  ChromiumBrowser,
  InstalledBrowser
} from '../../shared'

/** A cookie as Electron's `cookies.set` takes it (`CookiesSetDetails`), decrypted. */
export interface ImportCookie {
  url: string
  name: string
  value: string
  /** Set only for a domain cookie (".github.com"); a host-only cookie leaves it out. */
  domain?: string
  path: string
  secure: boolean
  httpOnly: boolean
  /** Seconds since the UNIX epoch; unset: a session cookie. */
  expirationDate?: number
  sameSite: 'unspecified' | 'no_restriction' | 'lax' | 'strict'
}

/** The key Chrome's cookies are encrypted with on this computer, or why there is none. */
export type CookieKey =
  | { kind: 'key'; v10: Buffer; v11?: Buffer }
  /** macOS: the person chose Deny in the Keychain's dialog (4a). */
  | { kind: 'denied' }
  /** Windows (app-bound encryption), or no key found. */
  | { kind: 'unavailable'; reason: string }

/** What the cookies part read for the sites asked. */
export interface ReadCookies {
  cookies: ImportCookie[]
  /** Hosts with partitioned cookies (CHIPS), which Electron's cookies.set can't set: counted, named (4c). */
  partitioned: string[]
  /** Cookies whose value couldn't be decrypted (a key that changed), counted per `host_key` (".github.com"). */
  undecryptable: Record<string, number>
}

export interface ImportBookmark {
  name: string
  url: string
  /** Its folders in Chrome, outermost first ("Bookmarks bar", "Work"): flattened to rows here (5). */
  folders: string[]
}

export interface ImportVisitRow {
  url: string
  title: string
  /** Epoch ms. */
  at: number
  /** Typed in the address bar (Chrome's transition TYPED / a keyword). */
  typed: boolean
}

export interface ImportExtension {
  id: string
  name: string
  version: string
  fromStore: boolean
}

/** Reads a Chromium browser's profiles and files. Nothing here writes to the browser's folder; files are copied first. */
export interface ChromeReader {
  /** The installed browsers and their profiles, without reading any secret. Throws when a folder can't be read (2c). */
  browsers(): Promise<InstalledBrowser[]>
  /** The dialog's contents (3a). `known`: an identity's sign-in hosts and bookmark URLs, for Bring over again (6b). */
  contents(
    browser: ChromiumBrowser,
    dir: string,
    known?: { sites: string[]; bookmarks: string[]; extensions: string[]; since?: number }
  ): Promise<ChromeProfileContents>
  /** The key for this browser's cookies: on macOS, the Keychain's dialog shows here (4). */
  cookieKey(browser: ChromiumBrowser): Promise<CookieKey>
  /** The cookies of the hosts asked (a cookie belongs to a host it would be sent to), decrypted with `key`. Google's are never read. */
  cookies(browser: ChromiumBrowser, dir: string, hosts: string[], key: Extract<CookieKey, { kind: 'key' }>): Promise<ReadCookies>
  bookmarks(browser: ChromiumBrowser, dir: string): Promise<ImportBookmark[]>
  /** Visits since `since` (epoch ms), http(s) only, oldest first. */
  visits(browser: ChromiumBrowser, dir: string, since: number): Promise<ImportVisitRow[]>
  extensions(browser: ChromiumBrowser, dir: string): Promise<ImportExtension[]>
}

/** The emitter the window hears progress on. */
export type ProgressListener = (progress: ChromeImportProgress) => void
