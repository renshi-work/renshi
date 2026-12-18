import { appPageIdentity, appPageUrl, matchAppPath, viewProjects, type AppInstallation, type AppPageRequest, type AppView, type ShownAppPage } from '../../shared'
import { onSettingsChange, readSettings } from '@/hooks/use-settings'
import { sessionsClient } from '@/lib/clients'
import { readFullScreen } from '@/workspace/full-screen'
import { dispatchPills, readPills, type PillKey } from '@/workspace/pills'
import { appsClient } from '../client'
import { appManifest, loadApps, onAppsChange } from '../use-apps'
import { forgetSessionViews, forgetView, onPageSaid, pageMissing, pageTitle, pageTitlePath, viewHistory, viewPath, viewSlot } from '../views/app-views'

/*
 * The app pages open in the sessions' workspaces, a tab each, for this launch: what the pills' store is for the pills
 * (`workspace/pills.ts`, which holds their order and the one shown). Where a page is now is its history's
 * (`viewHistory`, whose slot is the page's id), what it says of itself its slot's (`pageTitle`, `pageMissing`).
 */

/** An app's page open in a session. */
export interface AppPage {
  id: string
  installationId: string
  /** Where it opened: its Home. */
  path: string
  /** That item's address on the web, when the one who opened it knew it. */
  url?: string
  /** What the one who opened it calls it (a link's words), until the page gives its title. */
  name?: string
  /**
   * Opened while its app was not installed (an item's pill of an app uninstalled since): the app, by id when the item
   * says it, and what the session keeps of it (the item's name). The tab says so with Install, and becomes the page once
   * the app is installed again.
   */
  absent?: { app?: string; appName: string; kept?: string }
}

const PAGE = 'app:page:'
/** Its pill's key, and its tab's value. */
export const appPagePill = (id: string): PillKey => `${PAGE}${id}`
/** A view's pill, in a session's workspace. */
export const viewPill = (id: string): PillKey => `app:${id}`

const NONE: readonly AppPage[] = []
const pages = new Map<string, readonly AppPage[]>()

const listeners = new Set<() => void>()
let version = 0
function changed() {
  version++
  for (const listener of [...listeners]) listener()
}

/** Started with the first use, not on import: what closes pages, and what their names are made of. */
let started = false
function start() {
  if (started) return
  started = true
  onSettingsChange(closeUninstalled)
  sessionsClient.on('deleted', ({ sessionId }) => {
    for (const page of appPages(sessionId)) forgetView(page.id)
    pages.delete(sessionId)
    forgetSessionViews(sessionId)
  })
  onPageSaid(changed)
  onAppsChange(changed)
}

export function subscribeAppPages(listener: () => void): () => void {
  start()
  listeners.add(listener)
  return () => void listeners.delete(listener)
}
/** Changes each time a page opens, closes, moves, gives its title or is missing. */
export const appPagesVersion = () => version

/** A session's open pages, in the order they opened. */
export const appPages = (sessionId: string): readonly AppPage[] => pages.get(sessionId) ?? NONE

const installed = (id: string): AppInstallation | undefined => readSettings().apps.find((a) => a.id === id)

/**
 * The installation a page is of: its own, or for one opened while its app was not installed, the app's one installation
 * since (a `single` app's has the same id again; another's is a new one). With several, none: which one held the item
 * cannot be told.
 */
export function pageInstallation(page: Pick<AppPage, 'installationId' | 'absent'>, apps: readonly AppInstallation[] = readSettings().apps): AppInstallation | undefined {
  const own = apps.find((a) => a.id === page.installationId)
  if (own || !page.absent?.app) return own
  const ofApp = apps.filter((a) => a.app === page.absent?.app)
  return ofApp.length === 1 ? ofApp[0] : undefined
}

// ---- what is open ----

/** An app's page in a session's workspace: an item's tab, or a view's pill. */
interface OpenPage {
  key: PillKey
  installation: AppInstallation
  /** Its history's: the page's id, or the view's in this session (`viewSlot`). */
  slot: string
  /** Where it is now. */
  path: string
  /** Where it opened, and that item's address. */
  from: Pick<AppPage, 'path' | 'url'>
}

/** The app's page a pill holds; undefined for any other pill, or an app no longer installed. */
function openPage(sessionId: string, key: string): OpenPage | undefined {
  if (key.startsWith(PAGE)) {
    const page = appPages(sessionId).find((p) => appPagePill(p.id) === key)
    const installation = page && pageInstallation(page)
    return installation && { key: appPagePill(page.id), installation, slot: page.id, path: viewPath(page.id, page.path), from: page }
  }
  for (const installation of readSettings().apps) {
    const view = installation.views.find((v) => viewPill(v.id) === key)
    if (view) {
      const slot = viewSlot(view, sessionId)
      return { key: viewPill(view.id), installation, slot, path: viewPath(slot, view.path), from: { path: view.path } }
    }
  }
  return undefined
}

