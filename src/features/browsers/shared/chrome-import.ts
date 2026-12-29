/**
 * Import from Chrome (docs/architecture/chrome-import-plan.md): a Chromium browser's profile brought into a browser
 * identity, once, and again later ("Bring over again"): sign-ins (cookies) site by site, bookmarks, history and
 * extensions as a whole. What settings keep of it (`BrowserIdentity.fromChrome`), what the window is shown, and the
 * `chromeImport` contract (`window.api.chromeImport`). Plain types and pure helpers only: the preload imports this file.
 */
import { defineContract } from '../../../shared/ipc-contract'

/** The Chromium browsers Renshi reads. Chrome first; the others only when installed (1e, 2b). */
export type ChromiumBrowser = 'chrome' | 'brave' | 'edge' | 'arc' | 'vivaldi' | 'helium' | 'dia' | 'chromium'

/** Their names as the dialogs show them, in the profiles dialog's order (2b). */
export const CHROMIUM_BROWSERS: { id: ChromiumBrowser; name: string }[] = [
  { id: 'chrome', name: 'Chrome' },
  { id: 'brave', name: 'Brave' },
  { id: 'edge', name: 'Edge' },
  { id: 'arc', name: 'Arc' },
  { id: 'dia', name: 'Dia' },
  { id: 'vivaldi', name: 'Vivaldi' },
  { id: 'helium', name: 'Helium' },
  { id: 'chromium', name: 'Chromium' }
]

export function chromiumBrowserName(id: ChromiumBrowser): string {
  return CHROMIUM_BROWSERS.find((b) => b.id === id)?.name ?? 'Chrome'
}

/** One profile of an installed browser, as the profiles dialog lists it (2, 2b, 2d). */
export interface ChromeProfile {
  browser: ChromiumBrowser
  /** Its folder in the browser's user data ("Default", "Profile 1"): with `browser`, what names it. */
  dir: string
  /** Its name in the browser ("Anouar", "Work · renshi.work"). */
  name: string
  /** The Google account it is signed in to, if any. */
  email?: string
  /** The avatar's colour, as the browser draws it (a CSS colour), and its letter. */
  color?: string
  initial: string
  /** The Google account's picture, a data URL under 64 KB, when the browser keeps one. */
  picture?: string
  /** Epoch ms of its last use ("Used today"). */
  lastUsedAt?: number
  /** What it holds, counted without reading any secret: sites with a cookie and a visit, bookmarks, pages, extensions. */
  counts: { sites: number; bookmarks: number; pages: number; extensions: number }
}

/** An installed browser and its profiles, most recently used first. */
export interface InstalledBrowser {
  browser: ChromiumBrowser
  profiles: ChromeProfile[]
}

/** The profiles step's answer: the browsers found (none: no button, 1f), or why their folder can't be read (2c). */
export type ChromeBrowsers = { browsers: InstalledBrowser[] } | { error: string }

/** A site whose sign-ins can come over: a host the profile has cookies for (3, 3f, 3g). */
export interface ImportSite {
  /** "github.com", "app.posthog.com": the host visited (www. dropped), else the cookies' domain. */
  host: string
  /** Epoch ms of the last visit in the profile's history; unset: none (3g, "sites not in the history"). */
  lastVisit?: number
  /** Cookies the profile has for it (all of them, partitioned included). */
  cookies: number
  /** Bring over again (6b): the identity already has sign-ins for it (unticked by default; ticking replaces them). */
  already?: true
  /** Bring over again: new since the last import (ticked by default). */
  fresh?: true
}

/** An extension of the profile, as the dialog names it (3: "6, added from the Chrome Web Store: …"). */
export interface ImportExtensionInfo {
  id: string
  name: string
  /** Installed from the Chrome Web Store: it can come over (else it is named as not, 4c). */
  fromStore: boolean
  /** Bring over again: already on the identity. */
  already?: true
}

/** What the import dialog shows of a profile, read after it is picked (3a): counts and names, never a secret. */
export interface ChromeProfileContents {
  profile: ChromeProfile
  /** Sign-ins can't come over on this computer (Windows: the browser keeps them to itself, 3e). */
  signInsUnavailable?: 'windows'
  /** The sites with a visit in the history, by last visit, newest first. */
  sites: ImportSite[]
  /** The sites with a cookie and no visit in the history (3g: "Show more", unticked; most are trackers). */
  more: ImportSite[]
  /** Google's own hosts, left out and said (greyed at the end of the list): "google.com, mail.google.com, …". */
  google: string[]
  bookmarks: number
  /** History pages within the last 90 days (Renshi's history keeps 90 days). */
  pages: number
  extensions: ImportExtensionInfo[]
  /** Bring over again (6b): what is new since the last import into this identity. */
  again?: { since: number; bookmarks: number; pages: number; extensions: ImportExtensionInfo[] }
}

