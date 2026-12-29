import { join } from 'node:path'
import type { ChromeProfile, ChromeProfileContents, ImportExtensionInfo } from '../../../shared'
import type { ChromeReader, ImportBookmark, ImportExtension } from '../types'
import { readBookmarks } from './bookmarks'
import { cookieCounts, cookiesFile } from './cookies'
import { readExtensions } from './extensions'
import { withCopies, withDb } from './files'
import { countPages, visitedHosts } from './history'
import { groupSites, type SiteGroups } from './sites'

/**
 * What a profile holds, counted without reading a secret (cookies by host only): the profiles dialog's counts and the
 * import dialog's contents (3a), with what is new since the last import for Bring over again (6b).
 */

/** Renshi's history keeps 90 days: the pages counted are those. */
export const HISTORY_DAYS = 90
const DAY_MS = 24 * 60 * 60_000

export type Known = NonNullable<Parameters<ChromeReader['contents']>[2]>

export interface ProfileParts {
  groups: SiteGroups
  /** Pages within `HISTORY_DAYS`; and since `againSince` when asked. */
  pages: number
  pagesSince?: number
  bookmarks: ImportBookmark[]
  extensions: ImportExtension[]
}

/** Reads a profile's parts; a database that can't be read counts as empty (the dialog still opens). */
export async function readParts(profile: string, tmp: string, now: number, againSince?: number): Promise<ProfileParts> {
  const from = now - HISTORY_DAYS * DAY_MS
  const [[cookies, history], bookmarks, extensions] = await Promise.all([
    withCopies(tmp, [cookiesFile(profile), join(profile, 'History')], ([c, h]) => [
      safely(() => (c ? withDb(c, cookieCounts) : new Map<string, number>()), new Map<string, number>()),
      safely(
        () =>
          h
            ? withDb(h, (db) => ({
                visited: visitedHosts(db),
                pages: countPages(db, from),
                pagesSince: againSince === undefined ? undefined : countPages(db, Math.max(from, againSince))
              }))
            : undefined,
        undefined
      )
    ] as const).catch(() => [new Map<string, number>(), undefined] as const),
    readBookmarks(profile),
    readExtensions(profile)
  ])
  return {
    groups: groupSites(history?.visited ?? new Map(), cookies),
    pages: history?.pages ?? 0,
    pagesSince: history?.pagesSince,
    bookmarks,
    extensions
  }
}

export function countsOf(parts: ProfileParts): ChromeProfile['counts'] {
  return {
    sites: parts.groups.sites.length,
    bookmarks: parts.bookmarks.length,
    pages: parts.pages,
    extensions: parts.extensions.filter((e) => e.fromStore).length
  }
}

export function contentsOf(profile: ChromeProfile, parts: ProfileParts, windows: boolean, known?: Known): ChromeProfileContents {
  const sites = new Set(known?.sites ?? [])
  const extensionIds = new Set(known?.extensions ?? [])
  const since = known?.since
  const mark = <T extends { host: string; lastVisit?: number }>(site: T): T => {
    if (!known) return site
    if (sites.has(site.host)) return { ...site, already: true }
    return since === undefined || (site.lastVisit ?? 0) > since ? { ...site, fresh: true } : site
  }
  const extensions: ImportExtensionInfo[] = parts.extensions.map((e) => ({
    id: e.id,
    name: e.name,
    fromStore: e.fromStore,
    ...(extensionIds.has(e.id) ? { already: true as const } : {})
  }))
  const contents: ChromeProfileContents = {
    profile,
    ...(windows ? { signInsUnavailable: 'windows' as const } : {}),
    sites: parts.groups.sites.map(mark),
    more: parts.groups.more.map(mark),
    google: parts.groups.google,
    bookmarks: parts.bookmarks.length,
    pages: parts.pages,
    extensions
  }
  if (known && since !== undefined) {
    const bookmarks = new Set(known.bookmarks)
    contents.again = {
      since,
      bookmarks: parts.bookmarks.filter((b) => !bookmarks.has(b.url)).length,
      pages: parts.pagesSince ?? 0,
      extensions: extensions.filter((e) => e.fromStore && !e.already)
    }
  }
  return contents
}

function safely<T>(read: () => T, fallback: T): T {
  try {
    return read()
  } catch {
    return fallback
  }
}