const pagesOf = (installation: AppInstallation) => appManifest(installation.app)?.pages

/** Whether a page is still on the item it opened on (its query may differ). */
const onItsItem = ({ installation, path, from }: Pick<OpenPage, 'installation' | 'path' | 'from'>) =>
  appPageIdentity(pagesOf(installation), path) === appPageIdentity(pagesOf(installation), from.path)

/** A page's address on the web, when known: the one it was opened with while it is on that item, else its app's pattern's. */
function webAddress(open: Pick<OpenPage, 'installation' | 'path' | 'from'>): string | undefined {
  if (open.from.url && onItsItem(open)) return open.from.url
  return appPageUrl(pagesOf(open.installation), open.path, open.installation.keyValues)
}

/** The title the page on screen gave; one another item's page left is not its own. */
function ownTitle({ slot, installation, path, from }: Omit<OpenPage, 'key'>): string | undefined {
  const titled = pageTitlePath(slot)
  const pages = pagesOf(installation)
  return titled === undefined || appPageIdentity(pages, titled || from.path) === appPageIdentity(pages, path) ? pageTitle(slot) : undefined
}

/** What an item's tab shows of its page now. */
export function appPageState(page: AppPage, installation: AppInstallation): { name: string; url: string | undefined; missing: boolean } {
  const open = { slot: page.id, installation, path: viewPath(page.id, page.path), from: page }
  const missing = pageMissing(page.id)
  // A missing page has no title of its own: the one it may have left is another item's.
  const title = missing ? undefined : ownTitle(open)
  const item = Object.values(matchAppPath(pagesOf(installation), open.path)?.params ?? {}).at(-1)
  return { name: title || (onItsItem(open) && page.name) || item || installation.name, url: webAddress(open), missing }
}

/** The app's page a pill shows, as the agent is told of it ("this one"); null for another pill, or a missing item. */
export function shownAppPage(sessionId: string, key: string): ShownAppPage | null {
  const open = openPage(sessionId, key)
  if (!open || pageMissing(open.slot)) return null
  const title = ownTitle(open)
  const url = webAddress(open)
  return { installationId: open.installation.id, path: open.path, ...(title && { title }), ...(url && { url }) }
}

/** Hears what `shownAppPage` says of a pill change (a view's page moving is its history's to say). */
export function onShownPage(sessionId: string, key: string | null, listener: () => void): () => void {
  const open = key === null ? undefined : openPage(sessionId, key)
  const offs = [subscribeAppPages(listener), ...(open ? [viewHistory(open.slot, open.from.path).subscribe(listener)] : [])]
  return () => offs.forEach((off) => off())
}

// ---- opening ----

/**
 * Opens app pages in a session's workspace: a tab each, the first one shown. One already open (in its own tab, or in a
 * view's pill that is on it) is shown, never opened twice. `by` the agent, the workspace stays hidden when the user hid it.
 */
export function openAppPages(sessionId: string, requests: AppPageRequest[], by: 'user' | 'agent'): void {
  start()
  const open = () => openNow(sessionId, requests, by)
  // Which pages are the same item is the app's manifest's to say: read first when nothing did yet. Unreadable, they open
  // all the same, told apart by their whole path.
  const known = requests.every(({ installationId }) => {
    const installation = installed(installationId)
    return !installation || appManifest(installation.app)
  })
  if (known) open()
  else loadApps().then(open, open)
}

/**
 * Shows a page of an installation in a session (an app's tool's button on a chat's row): its view's pill there moves to
 * it; without one, it opens as an item's page.
 */
export function showAppPage(sessionId: string, request: AppPageRequest): void {
  const installation = installed(request.installationId)
  const open = new Set(readPills(sessionId).order)
  const view = installation?.views.find((v) => open.has(viewPill(v.id)))
  if (!view) return openAppPages(sessionId, [request], 'user')
  viewHistory(viewSlot(view, sessionId), view.path).goTo(request.path)
  dispatchPills(sessionId, { type: 'open', key: viewPill(view.id) })
}