/** Where an import goes: a new identity (named in the dialog; given to `project` when started from a session, 1d), or one that exists. */
export type ImportInto = { kind: 'new'; name: string; project?: string } | { kind: 'identity'; id: string }

/** What the person picked in the import dialog (3). */
export interface ChromeImportRequest {
  browser: ChromiumBrowser
  profile: string
  into: ImportInto
  /** The hosts whose sign-ins come over (`ImportSite.host`); empty: none. */
  sites: string[]
  bookmarks: boolean
  history: boolean
  extensions: boolean
}

/** The four parts of an import, in the order they run. */
export type ImportPart = 'signIns' | 'bookmarks' | 'history' | 'extensions'

/** One part's state while it runs and as it ended (4, 4a–4e). */
export interface ImportPartState {
  state: 'waiting' | 'running' | 'done' | 'failed' | 'denied' | 'cancelled' | 'skipped'
  /** Brought over so far, and in all (sites for sign-ins, then bookmarks, pages, extensions). */
  done: number
  total: number
  /** `failed`: what went wrong, in the person's words ("Chrome’s history file couldn’t be read: Chrome may be updating it."). */
  error?: string
}

/** An import underway or just ended, per identity (the identity page's Chrome row, 4). */
export interface ChromeImportProgress {
  identity: string
  browser: ChromiumBrowser
  profile: { dir: string; name: string }
  running: boolean
  /** Only the parts asked for. */
  parts: Partial<Record<ImportPart, ImportPartState>>
}

/**
 * What an identity keeps of its last import from a browser (`BrowserIdentity.fromChrome`): the Chrome row's text (4,
 * 5, 6a, 6c, 6d) and the "Bring over again" frame. Main's alone to write (`identity.imported`).
 */
export interface ChromeImportRecord {
  browser: ChromiumBrowser
  profile: { dir: string; name: string; email?: string }
  /** Epoch ms the last import ended; `previousAt`: the one before (6c). */
  at: number
  previousAt?: number
  /** What came over in the last import. */
  counts: { signIns: number; bookmarks: number; pages: number; extensions: number }
  /** The hosts whose sign-ins came over, in every import so far (6b: "already here"). */
  sites: string[]
  /** What couldn't come over, each said on the row with the next step (4a–4e). */
  missed: {
    /** Hosts with partitioned cookies (CHIPS), which Electron can't set. */
    partitioned?: string[]
    /** Cookies that couldn't come over: not decrypted (a key that changed, Linux without its keyring) or refused by Electron; with the hosts whose every cookie was. */
    unreadable?: { cookies: number; hosts: string[] }
    /** Google's sign-ins were left out. */
    google?: true
    /** macOS: the Keychain was denied; Try again asks once more (4a). */
    keychain?: 'denied'
    /** Windows: no sign-ins can come over (4b). */
    windows?: true
    /** Extensions not on the Chrome Web Store (installed from a folder), by name (4c). */
    extensionsNotFromStore?: string[]
    /** A part that failed, with why (4e). */
    errors?: { part: ImportPart; message: string }[]
    /** Cancelled: the parts that didn't finish (4d). */
    cancelled?: ImportPart[]
  }
}

export interface ChromeImportCalls {
  /** The installed Chromium browsers and their profiles (2, 2a–2d). Reads no secret. */
  browsers(): Promise<ChromeBrowsers>
  /** A profile's contents for the import dialog (3a); `identity`: Bring over again into it, or the dialog's "Into" (6b, 3c). */
  contents(browser: ChromiumBrowser, profile: string, identity?: string): Promise<ChromeProfileContents>
  /** Starts an import; the identity it goes into (made now when new). The dialog closes and the identity page opens (4). */
  start(request: ChromeImportRequest): Promise<{ identity: string }>
  cancel(identity: string): Promise<void>
  /** Try again: the sign-ins after macOS's Keychain was denied (4a), or a part that failed (4e). */
  retry(identity: string, part: ImportPart): Promise<void>
  /** The imports underway or ended this launch (a window opened again reads them). */
  progress(): Promise<ChromeImportProgress[]>
}

export interface ChromeImportEvents {
  progress: { progress: ChromeImportProgress }
}

export const chromeImportContract = defineContract<ChromeImportCalls, ChromeImportEvents>('chromeImport', {
  calls: { browsers: 'invoke', contents: 'invoke', start: 'invoke', cancel: 'invoke', retry: 'invoke', progress: 'invoke' },
  events: { progress: true }
})

/** Google's hosts, whose sign-ins are tied to the browser that made them (DBSC) and stop working elsewhere: left out. */
export function isGoogleHost(host: string): boolean {
  const h = host.replace(/^\./, '').toLowerCase()
  return /(^|\.)(google\.[a-z.]+|youtube\.com|gmail\.com|googleusercontent\.com|googleapis\.com|gstatic\.com|withgoogle\.com|googlevideo\.com|ytimg\.com)$/.test(h)
}
