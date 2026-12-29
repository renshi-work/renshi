import { chromiumBrowserName, type ChromeBrowsers, type ChromeProfile, type ChromiumBrowser, type ImportExtensionInfo, type InstalledBrowser } from '../../shared'

const DAY = 24 * 60 * 60_000
const numbers = new Intl.NumberFormat('en')
const weekday = new Intl.DateTimeFormat('en', { weekday: 'long' })
const month = new Intl.DateTimeFormat('en', { month: 'long' })
const monthYear = new Intl.DateTimeFormat('en', { month: 'long', year: 'numeric' })
const dayMonth = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long' })
const andList = new Intl.ListFormat('en', { style: 'long', type: 'conjunction' })

/** "1,284". */
export const formatCount = (n: number): string => numbers.format(n)

/** "1 bookmark", "1,284 bookmarks" (`many`: an irregular plural). */
export const counted = (n: number, one: string, many = `${one}s`): string => `${formatCount(n)} ${n === 1 ? one : many}`

/** "25 December". */
export const formatDay = (at: number): string => dayMonth.format(at)

/** "a and b", "a, b and c". */
export const listWords = (items: string[]): string => andList.format(items)

/** "an Anouar browser", "a Work browser". */
export const browserOf = (identity: string): string => `${/^[aeiou]/i.test(identity) ? 'an' : 'a'} ${identity} browser`

/** Whole days between two instants as calendars count them (yesterday is 1 whatever the hour). */
function daysBetween(at: number, now: number): number {
  const a = new Date(at)
  const b = new Date(now)
  return Math.round((Date.UTC(b.getFullYear(), b.getMonth(), b.getDate()) - Date.UTC(a.getFullYear(), a.getMonth(), a.getDate())) / DAY)
}

/** A profile's last use, as Chrome's own picker words it: "Used today", "Used on Monday", "Used in October", "Never used". */
export function profileUsed(at: number | undefined, now = Date.now()): string {
  if (!at) return 'Never used'
  const days = daysBetween(at, now)
  if (days <= 0) return 'Used today'
  if (days === 1) return 'Used yesterday'
  if (days < 7) return `Used on ${weekday.format(at)}`
  if (days < 14) return 'Used last week'
  return new Date(at).getFullYear() === new Date(now).getFullYear() ? `Used in ${month.format(at)}` : `Used in ${monthYear.format(at)}`
}

/** A site's last visit in the list: "Today", "Yesterday", "Monday", "Last week", "20 December". */
export function visitWords(at: number | undefined, now = Date.now()): string {
  if (!at) return ''
  const days = daysBetween(at, now)
  if (days <= 0) return 'Today'
  if (days === 1) return 'Yesterday'
  if (days < 7) return weekday.format(at)
  if (days < 14) return 'Last week'
  return formatDay(at)
}

/** When an import ended, in a sentence: "just now", "12 minutes ago", "today", "yesterday", "3 days ago", "on 25 December". */
export function agoWords(at: number, now = Date.now()): string {
  const diff = now - at
  if (diff < 60_000) return 'just now'
  if (diff < 60 * 60_000) return `${counted(Math.round(diff / 60_000), 'minute')} ago`
  const days = daysBetween(at, now)
  if (days <= 0) return 'today'
  if (days === 1) return 'yesterday'
  if (days < 30) return `${days} days ago`
  return `on ${formatDay(at)}`
}

/** What a profile holds, on its row (2): "142 sites signed in · 1,284 bookmarks · 6 extensions"; "Nothing to bring over". */
export function profileCounts(profile: ChromeProfile): string {
  const { sites, bookmarks, pages, extensions } = profile.counts
  if (!sites && !bookmarks && !pages && !extensions) return 'Nothing to bring over'
  const parts = [sites ? `${counted(sites, 'site')} signed in` : 'No sign-ins']
  if (bookmarks) parts.push(counted(bookmarks, 'bookmark'))
  if (extensions) parts.push(counted(extensions, 'extension'))
  return parts.join(' · ')
}

