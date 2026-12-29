import { defineContract } from '../../../shared/ipc-contract'
import type { BrowserId, ChatId } from '../../../shared/core/ids'
import type { Rect } from '../../../shared/core/workspace'
import type { BrowserKind, BrowserState, HistoryDeletion, HistoryPage, HistoryScope, HistoryVisit, LinkBrowser, ViewportPreset, ZoomDirection } from './types'

export type * from './types'
export type * from './extensions'
export type * from './chrome-import'
export { chromeImportContract, CHROMIUM_BROWSERS, chromiumBrowserName, isGoogleHost } from './chrome-import'
export {
  browserExtensionsContract,
  CHROME_WEB_STORE_URL,
  EXTENSION_ASK_ANSWERS,
  EXTENSION_ID,
  hiddenFromAgents,
  isExtensionAsk,
  MAIN_ONLY_EXTENSION_ACTIONS,
  storeExtensionId
} from './extensions'
export { agentAccessWarning, extensionAgentWords, nameList as extensionNameList, PASSWORD_MANAGERS } from './extension-copy'
export {
  AGENT_BOOKMARKS,
  agentBookmarks,
  bookmarksOf,
  browserBaseName,
  browserLabel,
  browserName,
  browserPartition,
  cleanBrowserName,
  identityPartition,
  nextOrdinal,
  pageLabel,
  PRIVATE_BOOKMARKS,
  sameKind,
  siteViewOf
} from './browsers'
export {
  acceptLanguage,
  checkLanguage,
  checkTimeZone,
  describePageSettings,
  identityPageSettings,
  LANGUAGES,
  languageLabel,
  timeZoneLabel,
  timeZones
} from './identity-settings'
export { storedLinksOpenIn } from './links-open-in'
export { hasLegacyProjectIdentities, historyFolderName, lastUseByProject, migrateProjectIdentities, type IdentityLastUse } from './identity-migration'

/** What the find row asks: open it, search `query` (from the first match, or the next / previous one), or close it (null). */
export type BrowserFindRequest = { query: string; step?: 'next' | 'previous' } | 'open' | null

