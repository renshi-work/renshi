import { createContext, useSyncExternalStore, type DragEvent } from 'react'
import { FolderIcon, PanelLeftIcon, type LucideIcon } from 'lucide-react'
import type { InitialEntry, NavigationType } from 'react-router'
import { projectNeed, projectsLabel, viewInProject, viewProjects, type AppInstallation, type AppManifest, type AppPlace, type AppsSettingsPart, type AppView } from '../../shared'
import type { ChatId } from '../../../../shared/core/ids'
import type { Project } from '../../../../shared/core/projects'
import type { SettingsPageId } from '@/settings/page-ids'
import type { ViewDraft } from '../../frame/runtime/page-link'

/** What the views read of the settings. */
type Settings = Pick<AppsSettingsPart, 'apps' | 'viewOrder'>

/**
 * What Renshi keeps of the apps' views while it runs (never saved: after a restart a view opens on
 * its saved path).
 *
 * - Each view's router history (`ViewHistory`, by slot: `viewSlot`): its entries and where it
 *   is. A host that unmounts (another tab, another screen) leaves it here, and the next host
 *   starts its router on the same entries, so a view shows where it was left, Back and Forward
 *   included. React Router keeps a location's `key` when initial entries are objects, which is
 *   what lets the history recognise them again.
 * - What each page says of itself: its title (`setTitle`: the name a new view starts with, an item's tab), and whether
 *   its item is missing.
 * - Which view's name is being typed in place (Rename).
 * - Which host's Add view dialog is open (and what an app filled in), and the view just added (its row lights up).
 */

interface Entry {
  key: string
  path: string
}

/** A replace this soon after a page opened is that page sending on, not the user's doing. */
const REDIRECT_MS = 300
/** The entries `ViewHistory.reopen` made: their keys. */
let reopened = 0

export class ViewHistory {
  /** Pages that sent on to another as they opened (`/` to `/issues`): Home is there once it arrives. */
  private redirects = new Map<string, string>()
  /** When the page on screen was reached other than by a replace. */
  private landedAt = 0
  private entries: Entry[] = []
  private index = 0
  private state = { path: '', back: false, forward: false }
  private listeners = new Set<() => void>()
  /** The mounted host's: moves its router. */
  private navigate: ((path: string) => void) | null = null

  constructor(start = '/') {
    this.entries = [{ key: 'default', path: start }]
  }

  /** Where a new router starts: these entries, at this index. */
  initial(): { initialEntries: InitialEntry[]; initialIndex: number } {
    return {
      initialEntries: this.entries.map((e) => {
        const url = new URL(e.path, 'renshi://app')
        return { pathname: url.pathname, search: url.search, key: e.key }
      }),
      initialIndex: this.index
    }
  }

  /** A page the router shows now. */
  visit(key: string, type: NavigationType, path: string) {
    const at = this.entries.findIndex((e) => e.key === key)
    if (type !== 'REPLACE') this.landedAt = performance.now()
    if (at >= 0) {
      this.index = at
      this.entries[at] = { key, path }
    } else if (type === 'PUSH') {
      this.entries = [...this.entries.slice(0, this.index + 1), { key, path }]
      this.index = this.entries.length - 1
    } else if (type === 'REPLACE') {
      // Right as a page opens it is a redirect; later it is the app's own (Linear rewrites its list's query when a tab
      // or filter changes), which must not make Home think the view's page is the one now on screen.
      const from = this.entries[this.index]?.path
      if (from && from !== path && performance.now() - this.landedAt < REDIRECT_MS) {
        for (const [start, to] of this.redirects) if (to === from) this.redirects.set(start, path)
        this.redirects.set(from, path)
      }
      this.entries[this.index] = { key, path }
    } else {
      this.entries = [{ key, path }]
      this.index = 0
    }
    this.publish()
  }

  /** Whether the page on screen is `path`, or the page it sent on to. */
  shows(path: string): boolean {
    const now = this.state.path
    return now === path || this.redirects.get(path) === now
  }

  /** A host mounts its router on this history (returns the detach). */
  attach(navigate: (path: string) => void) {
    this.navigate = navigate
    return () => {
      if (this.navigate === navigate) this.navigate = null
    }
  }

  /** Whether Back (-1) or Forward (1) can go, as the row's buttons show. */
  canGo(step: -1 | 1): boolean {
    return step < 0 ? this.state.back : this.state.forward
  }

