import { errorMessage } from '../../../../shared/core/errors'
import type { Track } from '../../../../shared/core/telemetry-events'
import {
  CHROMIUM_BROWSERS,
  chromiumBrowserName,
  EXTENSION_ID,
  isGoogleHost,
  type BrowserIdentity,
  type ChromeBrowsers,
  type ChromeImportProgress,
  type ChromeImportRecord,
  type ChromeImportRequest,
  type ChromeProfileContents,
  type ChromiumBrowser,
  type ExtensionFrom,
  type HistoryVisit,
  type ImportPart,
  type ImportPartState,
  type PreparedExtension
} from '../../shared'
import type { MergedBookmark } from '../identities/bookmarks'
import type { BrowserSettings } from '../identities/types'
import type { ChromeReader, ImportCookie, ProgressListener } from './types'

export type * from './types'
export { chromeImportHandlers } from './handlers'

/**
 * Import from Chrome's runs (docs/architecture/chrome-import-plan.md; this folder's CLAUDE.md): one per identity at a
 * time, its parts in order (signIns → bookmarks → history → extensions), each failing on its own, the record saved as
 * it ends. One for the app's life (src/main/index.ts); it reaches the app only through `ChromeImportHost`.
 */

/** The settings actions an import applies (src/main/settings `applySettingsAction`, through the host). */
export type ChromeImportSettingsAction =
  | { type: 'identity.create'; name: string; project?: string }
  | { type: 'identity.imported'; id: string; record: ChromeImportRecord }
  | { type: 'bookmark.import'; identity: string; bookmarks: MergedBookmark[] }

/** The extension installer's calls an import makes (`ExtensionInstaller`, main/extensions/install.ts). */
export interface ChromeImportInstaller {
  prepare(identity: string, from: ExtensionFrom): Promise<PreparedExtension | null>
  install(token: string, options: { asked?: boolean }): Promise<void>
  cancel(token: string): Promise<void>
}

/** An identity's cookies (`electron.ts`: its partition's `cookies`). */
export interface ImportCookies {
  set(identity: string, cookie: ImportCookie): Promise<void>
  /** Drops the identity's cookies for the host and its subdomains (Bring over again replaces a site's sign-ins). */
  remove(identity: string, host: string): Promise<void>
}

/** What an import needs from the app (built in src/main/index.ts). */
export interface ChromeImportHost {
  readonly reader: ChromeReader
  settings(): BrowserSettings
  /** `applySettingsAction`: the settings after, or a readable refusal. */
  apply(action: ChromeImportSettingsAction): BrowserSettings
  readonly cookies: ImportCookies
  /** The history store's `importVisits` (main/history/store.ts). */
  importVisits(identity: string, visits: Omit<HistoryVisit, 'id'>[]): Promise<{ visits: number; pages: number }>
  /**
   * The identity was deleted while its import ran: its partition cleared and its history dropped once more
   * (`clearPartition`, `dropHistory`), so nothing the import wrote after the deletion outlives it.
   */
  forget(identity: string): Promise<void>
  installer(): ChromeImportInstaller
  /** The window hears every change (throttled while items come over). */
  readonly progress: ProgressListener
  readonly track: Track
  /** Windows: no sign-ins can come over (app-bound encryption, 3e, 4b). */
  readonly windows: boolean
  now?(): number
}

const DAY_MS = 24 * 60 * 60 * 1000
/** The history kept: Renshi's own keeps 90 days. */
const HISTORY_MS = 90 * DAY_MS
/** At most one progress event this often while items come over; a part's state changing goes out at once. */
export const PROGRESS_MS = 150

const PARTS: ImportPart[] = ['signIns', 'bookmarks', 'history', 'extensions']

/** Chrome's own top folders, left out of a bookmark's description ("Work › Clients", not "Bookmarks bar › Work"). */
const ROOT_FOLDERS = new Set(['bookmarks bar', 'bookmarks', 'other bookmarks', 'mobile bookmarks', 'favorites bar', 'favourites bar', 'other favorites', 'other favourites'])

/** A bookmark's folders in Chrome as its description here. */
export function folderWords(folders: string[]): string | undefined {
  const words = folders.map((f) => f.replace(/\s+/g, ' ').trim()).filter(Boolean)
  if (words.length && ROOT_FOLDERS.has(words[0].toLowerCase())) words.shift()
  return words.length ? words.join(' › ') : undefined
}

