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
export { agentBrowserKinds, bookmarksLines, browserBriefing, type BrowserBriefingInput } from './briefing'
export { browsersHandlers, type BrowsersHandlersDeps } from './handlers'
export { clearPartition } from './electron'
export { dropHistory, dropProjectHistory, onHistoryChange, setHistoryRoot } from './history/store'
export {
  configureIdentity,
  createIdentity,
  deleteIdentity,
  describeIdentity,
  identityAccess,
  identityUsed,
  projectIdentities,
  removeIdentity,
  renameIdentity,
  useIdentity
} from './identities/settings'
export { checkBookmarkUrl, moveBookmark, removeBookmark, setBookmark } from './identities/bookmarks'
export type { BrowserProjectSettings, BrowserSettings } from './identities/types'
export { agentOverlayCommand } from './agent-overlay'
