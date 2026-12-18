import type { BrowserWindow } from 'electron'
import type { BrowserId } from '../../../shared/core/ids'
import { identityPartition, type BrowserState, type ZoomDirection } from '../shared'
import { BrowserViews } from './browser-views'
import { clearPartition, focusedContents } from './electron'
import type { BrowserExtensions } from './extensions'
import { dropHistory } from './history/store'
import type { BrowserSettings } from './identities/types'
import type { SessionBrowsers } from './session-browsers'
import type { WorkspaceBrowser } from './workspace-browser'

/** What the window's browsers need from the app: its open sessions and which one is on screen. */
export interface WindowBrowsersHost {
  /** Every open session, with its browsers. */
  sessions(): Iterable<{ id: string; browsers: SessionBrowsers }>
  /** The session on screen, or null (home, Settings…). */
  activeSessionId(): string | null
  /** A browser's state for the renderer (`browsers:state`). */
  emitState(sessionId: string, browserId: BrowserId, state: BrowserState | null): void
  /** What the menu shows may have changed (the page on screen). */
  menuChanged(): void
  settings(): BrowserSettings
  /** The identities' Chrome extensions (main/extensions), made by the session manager; absent in the tests. */
  readonly extensions?: BrowserExtensions
}

/**
 * The browsers of every open session as the app window holds them: their native views, the one the workspace shows,
 * the zoom keys on a focused page, and identities deleted or signed out everywhere.
 */
export class WindowBrowsers {
  readonly views: BrowserViews
  /** The browser the workspace shows, whatever chat is active. */
  private shown: BrowserId | null = null
  /** The browser on screen fills the window (the renderer's full screen; the Browser menu's check). */
  fullScreen = false
  /** The identities known when the settings last changed (to tell which ones were deleted). */
  private knownIdentities: Set<string>
  /** The identities' Chrome extensions, app-wide: loaded into an identity's partition with its first browser. */
  readonly extensions: BrowserExtensions | null

  constructor(
    win: BrowserWindow,
    private host: WindowBrowsersHost
  ) {
    this.views = new BrowserViews(win, {
      sources: () => this.all().map((b) => ({ tabs: b.tabsIfOpen, onScreen: this.onScreen(b) })),
      anyActive: () => this.host.activeSessionId() !== null,
      laidOut: () => this.closeHiddenPopup()
    })
    this.knownIdentities = new Set(host.settings().browserIdentities.map((i) => i.id))
    this.extensions = host.extensions ?? null
  }

  /**
   * An extension's popup belongs over its tab's page: once that page is not on screen (another tab or browser shown,
   * its session left, the views hidden under a Renshi menu or dialog), the popup closes.
   */
  private closeHiddenPopup() {
    const runtime = this.extensions?.runtime
    const tab = runtime?.popupTab()
    if (tab && !this.views.visibleViews().some((view) => view.webContents === tab)) runtime?.closePopup()
  }

  private all(): WorkspaceBrowser[] {
    return [...this.host.sessions()].flatMap((s) => s.browsers.list())
  }

  private find(id: BrowserId): WorkspaceBrowser | undefined {
    for (const session of this.host.sessions()) if (session.browsers.has(id)) return session.browsers.get(id)
    return undefined
  }

  /** The workspace shows this browser (null: none): its pages open if they were not, and its active tab comes up. */
  show(id: BrowserId | null) {
    const browser = id ? this.find(id) : undefined
    this.shown = browser?.id ?? null
    this.host.menuChanged()
    if (browser) {
      // Re-adding an attached view raises it above its siblings.
      this.views.raise(browser.current().view)
      this.host.emitState(browser.sessionId, browser.id, browser.state())
    }
    this.views.layout()
  }

  setFullScreen(on: boolean) {
    if (this.fullScreen === on) return
    this.fullScreen = on
    this.host.menuChanged()
  }

  /** The interface reloaded, without its panel's cleanups: none is shown nor placed until it says so. The pages stay open. */
  reset() {
    this.shown = null
    this.fullScreen = false
    this.views.reset()
    this.host.menuChanged()
  }

  /** The browser is the one the workspace of the session on screen shows. */
  onScreen(browser: WorkspaceBrowser): boolean {
    return this.host.activeSessionId() === browser.sessionId && this.shown === browser.id
  }

  /** A browser's page is on screen (the menu's page and find items). */
  pageOnScreen(): boolean {
    const shown = this.shown ? this.find(this.shown) : undefined
    return !!shown && this.onScreen(shown)
  }

  /** The browser the workspace shows while this session is on screen (the user's "Screenshot the page"). */
  shownIn(sessionId: string): WorkspaceBrowser | undefined {
    const shown = this.shown ? this.find(this.shown) : undefined
    return shown && shown.sessionId === sessionId && this.onScreen(shown) ? shown : undefined
  }

  /**
   * ⌃⇧Q (the menu's "Add Selection to Chat"): the shown browser of the session on screen reads the selection of its
   * active tab's focused frame, when that page has the keyboard and its agent does not act in it.
   */
  addFocusedSelection(): boolean {
    const shown = this.shown ? this.find(this.shown) : undefined
    return !!shown && this.onScreen(shown) && shown.addFocusedSelection(focusedContents())
  }

  /**
   * The zoom keys: a focused page (or its DevTools) zooms itself. Returns false when no page has focus: the renderer
   * then zooms the browser whose panel has focus, else the app.
   */
  zoomFocused(direction: ZoomDirection): boolean {
    const focused = focusedContents()
    if (!focused) return false
    for (const browser of this.all()) {
      for (const tab of browser.tabsIfOpen?.all ?? []) {
        if (tab.view.webContents === focused) {
          tab.zoom(direction)
          return true
        }
        const devtools = tab.devtoolsView?.webContents
        if (devtools === focused) {
          devtools.setZoomLevel(direction === 'reset' ? 0 : devtools.getZoomLevel() + (direction === 'in' ? 0.5 : -0.5))
          return true
        }
      }
    }
    return false
  }

  /** The settings changed: a deleted identity's browsers close in every session and its stored sign-ins and history go. */
  identitiesChanged(settings: BrowserSettings) {
    const now = new Set(settings.browserIdentities.map((i) => i.id))
    const gone = [...this.knownIdentities].filter((id) => !now.has(id))
    this.knownIdentities = now
    this.extensions?.settingsChanged(settings)
    if (!gone.length) return
    for (const session of this.host.sessions()) session.browsers.closeOrphans(now)
    for (const id of gone) {
      void clearPartition(identityPartition(id)).catch(() => {})
      dropHistory(id)
    }
  }

  /** Signs an identity out everywhere: its stored data goes, and its open browsers reload signed out. */
  async clearIdentity(id: string) {
    await clearPartition(identityPartition(id))
    for (const browser of this.all()) {
      if (browser.meta.identity !== id) continue
      for (const tab of browser.tabsIfOpen?.all ?? []) void tab.reload().catch(() => {})
    }
  }
}