/** The asked host a cookie belongs to: its own, a subdomain's (www.), or a parent domain's cookie sent to it. */
function hostOf(cookie: ImportCookie, hosts: string[]): string | undefined {
  try {
    return hostOfDomain(cookie.domain ?? new URL(cookie.url).hostname, hosts)
  } catch {
    return undefined
  }
}

/** The asked host a cookie's domain or `host_key` belongs to (`hostOf`). */
function hostOfDomain(hostKey: string, hosts: string[]): string | undefined {
  const domain = hostKey.replace(/^\./, '').toLowerCase()
  if (isGoogleHost(domain)) return undefined
  return hosts.find((h) => domain === h || domain.endsWith(`.${h}`) || h.endsWith(`.${domain}`))
}

type PartEnd = Extract<ImportPartState['state'], 'done' | 'denied' | 'skipped' | 'cancelled'>

interface Run {
  identity: string
  request: ChromeImportRequest
  profile: ChromeImportRecord['profile']
  progress: ChromeImportProgress
  /** The identity's record when this import started: `previousAt`, the hosts already here. */
  previous?: ChromeImportRecord
  counts: ChromeImportRecord['counts']
  /** Hosts whose sign-ins came over in this import. */
  signIns: Set<string>
  missed: ChromeImportRecord['missed']
  /** The dialog listed Google's sign-ins as left out (4, decision 4). */
  googleOffered: boolean
  again: boolean
  cancelled: boolean
  timer?: NodeJS.Timeout
}

export class ChromeImports {
  private runs = new Map<string, Run>()
  /** The last contents read per profile (the dialog reads them just before Start): its name, Google's hosts. */
  private contentsRead = new Map<string, ChromeProfileContents>()

  constructor(private host: ChromeImportHost) {}

  private now() {
    return this.host.now?.() ?? Date.now()
  }

  private identityOf(id: string): BrowserIdentity | undefined {
    return this.host.settings().browserIdentities.find((i) => i.id === id)
  }

  /** The installed browsers and their profiles, or why their folder can't be read (2c). */
  async browsers(): Promise<ChromeBrowsers> {
    try {
      return { browsers: await this.host.reader.browsers() }
    } catch (err) {
      return { error: errorMessage(err) }
    }
  }

  /** A profile's contents for the dialog; into an identity, what it already has from an import (Bring over again, 6b). */
  async contents(browser: ChromiumBrowser, profile: string, identity?: string): Promise<ChromeProfileContents> {
    checkBrowser(browser)
    let known: Parameters<ChromeReader['contents']>[2]
    if (identity) {
      const found = this.identityOf(identity)
      if (!found) throw new Error('That identity no longer exists.')
      const record = found.fromChrome
      const same = record && record.browser === browser && record.profile.dir === profile
      known = {
        sites: record?.sites ?? [],
        bookmarks: (found.bookmarks ?? []).map((b) => b.url),
        extensions: (found.extensions ?? []).map((e) => e.id),
        ...(same && { since: record.at })
      }
    }
    const contents = await this.host.reader.contents(browser, profile, known)
    this.contentsRead.set(`${browser}/${profile}`, contents)
    return contents
  }

  /** The imports of this launch, underway or ended (a window opened again reads them). */
  progress(): ChromeImportProgress[] {
    return [...this.runs.values()].map((r) => structuredClone(r.progress))
  }

