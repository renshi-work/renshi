import { randomUUID } from 'node:crypto'
import { PRIVATE_BOOKMARKS, bookmarksOf, type Bookmark, type BookmarkOwner } from '../../shared'
import type { BrowserSettings as Settings } from './types'

/**
 * Bookmarks: name, plain address and what the page is, in the bar's order. An identity keeps its own
 * (`BrowserIdentity.bookmarks`) and every Private browser shares one set (`Settings.privateBookmarks`), in every project.
 */

function own(settings: Settings, owner: BookmarkOwner): Bookmark[] {
  if (owner !== PRIVATE_BOOKMARKS && !settings.browserIdentities.some((i) => i.id === owner)) throw new Error('That browser identity no longer exists.')
  return bookmarksOf(settings, owner)
}

function withBookmarks(settings: Settings, owner: BookmarkOwner, list: Bookmark[]): Partial<Settings> {
  const bookmarks = list.length ? list : undefined
  if (owner === PRIVATE_BOOKMARKS) return { privateBookmarks: bookmarks }
  return { browserIdentities: settings.browserIdentities.map((i) => (i.id === owner ? { ...i, bookmarks } : i)) }
}

/** An address as it is saved: trimmed, with a scheme, never a user name or password in it. `what` names it in errors. */
export function checkBookmarkUrl(input: string, what: 'bookmark' | 'view' = 'bookmark'): string {
  const raw = input.trim()
  if (!raw) throw new Error(`Give the ${what} an address.`)
  // "localhost:3000/…" is a host and port, not a scheme: only "x://" or a scheme known not to take a host counts.
  const hasScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(raw) || /^(about|blob|chrome|data|file|javascript|mailto):/i.test(raw)
  const withScheme = hasScheme ? raw :/^(localhost|127\.|\[::1\]|0\.0\.0\.0)/i.test(raw) ? `http://${raw}` : `https://${raw}`
  let url: URL
  try {
    url = new URL(withScheme)
  } catch {
    throw new Error(`"${raw}" is not an address.`)
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new Error(`A ${what} opens an http or https address.`)
  url.username = ''
  url.password = ''
  return url.toString()
}

const cleanName = (name: string) => name.replace(/\s+/g, ' ').trim().slice(0, 80)

/**
 * Adds a bookmark (no id, or one the owner does not have) or changes the fields given. Without an id, a bookmark of
 * the same name is the one changed, so the agent can edit one by name.
 */
export function setBookmark(settings: Settings, owner: BookmarkOwner, input: Partial<Bookmark>): Partial<Settings> {
  const list = own(settings, owner)
  const name = input.name !== undefined ? cleanName(input.name) : undefined
  const existing = input.id ? list.find((b) => b.id === input.id) : name ? list.find((b) => b.name.toLowerCase() === name.toLowerCase()) : undefined
  if (input.name !== undefined && !name) throw new Error('Give the bookmark a name.')
  const url = input.url !== undefined ? checkBookmarkUrl(input.url) : undefined
  if (!existing) {
    if (!url) throw new Error('Give the bookmark an address.')
    const description = input.description?.trim()
    const bookmark: Bookmark = { id: input.id || randomUUID(), name: name || new URL(url).host, url, ...(description && { description }) }
    return withBookmarks(settings, owner, [...list, bookmark])
  }
  const next: Bookmark = { ...existing, ...(name && { name }), ...(url && { url }) }
  if (input.description !== undefined) {
    const description = input.description.trim()
    if (description) next.description = description
    else delete next.description
  }
  return withBookmarks(settings, owner, list.map((b) => (b === existing ? next : b)))
}

export function removeBookmark(settings: Settings, owner: BookmarkOwner, id: string): Partial<Settings> {
  const list = own(settings, owner)
  if (!list.some((b) => b.id === id)) throw new Error('That bookmark no longer exists.')
  return withBookmarks(settings, owner, list.filter((b) => b.id !== id))
}

export function moveBookmark(settings: Settings, owner: BookmarkOwner, id: string, target: string, side: 'before' | 'after'): Partial<Settings> {
  const list = own(settings, owner)
  const moved = list.find((b) => b.id === id)
  if (!moved || id === target || !list.some((b) => b.id === target)) return {}
  const rest = list.filter((b) => b.id !== id)
  const at = rest.findIndex((b) => b.id === target) + (side === 'after' ? 1 : 0)
  return withBookmarks(settings, owner, [...rest.slice(0, at), moved, ...rest.slice(at)])
}

/** A bookmark brought over from another browser (Import from Chrome): its folders already worded as the description. */
export interface MergedBookmark {
  name: string
  url: string
  description?: string
}

/**
 * Import from Chrome: bookmarks added to an identity's, last, never removing or changing one: an address already
 * there (or twice in the list) is skipped, one that is not an http(s) address too (`checkBookmarkUrl`). Main's alone
 * (`bookmark.import`, `MAIN_ONLY_EXTENSION_ACTIONS`).
 */
export function mergeBookmarks(settings: Settings, identity: string, incoming: MergedBookmark[]): Partial<Settings> {
  if (!settings.browserIdentities.some((i) => i.id === identity)) throw new Error('That browser identity no longer exists.')
  const list = bookmarksOf(settings, identity)
  const seen = new Set(list.map((b) => b.url))
  const added: Bookmark[] = []
  for (const item of incoming) {
    let url: string
    try {
      url = checkBookmarkUrl(item.url)
    } catch {
      continue
    }
    if (seen.has(url)) continue
    seen.add(url)
    const description = item.description?.replace(/\s+/g, ' ').trim()
    added.push({ id: randomUUID(), name: cleanName(item.name) || new URL(url).host, url, ...(description && { description }) })
  }
  if (!added.length) return {}
  return withBookmarks(settings, identity, [...list, ...added])
}