  /** Back to a path: a new page on the live router, else a router started there. */
  goTo(path: string) {
    if (this.navigate) return this.navigate(path)
    this.entries = [{ key: 'default', path }]
    this.index = 0
    this.publish()
  }

  /**
   * A place opening on this history at `path` (an installation opened full screen at a page): a new entry after the one
   * shown, Back going there, for the router the place is about to start (`initial`). Never the live router's: a host
   * still attached is the place's last one, going away.
   */
  reopen(path: string) {
    if (this.state.path === path || this.entries[this.index]?.path === path) return
    this.entries = [...this.entries.slice(0, this.index + 1), { key: `open-${++reopened}`, path }]
    this.index = this.entries.length - 1
    this.publish()
  }

  private publish() {
    const next = { path: this.entries[this.index]?.path ?? '', back: this.index > 0, forward: this.index < this.entries.length - 1 }
    if (next.path === this.state.path && next.back === this.state.back && next.forward === this.state.forward) return
    this.state = next
    for (const l of this.listeners) l()
  }

  subscribe = (listener: () => void) => {
    this.listeners.add(listener)
    return () => void this.listeners.delete(listener)
  }

  snapshot = () => this.state
}

/**
 * What a view's place keeps its history, title and count under: the view itself in the sidebar; in sessions, one per
 * session, each on its own page.
 */
export const viewSlot = (view: Pick<AppView, 'id'>, sessionId?: string): string => (sessionId === undefined ? view.id : `${view.id}@${sessionId}`)

const histories = new Map<string, ViewHistory>()

/** A view's history, created on first use at `start` (its saved path). */
export function viewHistory(slot: string, start = '/'): ViewHistory {
  let found = histories.get(slot)
  if (!found) {
    found = new ViewHistory(start)
    histories.set(slot, found)
  }
  return found
}

/** The page a slot's history is on, or `start` when it never showed: read without creating one. */
export const viewPath = (slot: string, start: string): string => histories.get(slot)?.snapshot().path || start

/** Drops all that is kept of a slot: its place is gone for good (an item's tab closed). */
export function forgetView(slot: string) {
  histories.delete(slot)
  titles.delete(slot)
  missing.delete(slot)
  counts.delete(slot)
}

/** Drops what the views kept of a session that was deleted. */
export function forgetSessionViews(sessionId: string) {
  for (const kept of [histories, titles, missing, counts]) for (const slot of [...kept.keys()]) if (slot.endsWith(`@${sessionId}`)) forgetView(slot)
}

/** The page a view shows now in its place ('' before it ever showed). */
export function useViewPath(slot: string, view: Pick<AppView, 'path'>): string {
  const history = viewHistory(slot, view.path)
  return useSyncExternalStore(history.subscribe, history.snapshot).path
}

// ---- what a page says of itself: its title, and that its item is missing ----

/** With the page that said it: the next one may say nothing, and is not called that. */
const titles = new Map<string, { title: string; path: string | undefined }>()
const missing = new Set<string>()
const pageListeners = new Set<() => void>()
const pageSaid = () => {
  for (const l of [...pageListeners]) l()
}
export function setPageTitle(slot: string, title: string | undefined) {
  const path = histories.get(slot)?.snapshot().path
  const said = titles.get(slot)
  if (said?.title === (title || undefined) && (!said || said.path === path)) return
  if (title) titles.set(slot, { title, path })
  else titles.delete(slot)
  pageSaid()
}
export const pageTitle = (slot: string) => titles.get(slot)?.title
/** The path of the page that gave the slot's title: '' before the slot's history says where it is, undefined without one. */
export const pageTitlePath = (slot: string) => titles.get(slot)?.path
/** The page on screen says its item does not exist or is out of reach (`AppHostProps.onMissing`), or no longer does. */
export function setPageMissing(slot: string, gone: boolean) {
  if (missing.has(slot) === gone) return
  if (gone) missing.add(slot)
  else missing.delete(slot)
  pageSaid()
}
export const pageMissing = (slot: string) => missing.has(slot)
/** Hears every page's title and whether its item is missing. */
export function onPageSaid(listener: () => void): () => void {
  pageListeners.add(listener)
  return () => void pageListeners.delete(listener)
}

// ---- the name typed in place ----

let renaming: string | null = null
const renamingListeners = new Set<() => void>()
const setRenaming = (id: string | null) => {
  renaming = id
  for (const l of renamingListeners) l()
}
export const startRenaming = (viewId: string) => setRenaming(viewId)
export const stopRenaming = () => setRenaming(null)
export function useRenaming(): string | null {
  return useSyncExternalStore(
    (l) => {
      renamingListeners.add(l)
      return () => void renamingListeners.delete(l)
    },
    () => renaming
  )
}