  /**
   * Starts an import and returns the identity it goes into at once (made now when new); the parts run after. A new
   * identity is given to `into.project` when given (from a session's New identity…, decision 4), else to none.
   */
  async start(input: ChromeImportRequest): Promise<{ identity: string }> {
    const request = checkRequest(input)
    const parts = PARTS.filter((p) => (p === 'signIns' ? request.sites.length > 0 : request[p]))
    if (!parts.length) throw new Error('Pick something to bring over.')
    const profile = await this.profileOf(request.browser, request.profile)
    const settings = this.host.settings()
    let identity: string
    if (request.into.kind === 'identity') {
      const found = settings.browserIdentities.find((i) => i.id === (request.into as { id: string }).id)
      if (!found) throw new Error('That identity no longer exists.')
      if (this.runs.get(found.id)?.progress.running) throw new Error(`An import into ${found.name} is underway: wait for it to end, or cancel it.`)
      identity = found.id
    } else {
      const name = request.into.name.replace(/\s+/g, ' ').trim()
      if (!name) throw new Error('Give the identity a name.')
      const clash = settings.browserIdentities.find((i) => i.name.toLowerCase() === name.toLowerCase())
      if (clash) throw new Error(`An identity named “${clash.name}” exists: pick it under An identity that exists.`)
      const after = this.host.apply({ type: 'identity.create', name, ...(request.into.project && { project: request.into.project }) })
      const made = after.browserIdentities.find((i) => i.name.toLowerCase() === name.toLowerCase())
      if (!made) throw new Error('The identity could not be made.')
      identity = made.id
    }
    const previous = this.identityOf(identity)?.fromChrome
    const read = this.contentsRead.get(`${request.browser}/${request.profile}`)
    const run: Run = {
      identity,
      request,
      profile,
      progress: {
        identity,
        browser: request.browser,
        profile: { dir: profile.dir, name: profile.name },
        running: true,
        parts: Object.fromEntries(parts.map((p) => [p, { state: 'waiting', done: 0, total: 0 }]))
      },
      ...(previous && { previous }),
      counts: { signIns: 0, bookmarks: 0, pages: 0, extensions: 0 },
      signIns: new Set(),
      missed: this.host.windows ? { windows: true } : {},
      googleOffered: read ? read.google.length > 0 : input.sites.some(isGoogleHost),
      again: !!previous && previous.browser === request.browser && previous.profile.dir === request.profile,
      cancelled: false
    }
    const before = this.runs.get(identity)
    if (before?.timer) clearTimeout(before.timer)
    this.runs.set(identity, run)
    this.host.track('chrome_import_started', {
      browser: request.browser,
      into: request.into.kind,
      again: run.again,
      sites: request.sites.length,
      bookmarks: request.bookmarks,
      history: request.history,
      extensions: request.extensions
    })
    void this.run(run, parts, false)
    return { identity }
  }

  /** Stops between two items; what came over stays, the parts not done are said (4d). */
  async cancel(identity: string): Promise<void> {
    const run = this.runs.get(identity)
    if (!run?.progress.running) return
    run.cancelled = true
  }

  /** Try again: the Keychain asked once more (4a), or a part that failed or was cancelled run again (4e). */
  async retry(identity: string, part: ImportPart): Promise<void> {
    const run = this.runs.get(identity)
    if (!run) throw new Error('This import ended before Renshi was last opened: import again from the identity’s Chrome row.')
    if (run.progress.running) throw new Error('This import is still underway.')
    const state = run.progress.parts[part]
    if (!state || !['failed', 'denied', 'cancelled'].includes(state.state)) throw new Error('There is nothing to try again.')
    if (!this.identityOf(identity)) throw new Error('That identity no longer exists.')
    run.cancelled = false
    run.progress.running = true
    void this.run(run, [part], true)
  }

  private async profileOf(browser: ChromiumBrowser, dir: string): Promise<ChromeImportRecord['profile']> {
    const read = this.contentsRead.get(`${browser}/${dir}`)?.profile
    if (read) return { dir, name: read.name, ...(read.email && { email: read.email }) }
    let installed
    try {
      installed = await this.host.reader.browsers()
    } catch {
      return { dir, name: dir }
    }
    const found = installed.find((b) => b.browser === browser)?.profiles.find((p) => p.dir === dir)
    if (!found) throw new Error(`${chromiumBrowserName(browser)} has no such profile any more.`)
    return { dir, name: found.name, ...(found.email && { email: found.email }) }
  }

  // ---- the run ------------------------------------------------------------------------------------------------------

  private emit(run: Run, now = true) {
    if (now) {
      if (run.timer) clearTimeout(run.timer)
      run.timer = undefined
      this.host.progress(structuredClone(run.progress))
      return
    }
    run.timer ??= setTimeout(() => {
      run.timer = undefined
      this.host.progress(structuredClone(run.progress))
    }, PROGRESS_MS)
  }

  /** Why the run stops before the next item: cancelled, or its identity deleted. */
  private stopped(run: Run): boolean {
    return run.cancelled || !this.identityOf(run.identity)
  }

