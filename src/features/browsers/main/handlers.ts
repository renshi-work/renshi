import type { Handlers } from '../../../shared/ipc-contract'
import type { BrowserId } from '../../../shared/core/ids'
import type { Rect } from '../../../shared/core/workspace'
import type { BrowsersCalls } from '../shared'
import type { BrowserController } from './browser'
import { dropHistory, historyPageCount } from './history/store'
import type { SessionBrowsers } from './session-browsers'
import type { WorkspaceBrowser } from './workspace-browser'
import type { Track } from '../../../shared/core/telemetry-events'

/** What the IPC handlers need from the app (the session manager, through index.ts). */
export interface BrowsersHandlersDeps {
  /** The browsers of an open session (throws when it is not open). */
  sessionBrowsers(sessionId: string): SessionBrowsers
  /** A browser of any open session, by its id alone (ids are unique across sessions), with its session's browsers. */
  find(id: BrowserId): { browser: WorkspaceBrowser; session: SessionBrowsers } | undefined
  /** The workspace shows this browser (null: none). */
  show(id: BrowserId | null): void
  /** Where the page and its DevTools sit, and whether the native views hide for an overlay. */
  setBounds(rect: Rect | null): void
  setDevtoolsBounds(rect: Rect | null): void
  setHidden(hidden: boolean): void
  /** The renderer's full screen began or ended (the menu's check). */
  setFullScreen(on: boolean): void
  /** A picture of a browser's page or DevTools while its view is hidden. */
  snapshot(browser: WorkspaceBrowser | undefined, target?: 'page' | 'devtools'): Promise<string | null>
  /** Signs an identity out in every session. */
  clearIdentity(id: string): Promise<void>
  /** Telemetry. */
  track: Track
}

/** Main's side of `window.api.browsers`. */
export function browsersHandlers(deps: BrowsersHandlersDeps): Handlers<BrowsersCalls> {
  const browserOf = (id: BrowserId): WorkspaceBrowser => {
    const found = deps.find(id)
    if (!found) throw new Error('That browser is closed.')
    return found.browser
  }
  /** Acts on the browser's active tab; a failure is only logged (a failed manual navigation already shows Chromium's error page). */
  const act = async (id: BrowserId, fn: (tab: BrowserController) => Promise<void> | void) => {
    try {
      await fn(browserOf(id).current())
    } catch (err) {
      console.warn('Browser action failed:', err instanceof Error ? err.message : err)
    }
  }
  return {
    open: (sessionId, { kind, identity, url, name, view }) => {
      // A view opened again: "Tidemail 2".
      const { id } = deps.sessionBrowsers(sessionId).open({ kind, identity, url, ...(name && { name, numbered: true }) })
      if (view) deps.track('site_view_opened', {})
      return id
    },
    openLink: (sessionId, url, on, prefer) => deps.sessionBrowsers(sessionId).openLink(url, on, prefer).id,
    close(id) {
      deps.find(id)?.session.close(id)
    },
    rename(id, name) {
      const found = deps.find(id)
      if (!found) throw new Error('That browser is closed.')
      found.session.rename(id, name)
    },
    setDriver(id, chatId) {
      const found = deps.find(id)
      if (!found) throw new Error('That browser is closed.')
      found.session.setDriver(id, chatId)
    },
    clearIdentity: (id) => deps.clearIdentity(id),
    handOffDone(id, goOn) {
      const found = deps.find(id)
      if (!found) throw new Error('That browser is closed.')
      found.session.handOffDone(id, goOn)
    },
    show: (id) => deps.show(id),
    setBounds: (rect) => deps.setBounds(rect),
    setHidden: (hidden) => deps.setHidden(hidden),
    setDevtoolsBounds: (rect) => deps.setDevtoolsBounds(rect),
    setFullScreen(on) {
      deps.setFullScreen(on)
      if (on) deps.track('browser_full_screen', {})
    },
    snapshot: (id, target) => deps.snapshot(deps.find(id)?.browser, target),
    devtools: (id, open) => act(id, (tab) => tab.setDevtools(open)),
    newTab(id, url, background) {
      return browserOf(id).tabs.open(url, { typed: !!url, background }).id
    },
    closeTab(id, tabId) {
      browserOf(id).tabs.close(tabId)
    },
    selectTab(id, tabId) {
      browserOf(id).tabs.select(tabId)
    },
    navigate: (id, url) => act(id, (tab) => tab.navigateTyped(url)),
    back: (id) => act(id, (tab) => tab.back()),
    forward: (id) => act(id, (tab) => tab.forward()),
    reload: (id) => act(id, (tab) => tab.reload()),
    viewport: (id, preset) => act(id, (tab) => tab.setViewport(preset)),
    find: (id, request) => act(id, (tab) => (request === 'open' ? tab.openFind() : request ? tab.find(request.query, request.step) : tab.closeFind())),
    zoom: (id, direction) => act(id, (tab) => tab.zoom(direction)),
    print: (id) => act(id, (tab) => tab.print()),
    historyPages: (id) => browserOf(id).historyPages(),
    historyVisits(id, scope, query, opened) {
      if (opened) deps.track('history_opened', { scope })
      return browserOf(id).historyVisits(scope, query)
    },
    historyDelete: (id, scope, deletion) => browserOf(id).deleteHistory(scope, deletion),
    historyCount: (identityId) => historyPageCount(identityId),
    clearHistory: (identityId) => dropHistory(identityId)
  }
}