/** A page shown inside one of Renshi's own screens (Notifications), under that screen's bar: no toolbar row, no window-level keys. */
export { EmbeddedContext } from '../../frame/runtime/embedded'

/** The app's pane (the host under Renshi's row), given by AppBar: its dialogs stay inside it. */
export const AppPaneContext = createContext<HTMLElement | null>(null)

// ---- the Add view dialog of a host (by slot): its button and ⋯'s "Create a new view from this page…" open it ----

/** A view an app asks for (`addAppView`), instead of the page on screen. */
export type { ViewDraft }

let adding: { slot: string; draft?: ViewDraft } | null = null
const addingListeners = new Set<() => void>()
const setAdding = (next: typeof adding) => {
  adding = next
  for (const l of addingListeners) l()
}
export const openAddView = (slot: string, draft?: ViewDraft) => setAdding({ slot, draft })
/** Closes the dialog (of `slot` only, when given: a host leaving the screen closes its own). */
export const closeAddView = (slot?: string) => void ((slot === undefined || adding?.slot === slot) && adding !== null && setAdding(null))
/** The dialog of a host when it is open, with what an app filled in. */
export function useAddView(slot: string): { draft?: ViewDraft } | null {
  const open = useSyncExternalStore(
    (l) => {
      addingListeners.add(l)
      return () => void addingListeners.delete(l)
    },
    () => adding
  )
  return open?.slot === slot ? open : null
}

// ---- the view just added: its row or tab lights up for a moment ----

const JUST_ADDED_MS = 1500
let justAdded: string | null = null
const justAddedListeners = new Set<() => void>()
const setJustAdded = (id: string | null) => {
  justAdded = id
  for (const l of justAddedListeners) l()
}
export function markJustAdded(viewId: string) {
  setJustAdded(viewId)
  setTimeout(() => justAdded === viewId && setJustAdded(null), JUST_ADDED_MS)
}
export function useJustAdded(viewId: string): boolean {
  return useSyncExternalStore(
    (l) => {
      justAddedListeners.add(l)
      return () => void justAddedListeners.delete(l)
    },
    () => justAdded === viewId
  )
}

// ---- views across installations ----

export interface PlacedView {
  installation: AppInstallation
  view: AppView
}

/** A sidebar view being dragged to another place in the sidebar's views row (its view id). */
export const APP_VIEW_DRAG_TYPE = 'application/x-renshi-app-view'

/** What the sidebar gives a view's logo to drag it among the other views (`useReorderDrag`'s props). */
export interface ViewRowDrag {
  draggable: boolean
  onDragStart: (e: DragEvent) => void
  onDragEnd: () => void
  onDragOver: (e: DragEvent) => void
  onDragLeave: () => void
  onDrop: (e: DragEvent) => void
}

/** Every view, in the order the user dragged them into (`viewOrder`), the others after by installation. */
export function allViews(settings: Settings): PlacedView[] {
  const views = (settings.apps ?? []).flatMap((installation) => installation.views.map((view) => ({ installation, view })))
  const order = settings.viewOrder ?? []
  const rank = (id: string) => {
    const i = order.indexOf(id)
    return i < 0 ? order.length : i
  }
  return views.map((v, i) => ({ v, i })).sort((a, b) => rank(a.v.view.id) - rank(b.v.view.id) || a.i - b.i).map(({ v }) => v)
}

/** The order after dragging `view` before or after `target`, for `app.view.order`. */
export function movedViewOrder(settings: Settings, view: string, target: string, side: 'before' | 'after'): string[] {
  const ids = allViews(settings).map(({ view: v }) => v.id).filter((id) => id !== view)
  const at = ids.indexOf(target)
  if (at < 0) return ids
  ids.splice(side === 'before' ? at : at + 1, 0, view)
  return ids
}

/** A session's project as the views read it, and what their apps declare (`appManifest`: undefined until the apps are read). */
export interface ViewSession {
  project: string
  known: Project | undefined
  manifest: (appId: string) => AppManifest | undefined
}

/** The views in the sidebar, or those in a session: placed in its project's sessions or every session's, where their app can be. */
export const placedViews = (settings: Settings, session?: ViewSession): PlacedView[] =>
  allViews(settings).filter(({ installation, view }) =>
    session ? viewInProject(view, session.project, session.manifest(installation.app), session.known) : view.place === 'sidebar'
  )

