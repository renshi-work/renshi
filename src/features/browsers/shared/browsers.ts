import type { Bookmark, BookmarkOwner, BrowserKind, BrowserState, SessionBrowser, SiteView } from './types'

/** The owner of every Private browser's bookmarks (an identity's are its id). */
export const PRIVATE_BOOKMARKS = 'private'

type BookmarkSettings = { privateBookmarks?: Bookmark[]; browserIdentities?: { id: string; bookmarks?: Bookmark[] }[] }

/** The bookmarks of an identity (its id) or of the Private browsers, in the bar's order. */
export function bookmarksOf(settings: BookmarkSettings, owner: BookmarkOwner): Bookmark[] {
  if (owner === PRIVATE_BOOKMARKS) return settings.privateBookmarks ?? []
  return settings.browserIdentities?.find((i) => i.id === owner)?.bookmarks ?? []
}

/** At most this many of one kind of browser's bookmarks reach the agent (its briefing, get_project_settings): an import can bring 1,000+. */
export const AGENT_BOOKMARKS = 50

/** The bookmarks the agent is shown, the first ones in the bar's order, and how many are left out. */
export function agentBookmarks(bookmarks: Bookmark[]): { shown: Bookmark[]; more: number } {
  return { shown: bookmarks.slice(0, AGENT_BOOKMARKS), more: Math.max(0, bookmarks.length - AGENT_BOOKMARKS) }
}

/** An address without its hash: a site view matches a page up to it. */
const withoutHash = (url: string) => url.replace(/#.*$/, '')

/** The project's site view of this page on this identity (same identity, same address up to its hash); none: undefined. */
export const siteViewOf = (views: readonly SiteView[] | undefined, identity: string | undefined, url: string): SiteView | undefined =>
  identity ? views?.find((v) => v.identity === identity && withoutHash(v.url) === withoutHash(url)) : undefined

/** The settings browser names read: the app's identities. */
type IdentityNames = { browserIdentities?: { id: string; name: string }[] }

/** The base name of a browser: "Private", or its identity's name ("Identity" when that identity is gone). */
export function browserBaseName(browser: Pick<SessionBrowser, 'kind' | 'identity' | 'legacyPartition'>, settings: IdentityNames): string {
  if (browser.kind !== 'identity') return 'Private'
  return settings.browserIdentities?.find((i) => i.id === browser.identity)?.name ?? 'Identity'
}

/**
 * How a browser is named in the chat's bar, captures and to the agent: the name it was given ("Checkout"), else its
 * kind and number ("Private", "Private 2", "Admin").
 */
export function browserName(browser: SessionBrowser, settings: IdentityNames): string {
  if (browser.name) return browser.name
  const base = browserBaseName(browser, settings)
  return browser.ordinal > 1 ? `${base} ${browser.ordinal}` : base
}

/**
 * Its label on its tab in the session bar: the name it was given, else what its page shows (its title, else its site),
 * else "New tab". With several pages, whose titles are in the row under it, its name (`browserName`).
 */
export const browserLabel = (browser: SessionBrowser, state: BrowserState | null | undefined, settings: IdentityNames): string =>
  browser.name || (state && state.tabs.length > 1 ? browserName(browser, settings) : (pageLabel(state) ?? 'New tab'))

/** The page a browser shows, in a few words: its title, else its host ("shop.example.com"); none for a blank page. */
export function pageLabel(state: BrowserState | null | undefined): string | undefined {
  const tab = state?.tabs.find((t) => t.id === state.activeTab)
  const url = tab?.url ?? state?.url ?? ''
  const title = (tab?.title ?? state?.title ?? '').replace(/\s+/g, ' ').trim()
  let host = ''
  try {
    const parsed = new URL(url)
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') host = parsed.host.replace(/^www\./, '')
  } catch {
    // Not a URL yet (blank or loading).
  }
  // Chromium titles an untitled page with its address.
  if (title && title !== url && !/^(about:blank|https?:\/\/)/.test(title)) return title
  return host || undefined
}

/** A browser's name as typed: spaces collapsed, at most 40 characters ('' : no name). Throws a readable message. */
export function cleanBrowserName(name: string): string {
  const clean = name.replace(/\s+/g, ' ').trim()
  if (clean.length > 40) throw new Error('Keep the name under 40 characters.')
  return clean
}

/** Browsers of the same kind count together; identity browsers per identity. */
export const sameKind = (a: Pick<SessionBrowser, 'kind' | 'identity'>, b: { kind: BrowserKind; identity?: string }) =>
  a.kind === b.kind && (a.kind !== 'identity' || a.identity === b.identity)

/** The lowest number no open browser of that kind uses (1 = no number shown). */
export function nextOrdinal(browsers: SessionBrowser[], kind: { kind: BrowserKind; identity?: string }): number {
  const taken = new Set(browsers.filter((b) => sameKind(b, kind)).map((b) => b.ordinal))
  let n = 1
  while (taken.has(n)) n++
  return n
}

/**
 * The Electron partition a browser's tabs share. Private: in memory (no `persist:`), its own, gone on close.
 * Identity: kept on disk, shared by every browser open on it in every session. Legacy: the chat's own.
 */
export function browserPartition(browser: Pick<SessionBrowser, 'id' | 'kind' | 'identity' | 'legacyPartition'>): string {
  if (browser.legacyPartition) return browser.legacyPartition
  if (browser.kind === 'identity' && browser.identity) return identityPartition(browser.identity)
  return `renshi-private-${browser.id}`
}

export const identityPartition = (identityId: string) => `persist:renshi-identity-${identityId}`