/** A profile with nothing in it stays listed, greyed, and can't be picked (2d). */
export const profileEmpty = (profile: ChromeProfile): boolean => Object.values(profile.counts).every((n) => !n)

/** The installed browsers that have any profile (none: no button, no Chrome row, 1f); null while unknown or unreadable. */
export function installedBrowsers(found: ChromeBrowsers | null): InstalledBrowser[] | null {
  if (!found || 'error' in found) return null
  return found.browsers.filter((b) => b.profiles.length > 0)
}

/**
 * Whether the button shows (1f): not when the browsers were read and none has a profile; yes while they are unknown or
 * can't be read (the dialog then says why, 2c).
 */
export function offersImport(found: ChromeBrowsers | null): boolean {
  return !found || 'error' in found || found.browsers.some((b) => b.profiles.length > 0)
}

/** The button's words: "Import from Chrome…", "Import from Brave…" with one browser, "Import from a browser…" with several (1e). */
export function importLabel(found: ChromeBrowsers | null): string {
  const browsers = installedBrowsers(found)
  if (browsers && browsers.length > 1) return 'Import from a browser…'
  return `Import from ${chromiumBrowserName(browsers?.[0]?.browser ?? 'chrome')}…`
}

/** The profile to go straight to when there is nothing to pick (2: one browser with one profile), else null. */
export function onlyProfile(found: ChromeBrowsers | null): ChromeProfile | null {
  const browsers = installedBrowsers(found)
  if (browsers?.length !== 1) return null
  const [profile, ...others] = browsers[0].profiles
  return profile && !others.length && !profileEmpty(profile) ? profile : null
}

/** Whether `browsers()` still lists a profile (else 6d: it is gone from the browser). */
export function profileListed(found: ChromeBrowsers | null, browser: ChromiumBrowser, dir: string): boolean | null {
  const browsers = installedBrowsers(found)
  if (!browsers) return found && 'error' in found ? null : found ? false : null
  return browsers.some((b) => b.browser === browser && b.profiles.some((p) => p.dir === dir))
}

/** The profile as listed now (for its avatar on the Chrome row), if it still is. */
export function listedProfile(found: ChromeBrowsers | null, browser: ChromiumBrowser, dir: string): ChromeProfile | undefined {
  return installedBrowsers(found)
    ?.find((b) => b.browser === browser)
    ?.profiles.find((p) => p.dir === dir)
}

/** The extensions row's words (3): "6, added from the Chrome Web Store: 1Password, …. Their settings stay in Chrome." */
export function extensionsWords(extensions: ImportExtensionInfo[], browser: ChromiumBrowser): string {
  const name = chromiumBrowserName(browser)
  const store = extensions.filter((e) => e.fromStore)
  const folder = extensions.filter((e) => !e.fromStore)
  if (!store.length && !folder.length) return 'None.'
  const parts: string[] = []
  if (store.length) {
    parts.push(`${formatCount(store.length)}, added from the Chrome Web Store: ${listWords(store.map((e) => e.name))}. Their settings stay in ${name}.`)
    if (store.some((e) => /1password/i.test(e.name))) parts.push('1Password asks you to sign in again.')
  }
  if (folder.length) {
    parts.push(`${listWords(folder.map((e) => e.name))} ${folder.length === 1 ? 'isn’t' : 'aren’t'} from the Chrome Web Store: ${folder.length === 1 ? 'it' : 'they'} can’t come over.`)
  }
  return parts.join(' ')
}

/** Bring over again's extensions row (6b): "1 new: Grammarly, added from the Chrome Web Store."; "Nothing new.". */
export function newExtensionsWords(extensions: ImportExtensionInfo[]): string {
  const store = extensions.filter((e) => e.fromStore)
  if (!store.length) return 'Nothing new.'
  return `${formatCount(store.length)} new: ${listWords(store.map((e) => e.name))}, added from the Chrome Web Store.`
}