  private async run(run: Run, parts: ImportPart[], retry: boolean) {
    const started = this.now()
    this.emit(run)
    for (const part of parts) {
      if (this.stopped(run)) break
      await this.runPart(run, part)
    }
    const states = Object.entries(run.progress.parts) as [ImportPart, ImportPartState][]
    if (!this.identityOf(run.identity)) {
      // Deleted meanwhile: nothing is left to record it on, and what came after the deletion goes.
      await this.host.forget(run.identity).catch((err: unknown) => console.warn('Import from Chrome: not cleared:', errorMessage(err)))
      for (const [, s] of states) if (s.state === 'waiting' || s.state === 'running') s.state = 'cancelled'
      run.progress.running = false
      this.emit(run)
      this.runs.delete(run.identity)
      this.trackEnded(run, retry, started)
      return
    }
    if (run.cancelled) {
      const notDone = parts.filter((p) => {
        const s = run.progress.parts[p]!
        if (s.state === 'waiting' || s.state === 'running') s.state = 'cancelled'
        return s.state === 'cancelled'
      })
      if (notDone.length) run.missed.cancelled = [...new Set([...(run.missed.cancelled ?? []), ...notDone])]
    }
    this.record(run)
    run.progress.running = false
    this.emit(run)
    this.trackEnded(run, retry, started)
  }

  private async runPart(run: Run, part: ImportPart) {
    const state = run.progress.parts[part]!
    Object.assign(state, { state: 'running', done: 0, total: 0 })
    delete state.error
    forget(run.missed, part)
    this.emit(run)
    try {
      state.state = await this.parts[part](run, state)
    } catch (err) {
      const message = errorMessage(err).trim() || FAILED[part](chromiumBrowserName(run.request.browser))
      state.state = 'failed'
      state.error = message
      run.missed.errors = [...(run.missed.errors ?? []), { part, message }]
    }
    this.emit(run)
  }

  private parts: Record<ImportPart, (run: Run, state: ImportPartState) => Promise<PartEnd>> = {
    signIns: (run, state) => this.signIns(run, state),
    bookmarks: (run, state) => this.bookmarks(run, state),
    history: (run, state) => this.history(run, state),
    extensions: (run, state) => this.extensions(run, state)
  }

  private async signIns(run: Run, state: ImportPartState): Promise<PartEnd> {
    const { browser, profile } = run.request
    const hosts = run.request.sites
    state.total = hosts.length
    if (this.host.windows) return 'skipped'
    // The count shows while the Keychain's dialog waits.
    this.emit(run)
    // macOS: the Keychain's dialog shows here.
    const key = await this.host.reader.cookieKey(browser)
    if (key.kind === 'denied') {
      run.missed.keychain = 'denied'
      return 'denied'
    }
    if (key.kind === 'unavailable') throw new Error(key.reason)
    if (run.googleOffered) run.missed.google = true
    if (this.stopped(run)) return 'cancelled'
    const read = await this.host.reader.cookies(browser, profile, hosts, key)
    const partitioned = [...new Set(read.partitioned.map((h) => h.replace(/^\./, '').toLowerCase()))].filter((h) => !isGoogleHost(h))
    if (partitioned.length) run.missed.partitioned = partitioned
    const byHost = new Map<string, ImportCookie[]>(hosts.map((h) => [h, []]))
    for (const cookie of read.cookies) {
      const host = hostOf(cookie, hosts)
      if (host) byHost.get(host)!.push(cookie)
    }
    // Not decrypted (a key that changed), then refused by Electron: what couldn't come over, per host.
    const failed = new Map<string, number>()
    for (const [hostKey, n] of Object.entries(read.undecryptable)) {
      const host = hostOfDomain(hostKey, hosts)
      if (host) failed.set(host, (failed.get(host) ?? 0) + n)
    }
    const done = new Set<string>()
    /** Said for the sites done: the cookies lost, and the sites none of whose cookies came. */
    const unreadable = () => {
      const lost = [...done].filter((h) => failed.has(h))
      const cookies = lost.reduce((sum, h) => sum + failed.get(h)!, 0)
      if (cookies) run.missed.unreadable = { cookies, hosts: lost.filter((h) => !run.signIns.has(h)) }
    }
    // Bring over again: a site ticked that the identity already has gets its own cookies replaced, removed just before
    // its new ones are set, so a cancel between two sites leaves each one whole.
    const already = new Set(run.previous?.sites ?? [])
    for (const host of hosts) {
      if (this.stopped(run)) {
        unreadable()
        return 'cancelled'
      }
      const cookies = byHost.get(host)!
      if (already.has(host) && cookies.length) await this.host.cookies.remove(run.identity, host)
      let set = 0
      for (const cookie of cookies) {
        // Deleted midway: not one more cookie on its partition (`run` clears what came).
        if (!this.identityOf(run.identity)) return 'cancelled'
        try {
          await this.host.cookies.set(run.identity, cookie)
          set++
        } catch {
          // Chromium refuses one (a prefix rule): counted, the site's others still come.
          failed.set(host, (failed.get(host) ?? 0) + 1)
        }
      }
      if (set) run.signIns.add(host)
      done.add(host)
      run.counts.signIns = run.signIns.size
      state.done++
      this.emit(run, false)
    }
    unreadable()
    return 'done'
  }