/**
 * The views in "All projects" that leave this one out, with why, as the palette says it: their app is made for Git
 * repositories and the project is not one; the user can add it there. A view taken out of the project is not one: the
 * user chose that.
 */
export function unavailableViews(settings: Settings, session: ViewSession): (PlacedView & { why: string })[] {
  return allViews(settings).flatMap(({ installation, view }) => {
    if (view.place !== 'sessions' || viewProjects(view)) return []
    const why = projectNeed(session.manifest(installation.app), session.known)
    return why ? [{ installation, view, why }] : []
  })
}

export const PLACE_NAMES: Record<AppPlace, string> = { sidebar: 'Sidebar', sessions: 'Sessions' }

/** "Sidebar", "Sessions of all projects", "Sessions of acme-shop and help-centre". */
export function placeLabel(view: Pick<AppView, 'place' | 'project' | 'projects'>, projects: Project[]): string {
  if (view.place === 'sidebar') return PLACE_NAMES.sidebar
  const of = viewProjects(view)
  if (!of) return 'Sessions of all projects'
  return `Sessions of ${projectsLabel(of, projects)}`
}

/** The place's icon, next to `placeLabel`. */
export const placeIcon = (view: Pick<AppView, 'place'>): LucideIcon =>
  view.place === 'sidebar' ? PanelLeftIcon : FolderIcon

// ---- the counts views report (setCount): a dot on their logo in the sidebar's views row, the number in its name ----

const counts = new Map<string, number | undefined>()
const countListeners = new Set<() => void>()
let countsVersion = 0
export function setViewCount(slot: string, count: number | undefined) {
  if (counts.get(slot) === count && counts.has(slot)) return
  counts.set(slot, count)
  countsVersion++
  for (const l of countListeners) l()
}
export function useViewCount(slot: string): number | undefined {
  useSyncExternalStore(
    (l) => {
      countListeners.add(l)
      return () => void countListeners.delete(l)
    },
    () => countsVersion
  )
  return counts.get(slot)
}

/** A view's count as its logo's name says it: "99+" past 99. */
export const countLabel = (count: number): string => (count > 99 ? '99+' : String(count))

// ---- what a view's menu asks of App ----

/** Where an installation opened full screen goes back to: a Settings page or the Notifications screen. */
export type AppOpenedFrom = SettingsPageId | 'notification-center'

export interface AppViewActions {
  /** "Edit with the agent": a new session on the app, its latest version in Artifacts and `prompt` (or the start of one) in its composer. */
  edit(installation: AppInstallation, prompt?: string): void
  /**
   * The installation full screen at its home, or at `path` (no view: Add as view waits). Opened from
   * Settings or Notifications, `from` is where to go back to: its app bar starts with "Back to Marketplace",
   * "Back to Settings" or "Back to Notifications" for as long as the visit lasts.
   */
  open(installationId: string, path?: string, from?: AppOpenedFrom): void
  /** "Create app": a new session page whose first message calls the `build-app` skill. */
  build(): void
  /**
   * "App settings": the installation's page in Settings → Apps (`target`: `tab:tools` opens that tab,
   * `CHANGE_KEY_TARGET` its Change key dialog).
   */
  settings(installationId: string, target?: string): void
  /** A view where it lives: its sidebar screen; a sessions view (no one session) full screen, back to Settings. */
  openView(installationId: string, view: AppView): void
}
/** The installation's page with its Change key dialog open (an app's `openAppSettings()`, SDK 1.4). */
export const CHANGE_KEY_TARGET = 'change-key'

let actions: AppViewActions | null = null
export const setAppViewActions = (next: AppViewActions) => void (actions = next)
export const appViewActions = () => actions

/** The installation's name where it tells two apart (several installations of its app); undefined with one. */
export const installationLabel = (settings: Settings, installation: AppInstallation): string | undefined =>
  (settings.apps ?? []).filter((a) => a.app === installation.app).length > 1 ? installation.name : undefined

// ---- the chat on screen (Attach to chat goes there) ----

let chatOnScreen: ChatId | null = null
const chatListeners = new Set<() => void>()
export function setChatOnScreen(chat: ChatId | null) {
  if (chat === chatOnScreen) return
  chatOnScreen = chat
  for (const l of chatListeners) l()
}
export function useChatOnScreen(): ChatId | null {
  return useSyncExternalStore(
    (l) => {
      chatListeners.add(l)
      return () => void chatListeners.delete(l)
    },
    () => chatOnScreen
  )
}
