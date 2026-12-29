import { randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import { appendFile, mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { isRecord, writeFileAtomic } from '../../../../main/platform'
import { withoutUrlSecrets } from '../../../../shared/core/url-secrets'
import { historyFolderName, type HistoryDeletion, type HistoryPage, type HistoryVisit } from '../../shared'
import { errorMessage } from '../../../../shared/core/errors'

/**
 * Where the browsers went, kept by the app (Chromium keeps no history for Electron): one history per identity, read
 * through the project it happened in, and one for Private browsers, read per project only.
 *
 * userData/browser-history/<identity id | private>/
 *   visits.jsonl  one visit per line; `{ id, title }` lines retitle a visit (a page names itself after it loads)
 *   favicons.json one icon per site (origin → data URL), as the page gave it
 *
 * Kept 90 days (older visits go at load, and once a day while the app runs). Addresses are kept without their
 * credentials (`historyUrl`). Nothing here reaches the agent, settings.json or the network.
 *
 * A history is read off the main thread's way (`ensureLoaded`, one promise per key, warmed when a browser opens): a
 * visit recorded meanwhile gets its id at once and lands once the load is done, in the order the calls came.
 */

/** Private browsers' visits, read per project; any other key is an identity id. */
export const PRIVATE_HISTORY = 'private'

const DAY_MS = 24 * 60 * 60 * 1000
const RETENTION_MS = 90 * DAY_MS
/** Pages handed to the address bar at once: plenty for suggestions, small enough to filter on every key. */
const MAX_PAGES = 4000
/** Visits History shows at once (scrolling further asks again with a wider limit). */
const MAX_VISITS = 1500

/** Where the histories live (`<userData>/browser-history`), set once at launch by main (`setHistoryRoot`). */
let historyRoot: string | null = null

/** Sets the folder the histories live in (main: `<userData>/browser-history`; tests: a temporary folder). Drops what was loaded. */
export function setHistoryRoot(dir: string) {
  historyRoot = dir
  stores.clear()
}

/** Starts reading a history before it is needed (a browser opened on it), so the address bar finds it loaded. */
export function warmHistory(key: string) {
  if (historyRoot) void ensureLoaded(key)
}

const root = () => {
  if (!historyRoot) throw new Error('The browser history has no folder yet (setHistoryRoot).')
  return historyRoot
}
const folder = (key: string) => join(root(), historyFolderName(key))

type Line = HistoryVisit | { id: string; title: string }

interface Store {
  key: string
  visits: HistoryVisit[]
  favicons: Record<string, string>
  /** Writes in order: appends, rewrites and favicons never overlap. */
  queue: Promise<void>
  faviconTimer: NodeJS.Timeout | null
  /** When the old visits were last dropped. */
  prunedAt: number
}

const stores = new Map<string, Promise<Store>>()
const listeners = new Set<() => void>()
let notifyTimer: NodeJS.Timeout | null = null

/** History changed (a History view on screen reads it again); bursts of visits make one call. */
export function onHistoryChange(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

/** Resolves once every write asked so far is on disk. */
export async function historyWritten(): Promise<void> {
  const loaded = await Promise.all(stores.values())
  // A write chained on a load (a visit recorded while it loaded) is in the queue once every load is through.
  await Promise.resolve()
  await Promise.all(loaded.map((s) => s.queue))
}

function changed() {
  notifyTimer ??= setTimeout(() => {
    notifyTimer = null
    for (const l of listeners) l()
  }, 300)
}

/** The history of `key`, read once (asynchronously); every call for it chains on the same promise, so order holds. */
function ensureLoaded(key: string): Promise<Store> {
  let store = stores.get(key)
  if (!store) {
    root()
    store = load(key)
    stores.set(key, store)
  }
  return store
}

/** Runs `change` once the history is loaded, after whatever was asked before it. */
function withStore(key: string, change: (store: Store) => void) {
  void ensureLoaded(key)
    .then(change)
    .catch((err: unknown) => console.warn('Browser history:', errorMessage(err)))
}

async function load(key: string): Promise<Store> {
  const dir = folder(key)
  const visits: HistoryVisit[] = []
  let compact = false
  try {
    const byId = new Map<string, HistoryVisit>()
    for (const raw of (await readFile(join(dir, 'visits.jsonl'), 'utf8')).split('\n')) {
      if (!raw.trim()) continue
      try {
        const line = JSON.parse(raw) as Line
        if ('url' in line) {
          // A history written before addresses lost their credentials: cleaned at this compaction.
          const url = withoutUrlSecrets(line.url)
          if (url !== line.url) {
            line.url = url
            compact = true
          }
          byId.set(line.id, line)
          visits.push(line)
        } else {
          const visit = byId.get(line.id)
          if (visit) visit.title = line.title
          compact = true
        }
      } catch {
        compact = true
      }
    }
  } catch {
    /* no history yet */
  }
  const favicons = await readFavicons(join(dir, 'favicons.json'))
  const now = Date.now()
  const kept = visits.filter((v) => v.at >= now - RETENTION_MS)
  if (kept.length !== visits.length) compact = true
  kept.sort((a, b) => a.at - b.at)
  const store: Store = { key, visits: kept, favicons, queue: Promise.resolve(), faviconTimer: null, prunedAt: now }
  if (compact) rewrite(store)
  return store
}

/** The icons file: a cache, so one that will not read is only logged and starts over empty. */
async function readFavicons(file: string): Promise<Record<string, string>> {
  let text: string
  try {
    text = await readFile(file, 'utf8')
  } catch {
    return {}
  }
  try {
    const value: unknown = JSON.parse(text)
    if (isRecord(value)) return value as Record<string, string>
  } catch {
    /* logged below */
  }
  console.warn(`Browser history: ${file} is not readable; its icons start over.`)
  return {}
}

function enqueue(store: Store, job: () => Promise<void>) {
  store.queue = store.queue.then(job).catch((err: unknown) => console.warn('Browser history not saved:', errorMessage(err)))
}

function rewrite(store: Store) {
  const dir = folder(store.key)
  const body = store.visits.map((v) => JSON.stringify(v)).join('\n') + (store.visits.length ? '\n' : '')
  enqueue(store, async () => {
    await mkdir(dir, { recursive: true })
    const tmp = join(dir, `visits.jsonl.${process.pid}.tmp`)
    await writeFile(tmp, body)
    await rename(tmp, join(dir, 'visits.jsonl'))
  })
}

function append(store: Store, line: Line) {
  const dir = folder(store.key)
  const text = JSON.stringify(line) + '\n'
  enqueue(store, async () => {
    await mkdir(dir, { recursive: true })
    await appendFile(join(dir, 'visits.jsonl'), text)
  })
}

/**
 * The address as it is kept: http(s) only, no user name or password, no credential parameter (`SECRET_URL_PARAMS`,
 * an OAuth callback's code) in it. Null for anything else.
 */
export function historyUrl(input: string): string | null {
  try {
    const url = new URL(input)
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return null
    url.username = ''
    url.password = ''
    return withoutUrlSecrets(url.toString())
  } catch {
    return null
  }
}

/** Two addresses of one page: the same but for the fragment and a trailing slash. */
export function samePage(a: string, b: string): boolean {
  const key = (u: string) => u.replace(/#.*$/, '').replace(/\/$/, '')
  return key(a) === key(b)
}

function origin(url: string): string | null {
  try {
    return new URL(url).origin
  } catch {
    return null
  }
}

/** Drops the visits past the retention, at most once a day (a launch does it at load). */
function prune(store: Store) {
  const now = Date.now()
  if (now - store.prunedAt < DAY_MS) return
  store.prunedAt = now
  const kept = store.visits.filter((v) => v.at >= now - RETENTION_MS)
  if (kept.length === store.visits.length) return
  store.visits = kept
  rewrite(store)
}

/** Records a visit; returns its id (to give it its title once the page has one), or null when not kept. */
export function recordVisit(key: string, visit: Omit<HistoryVisit, 'id' | 'at'>): string | null {
  const url = historyUrl(visit.url)
  if (!url) return null
  const entry: HistoryVisit = {
    id: randomUUID().slice(0, 13),
    at: Date.now(),
    url,
    title: visit.title.slice(0, 300),
    project: visit.project,
    ...(visit.agent && { agent: true }),
    ...(visit.typed && { typed: true })
  }
  withStore(key, (store) => {
    prune(store)
    store.visits.push(entry)
    append(store, entry)
    changed()
  })
  return entry.id
}

/**
 * Visits brought over from another browser (Import from Chrome) into an identity's history, in one write: no project
 * of their own (`imported`: shown in every project of the identity), cleaned like any address, those past the
 * retention and those already here (same address and time: an import run again) left out. How many visits were
 * added, and of how many pages.
 */
export async function importVisits(key: string, visits: Omit<HistoryVisit, 'id'>[]): Promise<{ visits: number; pages: number }> {
  if (key === PRIVATE_HISTORY) throw new Error('Private browsers keep no imported history.')
  const store = await ensureLoaded(key)
  const since = Date.now() - RETENTION_MS
  const seen = new Set(store.visits.map((v) => `${v.at} ${v.url}`))
  const added: HistoryVisit[] = []
  for (const visit of visits) {
    const url = historyUrl(visit.url)
    if (!url || !Number.isFinite(visit.at) || visit.at < since) continue
    const id = `${visit.at} ${url}`
    if (seen.has(id)) continue
    seen.add(id)
    added.push({
      id: randomUUID().slice(0, 13),
      at: visit.at,
      url,
      title: visit.title.slice(0, 300),
      project: '',
      ...(visit.typed && { typed: true }),
      ...(visit.imported && { imported: visit.imported })
    })
  }
  if (!added.length) return { visits: 0, pages: 0 }
  store.visits = [...store.visits, ...added].sort((a, b) => a.at - b.at)
  const dir = folder(store.key)
  const text = added.map((v) => JSON.stringify(v)).join('\n') + '\n'
  enqueue(store, async () => {
    await mkdir(dir, { recursive: true })
    await appendFile(join(dir, 'visits.jsonl'), text)
  })
  changed()
  return { visits: added.length, pages: new Set(added.map((v) => v.url.replace(/#.*$/, ''))).size }
}

/** The page named itself (its title arrives after the visit is recorded). */
export function retitleVisit(key: string, id: string, title: string) {
  const clean = title.slice(0, 300)
  withStore(key, (store) => {
    const visit = store.visits.findLast((v) => v.id === id)
    if (!visit || visit.title === clean) return
    visit.title = clean
    append(store, { id, title: clean })
    changed()
  })
}

/** The site's icon (a data URL the tab already fetched), kept once per site. */
export function setFavicon(key: string, pageUrl: string, dataUrl: string) {
  const site = origin(pageUrl)
  if (!site || !historyUrl(pageUrl)) return
  withStore(key, (store) => {
    if (store.favicons[site] === dataUrl) return
    store.favicons[site] = dataUrl
    store.faviconTimer ??= setTimeout(() => {
      store.faviconTimer = null
      const dir = folder(store.key)
      const body = JSON.stringify(store.favicons)
      enqueue(store, async () => {
        writeFileAtomic(join(dir, 'favicons.json'), body)
      })
    }, 2000)
  })
}

/** The icons of the sites these addresses are on. */
function faviconsFor(store: Store, urls: Iterable<string>): Record<string, string> {
  const out: Record<string, string> = {}
  for (const url of urls) {
    const site = origin(url)
    if (site && store.favicons[site]) out[site] = store.favicons[site]
  }
  return out
}

/**
 * Pages for the address bar and the new-tab page: every visit of a page together, those of `project` marked `here`.
 * A Private history is only ever read in its project. Most recent first.
 */
export async function historyPages(key: string, project: string): Promise<{ pages: HistoryPage[]; favicons: Record<string, string> }> {
  const store = await ensureLoaded(key)
  const pages = new Map<string, HistoryPage>()
  for (let i = store.visits.length - 1; i >= 0; i--) {
    const v = store.visits[i]
    // An imported visit has no project: it is here in every project of the identity.
    const here = v.project === project || (!!v.imported && key !== PRIVATE_HISTORY)
    if (key === PRIVATE_HISTORY && !here) continue
    const id = v.url.replace(/#.*$/, '')
    const page = pages.get(id)
    if (!page) {
      if (pages.size >= MAX_PAGES) continue
      pages.set(id, { url: v.url, title: v.title, visits: 1, typed: v.typed ? 1 : 0, lastVisit: v.at, here, agentOnly: !!v.agent })
      continue
    }
    page.visits++
    if (v.typed) page.typed++
    if (here) page.here = true
    if (!v.agent) page.agentOnly = false
    if (!page.title && v.title) page.title = v.title
  }
  const list = [...pages.values()]
  return { pages: list, favicons: faviconsFor(store, list.map((p) => p.url)) }
}

const inScope = (key: string, v: HistoryVisit, project: string, all: boolean) =>
  (key !== PRIVATE_HISTORY && (all || !!v.imported)) || v.project === project

/** Visits newest first, in the project (or every project of an identity), whose title or address holds every word of `query`. */
export async function historyVisits(
  key: string,
  project: string,
  all: boolean,
  query: string
): Promise<{ visits: HistoryVisit[]; favicons: Record<string, string>; more: boolean }> {
  const store = await ensureLoaded(key)
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  const visits: HistoryVisit[] = []
  let more = false
  for (let i = store.visits.length - 1; i >= 0; i--) {
    const v = store.visits[i]
    if (!inScope(key, v, project, all)) continue
    if (words.length) {
      const text = `${v.title} ${v.url}`.toLowerCase()
      if (!words.every((w) => text.includes(w))) continue
    }
    if (visits.length >= MAX_VISITS) {
      more = true
      break
    }
    visits.push(v)
  }
  return { visits, favicons: faviconsFor(store, visits.map((v) => v.url)), more }
}

/** Deletes visits within the scope shown. */
export async function deleteHistory(key: string, project: string, all: boolean, deletion: HistoryDeletion): Promise<void> {
  const store = await ensureLoaded(key)
  const ids = 'ids' in deletion ? new Set(deletion.ids) : null
  const gone = (v: HistoryVisit) => {
    if (!inScope(key, v, project, all)) return false
    if (ids) return ids.has(v.id)
    if ('url' in deletion) return samePage(v.url, deletion.url)
    if ('from' in deletion) return v.at >= deletion.from && v.at < deletion.to
    return true
  }
  const before = store.visits.length
  store.visits = store.visits.filter((v) => !gone(v))
  if (store.visits.length === before) return
  rewrite(store)
  changed()
}

/** How many pages an identity's history holds (every project). */
export async function historyPageCount(key: string): Promise<number> {
  if (!existsSync(folder(key)) && !stores.has(key)) return 0
  return new Set((await ensureLoaded(key)).visits.map((v) => v.url.replace(/#.*$/, ''))).size
}

/** An identity's whole history (cleared, or the identity deleted): its folder goes. */
export function dropHistory(key: string) {
  const dir = folder(key)
  if (stores.has(key)) {
    withStore(key, (store) => {
      store.visits = []
      store.favicons = {}
      if (store.faviconTimer) clearTimeout(store.faviconTimer)
      store.faviconTimer = null
      enqueue(store, () => rm(dir, { recursive: true, force: true }))
    })
  } else void rm(dir, { recursive: true, force: true }).catch(() => {})
  changed()
}

/** A removed project: what Private browsers visited in it goes (identities keep theirs). */
export async function dropProjectHistory(project: string): Promise<void> {
  const store = await ensureLoaded(PRIVATE_HISTORY)
  const before = store.visits.length
  store.visits = store.visits.filter((v) => v.project !== project)
  if (store.visits.length !== before) {
    rewrite(store)
    changed()
  }
}