  private async bookmarks(run: Run, state: ImportPartState): Promise<PartEnd> {
    const list = await this.host.reader.bookmarks(run.request.browser, run.request.profile)
    state.total = list.length
    this.emit(run)
    if (this.stopped(run)) return 'cancelled'
    const count = (s: BrowserSettings) => s.browserIdentities.find((i) => i.id === run.identity)?.bookmarks?.length ?? 0
    const before = count(this.host.settings())
    const bookmarks = list.map((b) => {
      const description = folderWords(b.folders)
      return { name: b.name, url: b.url, ...(description && { description }) }
    })
    const after = list.length ? count(this.host.apply({ type: 'bookmark.import', identity: run.identity, bookmarks })) : before
    run.counts.bookmarks += Math.max(0, after - before)
    state.done = list.length
    return 'done'
  }

  private async history(run: Run, state: ImportPartState): Promise<PartEnd> {
    const { browser, profile } = run.request
    const rows = await this.host.reader.visits(browser, profile, this.now() - HISTORY_MS)
    state.total = new Set(rows.map((r) => r.url.replace(/#.*$/, ''))).size
    this.emit(run)
    if (this.stopped(run)) return 'cancelled'
    const visits = rows.map((r) => ({ url: r.url, title: r.title, at: r.at, project: '', imported: browser, ...(r.typed && { typed: true }) }))
    // Deleted while this wrote: `run` drops the history again (`forget`).
    const added = await this.host.importVisits(run.identity, visits)
    run.counts.pages += added.pages
    state.done = state.total
    return 'done'
  }

  private async extensions(run: Run, state: ImportPartState): Promise<PartEnd> {
    const list = await this.host.reader.extensions(run.request.browser, run.request.profile)
    const notFromStore = list.filter((e) => !e.fromStore).map((e) => e.name)
    if (notFromStore.length) run.missed.extensionsNotFromStore = notFromStore
    const have = new Set((this.identityOf(run.identity)?.extensions ?? []).map((e) => e.id))
    const todo = list.filter((e) => e.fromStore && EXTENSION_ID.test(e.id) && !have.has(e.id))
    state.total = todo.length
    // The count shows while the first one downloads.
    this.emit(run)
    const installer = this.host.installer()
    const failed: string[] = []
    for (const extension of todo) {
      if (this.stopped(run)) return 'cancelled'
      try {
        // Each shows its own adding row (the installer's progress); the import dialog's tick was the consent, so no
        // card shows (`prepare` shows none). Not `asked`: that is an agent's request (`extension_added`), and hidden
        // from agents, as every one added (`agents` off).
        const prepared = await installer.prepare(run.identity, { kind: 'store', link: extension.id })
        if (prepared?.consent.refused) {
          await installer.cancel(prepared.token).catch(() => {})
          failed.push(extension.name)
        } else if (prepared) {
          await installer.install(prepared.token, { asked: false })
          run.counts.extensions++
        }
      } catch {
        failed.push(extension.name)
      }
      state.done++
      this.emit(run, false)
    }
    if (failed.length) throw new Error(`${listed(failed)} couldn’t be added: try again, or add ${failed.length === 1 ? 'it' : 'them'} from the Chrome Web Store.`)
    return 'done'
  }

  /** The identity's Chrome row from now on (`identity.imported`). */
  private record(run: Run) {
    const missed = Object.fromEntries(
      Object.entries(run.missed).filter(([, v]) => v !== undefined && (!Array.isArray(v) || v.length))
    ) as ChromeImportRecord['missed']
    const record: ChromeImportRecord = {
      browser: run.request.browser,
      profile: run.profile,
      at: this.now(),
      ...(run.previous && { previousAt: run.previous.at }),
      counts: { ...run.counts },
      sites: [...new Set([...(run.previous?.sites ?? []), ...run.signIns])],
      missed
    }
    try {
      this.host.apply({ type: 'identity.imported', id: run.identity, record })
    } catch (err) {
      console.warn('Import from Chrome: not recorded:', errorMessage(err))
    }
  }

  private trackEnded(run: Run, retry: boolean, started: number) {
    const states = Object.values(run.progress.parts)
    const failed = states.filter((s) => s.state === 'failed').length
    const m = run.missed
    const missed = !!(m.partitioned?.length || m.unreadable?.cookies || m.google || m.keychain || m.windows || m.extensionsNotFromStore?.length || failed)
    this.host.track('chrome_import_ended', {
      outcome: run.cancelled || !this.identityOf(run.identity) ? 'cancelled' : failed === states.length ? 'failed' : missed ? 'missed' : 'done',
      retry,
      sign_ins: run.counts.signIns,
      bookmarks: run.counts.bookmarks,
      pages: run.counts.pages,
      extensions: run.counts.extensions,
      partitioned: m.partitioned?.length ?? 0,
      unreadable: m.unreadable?.cookies ?? 0,
      google: !!m.google,
      keychain_denied: m.keychain === 'denied',
      windows: !!m.windows,
      not_from_store: m.extensionsNotFromStore?.length ?? 0,
      failed_parts: failed,
      duration_ms: Math.max(0, this.now() - started)
    })
  }
}

/** A part's own lines of what was missed, dropped as it runs again (a retry says them anew). */
function forget(missed: ChromeImportRecord['missed'], part: ImportPart) {
  if (part === 'signIns') {
    delete missed.partitioned
    delete missed.unreadable
    delete missed.google
    delete missed.keychain
  }
  if (part === 'extensions') delete missed.extensionsNotFromStore
  if (missed.errors) missed.errors = missed.errors.filter((e) => e.part !== part)
  if (missed.cancelled) missed.cancelled = missed.cancelled.filter((p) => p !== part)
}

const FAILED: Record<ImportPart, (browser: string) => string> = {
  signIns: (b) => `${b}’s sign-ins couldn’t be read.`,
  bookmarks: (b) => `${b}’s bookmarks couldn’t be read.`,
  history: (b) => `${b}’s history couldn’t be read.`,
  extensions: (b) => `${b}’s extensions couldn’t be read.`
}

function listed(names: string[]): string {
  return names.length === 1 ? names[0] : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`
}

function checkBrowser(browser: unknown): asserts browser is ChromiumBrowser {
  if (!CHROMIUM_BROWSERS.some((b) => b.id === browser)) throw new Error('That browser is not one Renshi reads.')
}

/** The window's request, checked (it may be crafted): the sites as hosts, deduplicated, never Google's. */
function checkRequest(input: ChromeImportRequest): ChromeImportRequest {
  checkBrowser(input?.browser)
  if (typeof input.profile !== 'string' || !input.profile.trim()) throw new Error('Pick a profile.')
  const into = input.into
  if (!into || (into.kind !== 'new' && into.kind !== 'identity')) throw new Error('Pick where the import goes.')
  if (into.kind === 'new' && typeof into.name !== 'string') throw new Error('Give the identity a name.')
  if (into.kind === 'identity' && typeof into.id !== 'string') throw new Error('Pick an identity.')
  const sites = [
    ...new Set(
      (Array.isArray(input.sites) ? input.sites : [])
        .filter((s): s is string => typeof s === 'string')
        .map((s) => s.trim().replace(/^\./, '').toLowerCase())
        .filter((s) => s && !isGoogleHost(s))
    )
  ]
  return {
    browser: input.browser,
    profile: input.profile,
    into: into.kind === 'new' ? { kind: 'new', name: into.name, ...(typeof into.project === 'string' && into.project && { project: into.project }) } : { kind: 'identity', id: into.id },
    sites,
    bookmarks: input.bookmarks === true,
    history: input.history === true,
    extensions: input.extensions === true
  }
}