/** What the renderer asks of main about the session browsers, their history and the identities' sign-ins: `window.api.browsers`. */
export interface BrowsersCalls {
  /**
   * Opens a browser in the session (the user's own, on `url` or the environment's); it goes last among the browsers.
   * `name`: its name, made unique in the session ("Tidemail 2"). `view`: the site view it opens (`SiteView.id`, counted).
   */
  open(sessionId: string, options: { kind: BrowserKind; identity?: string; url?: string; name?: string; view?: string }): Promise<BrowserId>
  /**
   * Opens a link in the session, on Private or an identity (given to the project or not): a new tab of the user's own
   * browser on it (`prefer` when it is one), else a new browser. Never in one a chat drives. Its id, to show it.
   */
  openLink(sessionId: string, url: string, on: LinkBrowser, prefer?: BrowserId): Promise<BrowserId>
  /** Closes a browser: its tabs go; a private one's storage with them. */
  close(browserId: BrowserId): Promise<void>
  /** Names a browser ("" goes back to its number). */
  rename(browserId: BrowserId, name: string): Promise<void>
  /** Hands a browser to a chat (its agent's browser tools then act on it), or takes it back (null). */
  setDriver(browserId: BrowserId, chatId: ChatId | null): Promise<void>
  /** Signs a browser identity out everywhere: its stored sign-ins go and its open browsers reload. */
  clearIdentity(identityId: string): Promise<void>
  /**
   * The sign-in hand-off's card (`SessionBrowser.handOff`, 5c–5e) is done: `goOn` gives the browser back to the chat
   * that asked and tells its agent to go on; else the card goes and the browser stays as it is.
   */
  handOffDone(browserId: BrowserId, goOn: boolean): Promise<void>
  /** The browser the workspace shows now (null: none); its active tab's view goes on top. */
  show(browserId: BrowserId | null): void
  /** Where the page sits in the window (CSS px; null while no browser panel is mounted). */
  setBounds(rect: Rect | null): void
  /** Hides the native browser view so app overlays (dialogs, menus) can draw over its area. */
  setHidden(hidden: boolean): void
  /** Where the DevTools view sits (null while the browser panel shows none). */
  setDevtoolsBounds(rect: Rect | null): void
  /** The browser on screen fills the window or no longer does (the renderer's full screen): the Browser menu's check. */
  setFullScreen(on: boolean): void
  /** JPEG data URL of the browser's page (or its DevTools), shown in place of the view while it is hidden. */
  snapshot(browserId: BrowserId, target?: 'page' | 'devtools'): Promise<string | null>
  /** Opens or closes Chrome DevTools for the browser's page. */
  devtools(browserId: BrowserId, open: boolean): Promise<void>
  /** Opens a tab (blank, or on `url`, which the user chose) in the browser and shows it (`background`: behind); its id. */
  newTab(browserId: BrowserId, url?: string, background?: boolean): Promise<string>
  closeTab(browserId: BrowserId, tabId: string): Promise<void>
  selectTab(browserId: BrowserId, tabId: string): Promise<void>
  navigate(browserId: BrowserId, url: string): Promise<void>
  back(browserId: BrowserId): Promise<void>
  forward(browserId: BrowserId): Promise<void>
  reload(browserId: BrowserId): Promise<void>
  viewport(browserId: BrowserId, preset: ViewportPreset): Promise<void>
  find(browserId: BrowserId, request: BrowserFindRequest): Promise<void>
  zoom(browserId: BrowserId, direction: ZoomDirection): Promise<void>
  print(browserId: BrowserId): Promise<void>
  /** The browser's history as pages (this project first), for the address bar and the new-tab page, with each site's icon. */
  historyPages(browserId: BrowserId): Promise<{ pages: HistoryPage[]; favicons: Record<string, string> }>
  /** The browser's visits, newest first, in `scope`, matching `query` (words of the title or address); `opened`: the view just opened (counted once). */
  historyVisits(
    browserId: BrowserId,
    scope: HistoryScope,
    query: string,
    opened?: boolean
  ): Promise<{ visits: HistoryVisit[]; favicons: Record<string, string>; more: boolean }>
  historyDelete(browserId: BrowserId, scope: HistoryScope, deletion: HistoryDeletion): Promise<void>
  /** How many pages an identity's history holds, every project together. */
  historyCount(identityId: string): Promise<number>
  /** Clears an identity's history in every project (its sign-ins stay). */
  clearHistory(identityId: string): Promise<void>
}

export interface BrowsersEvents {
  /** A browser's state changed (null: it closed). */
  state: { sessionId: string; browserId: BrowserId; state: BrowserState | null }
  /** "Comment on This Element" in the page's right-click menu, at `point` of the view. */
  comment: { browserId: BrowserId; point: { x: number; y: number } }
  /** A history changed (a visit, a deletion): views showing it read it again. */
  history: { identity?: string }
}

export const browsersContract = defineContract<BrowsersCalls, BrowsersEvents>('browsers', {
  calls: {
    open: 'invoke',
    openLink: 'invoke',
    close: 'invoke',
    rename: 'invoke',
    setDriver: 'invoke',
    clearIdentity: 'invoke',
    handOffDone: 'invoke',
    show: 'send',
    setBounds: 'send',
    setHidden: 'send',
    setDevtoolsBounds: 'send',
    setFullScreen: 'send',
    snapshot: 'invoke',
    devtools: 'invoke',
    newTab: 'invoke',
    closeTab: 'invoke',
    selectTab: 'invoke',
    navigate: 'invoke',
    back: 'invoke',
    forward: 'invoke',
    reload: 'invoke',
    viewport: 'invoke',
    find: 'invoke',
    zoom: 'invoke',
    print: 'invoke',
    historyPages: 'invoke',
    historyVisits: 'invoke',
    historyDelete: 'invoke',
    historyCount: 'invoke',
    clearHistory: 'invoke'
  },
  events: { state: true, comment: true, history: true }
})