function openNow(sessionId: string, requests: AppPageRequest[], by: 'user' | 'agent') {
  const open = readPills(sessionId).order.flatMap((key) => openPage(sessionId, key) ?? [])
  const added: AppPage[] = []
  const keys = requests.flatMap((request): PillKey[] => {
    const installation = installed(request.installationId)
    if (!installation) return []
    const item = appPageIdentity(pagesOf(installation), request.path)
    const there = open.find((p) => p.installation.id === installation.id && appPageIdentity(pagesOf(installation), p.path) === item)
    if (there) return [there.key]
    const { installationId, path, url, name } = request
    const page: AppPage = { id: crypto.randomUUID(), installationId, path, url, name: name?.trim() }
    added.push(page)
    open.push({ key: appPagePill(page.id), installation, slot: page.id, path, from: page })
    return [appPagePill(page.id)]
  })
  const [first] = keys
  if (!first) return
  if (added.length) {
    pages.set(sessionId, [...appPages(sessionId), ...added])
    // Its tab's name and address follow where it is.
    for (const page of added) viewHistory(page.id, page.path).subscribe(changed)
    // Before their pills: the workspace closes a pill it knows no tab for.
    changed()
  }
  if (by === 'user') {
    for (const key of keys) dispatchPills(sessionId, { type: 'add', key })
    dispatchPills(sessionId, { type: 'open', key: first })
    return
  }
  dispatchPills(sessionId, { type: 'agentOpened', keys, shown: first, hold: readFullScreen()?.sessionId === sessionId })
}

/**
 * Opens the tab of an item whose app is not installed (any more): "‹App› is not installed", what the session keeps of it,
 * and Install. One tab per item, as for an installed app's; by the user only.
 */
export function openAbsentAppPage(sessionId: string, request: AppPageRequest & { absent: NonNullable<AppPage['absent']> }): void {
  start()
  const sameApp = (page: AppPage) => !!page.absent && (page.absent.app ?? page.absent.appName) === (request.absent.app ?? request.absent.appName)
  const there = appPages(sessionId).find((page) => sameApp(page) && page.path === request.path)
  let key = there && appPagePill(there.id)
  if (!key) {
    const { installationId, path, url, name, absent } = request
    const page: AppPage = { id: crypto.randomUUID(), installationId, path, ...(url && { url }), ...(name?.trim() && { name: name.trim() }), absent }
    pages.set(sessionId, [...appPages(sessionId), page])
    // Once its app is installed again, its tab's name follows where it is.
    viewHistory(page.id, page.path).subscribe(changed)
    // Before its pill: the workspace closes a pill it knows no tab for.
    changed()
    key = appPagePill(page.id)
    dispatchPills(sessionId, { type: 'add', key })
  }
  dispatchPills(sessionId, { type: 'open', key })
}

/**
 * A page of an included app that took over a part of Renshi, opened from what that part left in a session (Testing: the
 * test batches and cases of before it): in the app where it is installed (its view's pill there moves to the page), else
 * a tab saying it is not installed, with Install, which becomes the page once it is.
 */
export function openTakenOverPage(sessionId: string, { app, appName, path, kept }: { app: string; appName: string; path: string; kept: string }): void {
  const installation = readSettings().apps.find((a) => a.app === app)
  if (installation) return showAppPage(sessionId, { installationId: installation.id, path, name: kept })
  // No installation has the app's id: the tab finds the one installed later by the app (`pageInstallation`).
  openAbsentAppPage(sessionId, { installationId: app, path, name: kept, absent: { app, appName, kept } })
}

appsClient.on('openPages', ({ sessionId, pages: requests }) => openAppPages(sessionId, requests, 'agent'))

// ---- closing ----

/** Drops a page whose pill closed, with its history and all it said. */
export function dropAppPage(sessionId: string, id: string) {
  const left = appPages(sessionId).filter((p) => p.id !== id)
  if (left.length) pages.set(sessionId, left)
  else pages.delete(sessionId)
  forgetView(id)
  changed()
}

/**
 * An uninstalled app's pages close, in every session; one opened while its app was not installed stays, and says so
 * again.
 */
function closeUninstalled() {
  for (const [sessionId, open] of pages) {
    for (const page of open) {
      if (page.absent || installed(page.installationId)) continue
      dispatchPills(sessionId, { type: 'close', key: appPagePill(page.id) })
      dropAppPage(sessionId, page.id)
    }
  }
}

/**
 * The page was added as a view. Placed in this session's workspace (`project`'s sessions, or every session's), the
 * view's pill takes the tab's place, shown, opening on its saved page; placed elsewhere, or of another page (an app may
 * ask for one), the tab stays.
 */
export function appPageAdded(sessionId: string, project: string, page: AppPage, view: AppView) {
  const here = view.place === 'sessions' && (viewProjects(view)?.includes(project) ?? true)
  if (!here || view.path !== viewPath(page.id, page.path)) return
  dispatchPills(sessionId, { type: 'replace', key: appPagePill(page.id), by: viewPill(view.id) })
  dropAppPage(sessionId, page.id)
}
