import type { Bookmark, HistoryPage } from '../shared'

/**
 * The address bar's suggestions: what Enter does first, then the browser's bookmarks, the project's environments and the
 * browser's history (this project's pages first), six rows at most, one per page. Filtered in the window on every
 * key: the pages are fetched once when the field takes the focus.
 */

export const MAX_SUGGESTIONS = 6

export type Suggestion =
  /** Enter goes to this address (the completion, or what was typed). */
  | { kind: 'go'; url: string; title?: string }
  /** Enter searches these words (no address in them). */
  | { kind: 'search'; text: string }
  | { kind: 'bookmark'; url: string; title: string }
  | { kind: 'environment'; url: string; title: string; tag: string }
  | { kind: 'history'; url: string; title: string; agent: boolean }

export interface SuggestionSources {
  bookmarks: Bookmark[]
  /** The project's environments with a URL, the session's own first. */
  environments: { name: string; url: string }[]
  pages: HistoryPage[]
}

/** The inline completion: the field shows `text`, Enter opens `url`. */
export interface Completion {
  text: string
  url: string
}

/** An address as the list shows it and the completion matches it: no scheme, no "www.". */
export function displayUrl(url: string): string {
  return url.replace(/^[a-z][a-z0-9+.-]*:\/\//i, '').replace(/^www\./i, '')
}

/** Two addresses of one page (fragment and trailing slash aside). */
export function pageKey(url: string): string {
  return url
    .replace(/#.*$/, '')
    .replace(/\/$/, '')
    .replace(/^https?:\/\/(www\.)?/i, '')
    .toLowerCase()
}

/** Typed text that reads as an address (else Enter searches it), as the main process decides (normalizeUrl). */
export function looksLikeAddress(text: string): boolean {
  const t = text.trim()
  if (!t || /\s/.test(t)) return /^[a-z][a-z0-9+.-]*:\/\//i.test(t)
  return /^[a-z][a-z0-9+.-]*:\/\//i.test(t) || t.startsWith('about:') || /^(localhost|127\.0\.0\.1|\[::1\]|0\.0\.0\.0)(:\d+)?(\/|$)/i.test(t) || /^[^\s/]+\.[^\s/]+/.test(t)
}

const DAY = 24 * 60 * 60 * 1000

/** How much a page counts: visits, typed ones more, the agent's less, recent ones more. */
function frecency(page: HistoryPage, now: number): number {
  const days = (now - page.lastVisit) / DAY
  const recency = days < 1 ? 4 : days < 7 ? 2 : days < 30 ? 1 : 0.5
  return (page.visits + page.typed * 2) * recency * (page.agentOnly ? 0.3 : 1)
}

/** Whether the words are all in the title or the address; `prefix`: the address starts with the typed text. */
function match(query: string, words: string[], url: string, title: string): 'prefix' | 'words' | null {
  const shown = displayUrl(url).toLowerCase()
  if (shown.startsWith(query)) return 'prefix'
  const text = `${title} ${shown}`.toLowerCase()
  return words.every((w) => text.includes(w)) ? 'words' : null
}

/**
 * The address a candidate completes to: the site first ("atl" → "atlassian.com/"), the whole address once the typing
 * goes past the slash. Null when it does not start with what was typed.
 */
function completionFor(query: string, url: string): Completion | null {
  const shown = displayUrl(url)
  if (!shown.toLowerCase().startsWith(query)) return null
  const slash = shown.indexOf('/')
  if (slash === -1 || query.length <= slash) {
    const site = slash === -1 ? `${shown}/` : shown.slice(0, slash + 1)
    try {
      return { text: site, url: `${new URL(url).origin}/` }
    } catch {
      return null
    }
  }
  return { text: shown, url }
}

/**
 * The list for `input`, with the inline completion when `complete` (not after a deletion). An empty `input` (↓ in an
 * untouched field) lists environments, bookmarks and the most visited pages.
 */
export function suggest(input: string, sources: SuggestionSources, complete: boolean, now = Date.now()): { rows: Suggestion[]; completion: Completion | null } {
  const query = input.trim().toLowerCase()
  const seen = new Set<string>()
  const rows: Suggestion[] = []
  const add = (row: Suggestion) => {
    if (rows.length >= MAX_SUGGESTIONS) return
    if ('url' in row) {
      const key = pageKey(row.url)
      if (seen.has(key)) return
      seen.add(key)
    }
    rows.push(row)
  }
  const history = [...sources.pages].sort((a, b) => Number(b.here) - Number(a.here) || frecency(b, now) - frecency(a, now))

  if (!query) {
    for (const e of sources.environments) add({ kind: 'environment', url: e.url, title: e.name, tag: e.name })
    for (const b of sources.bookmarks) add({ kind: 'bookmark', url: b.url, title: b.name })
    for (const p of history) add({ kind: 'history', url: p.url, title: p.title, agent: p.agentOnly })
    return { rows, completion: null }
  }

  const words = query.split(/\s+/).filter(Boolean)
  const bookmarks = sources.bookmarks.flatMap((b) => {
    const m = match(query, words, b.url, b.name)
    return m ? [{ m, row: { kind: 'bookmark', url: b.url, title: b.name } as Suggestion & { url: string } }] : []
  })
  const environments = sources.environments.flatMap((e) => {
    const m = match(query, words, e.url, e.name)
    return m ? [{ m, row: { kind: 'environment', url: e.url, title: e.name, tag: e.name } as Suggestion & { url: string } }] : []
  })
  const pages = history.flatMap((p) => {
    const m = match(query, words, p.url, p.title)
    return m ? [{ m, row: { kind: 'history', url: p.url, title: p.title, agent: p.agentOnly } as Suggestion & { url: string } }] : []
  })
  const prefixFirst = <T extends { m: 'prefix' | 'words' }>(list: T[]) => [...list.filter((x) => x.m === 'prefix'), ...list.filter((x) => x.m === 'words')]
  const ordered = [...prefixFirst(bookmarks), ...prefixFirst(environments), ...prefixFirst(pages)]

  // The completion: the first address that starts with the typed letters (typed pages count, the order above decides).
  let completion: Completion | null = null
  if (complete && !/\s/.test(query)) {
    // A site the user typed counts before one they reached by a link, even when the link's page is visited more.
    const candidates = [...ordered].sort((a, b) => Number(b.m === 'prefix') - Number(a.m === 'prefix'))
    for (const { row } of candidates) {
      completion = completionFor(query, row.url)
      if (completion) break
    }
  }

  if (completion) {
    const target = ordered.find(({ row }) => pageKey(row.url) === pageKey(completion.url))
    add({ kind: 'go', url: completion.url, title: target?.row.kind === 'go' ? undefined : target && 'title' in target.row ? target.row.title : undefined })
  } else if (looksLikeAddress(input)) add({ kind: 'go', url: input.trim() })
  else add({ kind: 'search', text: input.trim() })

  for (const { row } of ordered) add(row)
  return { rows, completion }
}
