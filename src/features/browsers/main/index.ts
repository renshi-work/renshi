/** The Browsers feature in main: what the rest of main may use (see ../CLAUDE.md). */
export { SessionBrowsers, type SessionBrowsersHost } from './session-browsers'
export { BROWSER_QUIET_MS, ChatBrowsers, type ChatBrowsersHost } from './chat-browsers'
export { AgentBrowsers, type BrowserRequest } from './agent-browsers'
export { WorkspaceBrowser, type WorkspaceBrowserHost } from './workspace-browser'
export { BrowserController, nextZoom } from './browser'
export { BrowserViews } from './browser-views'
export { WindowBrowsers, type WindowBrowsersHost } from './window-browsers'
export { PlaywrightBridge, type BrowserTarget } from './playwright'
export { registerBrowserTools, type BrowserToolsContext } from './tools'
export { extensionAsksOf, requestBrowserExtension, type ExtensionAskHost, type ExtensionAsksDeps } from './extension-asks'
export { agentBrowserKinds, bookmarksLines, browserBriefing, extensionsLines, identityExtensionFacts, type BrowserBriefingInput } from './briefing'
export { browsersHandlers, type BrowsersHandlersDeps } from './handlers'
export {
  BrowserExtensions,
  browserExtensionsHandlers,
  type BrowserExtensionsHandlersDeps,
  type ExtensionSettingsAction,
  type ExtensionsHost,
  type ExtensionsOwner,
  type TabExtensions
} from './extensions'
export { clearPartition } from './electron'
export {
  ChromeImports,
  chromeImportHandlers,
  type ChromeImportHost,
  type ChromeImportInstaller,
  type ChromeImportSettingsAction,
  type ChromeReader
} from './chrome-import'
export { identityCookies } from './chrome-import/electron'
export { createChromeReader, devChromeRoot } from './chrome-import/read'
export { chromeUserAgent } from './user-agent'
export { dropHistory, dropProjectHistory, importVisits, onHistoryChange, setHistoryRoot } from './history/store'
export {
  configureIdentity,
  createIdentity,
  deleteIdentity,
  describeIdentity,
  identityUsed,
  openLinksIn,
  projectIdentities,
  removeIdentity,
  renameIdentity,
  useIdentity
} from './identities/settings'
export { checkBookmarkUrl, mergeBookmarks, moveBookmark, removeBookmark, setBookmark, type MergedBookmark } from './identities/bookmarks'
export { recordImport, removeExtension, saveExtension, setExtension } from './identities/extensions'
export { addSiteView, removeSiteView, renameSiteView } from './identities/site-views'
export type { BrowserProjectSettings, BrowserSettings } from './identities/types'
