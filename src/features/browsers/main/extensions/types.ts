import type { BaseWindow, ContextMenuParams, MenuItem, WebContents } from 'electron'
import type { Emitter } from '../../../../shared/ipc-contract'
import type { BrowserId } from '../../../../shared/core/ids'
import type { Track } from '../../../../shared/core/telemetry-events'
import type { BrowserExtensionsEvents, BrowserExtensionsState, IdentityExtension } from '../../shared'
import type { BrowserSettings } from '../identities/types'

/** The settings actions the extensions apply (src/main/settings `applySettingsAction`, through the host). */
export type ExtensionSettingsAction =
  | { type: 'extension.set'; identity: string; id: string; change: { off?: boolean; pinned?: boolean; agents?: boolean } }
  | { type: 'extension.save'; identity: string; extension: IdentityExtension }
  | { type: 'extension.remove'; identity: string; id: string }

/**
 * What the extensions need from the app (built in src/main/sessions/manager.ts). Electron itself is reached only
 * through `electron.ts` of this folder, so the parts are tested in Node on fakes.
 */
export interface ExtensionsHost {
  /** The identities, their extensions and the projects, as settings hold them now. */
  settings(): BrowserSettings
  /** `applySettingsAction`: throws a readable message when refused. */
  apply(action: ExtensionSettingsAction): void
  readonly emit: Emitter<BrowserExtensionsEvents>
  readonly track: Track
  /** Where the identities' extensions are unpacked: `<userData>/browser-extensions` (`<identity>/<id>/<version>/`). */
  readonly folder: string
  /** The names of the projects an identity is given to, for the consent's "in harbour-ops and harbourline-website". */
  projectNames(identity: string): string[]
  /** The OS's folder picker (Load unpacked); null when the user cancels it. */
  pickFolder(): Promise<string | null>
  /**
   * Opens `url` (a web page or an extension's) in a tab of a browser on the identity: `browserId` when given and open,
   * else one no chat drives in the session on screen, else a new one there (no session on screen: refused with a
   * readable message). The browser it opened in.
   */
  openTab(identity: string, url: string, browserId?: BrowserId): BrowserId
  /** The browser a page belongs to (the store's tab where "Add to Chrome" was pressed), or null. */
  browserOf(wc: WebContents): BrowserId | null
}

/**
 * The browser whose tabs an extension's `chrome.tabs.create` / `chrome.windows.create` open in: the identity's browser
 * used last (Renshi has no windows of its own for extensions: a window an extension opens is a tab).
 */
export interface ExtensionsOwner {
  readonly window: BaseWindow
  /** Opens a tab on `url` in that browser and shows it; its contents. */
  openTab(url: string): WebContents
  /** A chat controls the browser (it has a driver): extensions open no tab there. */
  controlled(): boolean
  /** The browser closed: it is no owner any more. */
  closed(): boolean
}

/**
 * What one browser's tabs tell its identity's extensions (`WorkspaceBrowserHost.extensions`): none for a Private or a
 * legacy browser. Made by `BrowserExtensions.forTabs`.
 */
export interface TabExtensions {
  /**
   * Resolves once the identity's extensions are loaded: a tab's first page waits, so `document_start` content scripts
   * reach it. Null: nothing to wait for (no extension to load), the page loads at once.
   */
  readonly ready: Promise<void> | null
  /** A tab opened: extensions see it in `chrome.tabs` (`select` brings it to the front for `chrome.tabs.update`). */
  tabOpened(wc: WebContents, select: () => void): void
  /** The active tab changed (`chrome.tabs.onActivated`). */
  tabSelected(wc: WebContents): void
  /** The tab is now in a browser a chat controls (`on`), or no longer: the walls go up or down in it. */
  controlled(wc: WebContents, on: boolean): void
  /** What the toolbar shows for the active tab (`BrowserState.extensions`). */
  state(active: WebContents | null, controlled: boolean): BrowserExtensionsState
  /** The extensions' `chrome.contextMenus` items for a right-click in the tab, none of one hidden there (main/page-menu.ts). */
  menuItems(wc: WebContents, params: ContextMenuParams, controlled: boolean): MenuItem[]
  /** The toolbar's state changed (an icon, a badge, the popup, an extension loaded): `listener` sends the browser's state again. */
  onChange(listener: () => void): () => void
}
