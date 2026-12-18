import type { ContextMenuParams, WebContents, WebFrameMain } from 'electron'
import type { ChatId } from '../../../shared/core/ids'
import { isWebUrl } from '../../../shared/core/links'
import type { CaptureBrowser, ClipBrowser } from '../../captures/shared'
import type { CaptureSource } from '../../captures/main'
import {
  browserName,
  browserPartition,
  identityPageSettings,
  type BrowserState,
  type HistoryDeletion,
  type HistoryScope,
  type IdentityPageSettings,
  type SessionBrowser
} from '../shared'
import type { BrowserController } from './browser'
import type { BrowserViews } from './browser-views'
import { BrowserTabs } from './browser-tabs'
import type { ExtensionsOwner, TabExtensions } from './extensions/types'
import { clearAuthCache, popupMenu, setSpellcheckLanguage } from './electron'
import { deleteHistory, historyPages, historyVisits, PRIVATE_HISTORY, recordVisit, retitleVisit, setFavicon, warmHistory } from './history/store'
import type { BrowserSettings } from './identities/types'
import { pageMenu } from './page-menu'
import type { SessionTabs } from './playwright'

/** What a session's browsers need from the session and the app around them (one host per session, see sessions/session.ts). */
export interface WorkspaceBrowserHost {
  /** The session: its id, project, environment and start page, read when needed. */
  readonly session: { readonly id: string; readonly project: string; readonly startUrl?: string }
  /** The identities' settings, as they are now. */
  settings(): BrowserSettings
  /** The credentials the environment's HTTP sign-ins give `url` (basic / digest), null when none applies. */
  httpCredentials(url: string): { username: string; password: string } | null
  /** What the environment's HTTP sign-ins are now (a key: when it changes, the answered credentials are forgotten). */
  signInsKey(): string
  /** Its downloads are heard from its first page on (features/downloads). */
  watchDownloads(partition: string): void
  /** The window's native views (one per tab). */
  readonly views: BrowserViews
  /** The workspace of the session on screen shows this browser. */
  onScreen(browser: WorkspaceBrowser): boolean
  /** Its state changed (null: it closed): to the renderer. */
  stateChanged(browser: WorkspaceBrowser, state: BrowserState | null): void
  /** "Comment on This Element" in the page's menu. */
  comment(browser: WorkspaceBrowser, point: { x: number; y: number }): void
  /** "Add Image to Chat" in the page's menu: the image at `srcURL` (its `alt` text), read in `frame`. */
  addImage(browser: WorkspaceBrowser, image: { srcURL: string; alt?: string; frame: WebFrameMain | null }): void
  /** "Add Selection to Chat" in the page's menu or ⌃⇧Q: the selection of `frame` (null: the focused frame). */
  addSelection(browser: WorkspaceBrowser, frame: WebFrameMain | null): void
  /** "Take Screenshot" in the page's menu. */
  takeScreenshot(): void
  /** The computer's default browser's name, for the menu's "Open Link in ‹browser›". */
  defaultBrowserName(): Promise<string | null>
  /** Spelling follows the identity's language off macOS (macOS finds the language by itself). */
  readonly spellcheck: boolean
  /**
   * The identity's Chrome extensions, for a browser on it (`BrowserExtensions.forTabs`); absent in the tests' hosts.
   * `owner`: this browser, where the tabs the extensions open go while it is the identity's last one used.
   */
  extensions?(identity: string, owner: ExtensionsOwner): TabExtensions
  /** A Private browser's tabs are made (`BrowserExtensions.forPrivate`): on a store extension's page they say it has none. */
  privateStore?(partition: string): void
}

/**
 * One browser of a session (a tab of its workspace): its pages (`BrowserTabs`, created on first use), on a private,
 * identity or legacy partition, and at most one driving chat. The user acts on it from the workspace; the driver's
 * agent through Playwright MCP.
 */
export class WorkspaceBrowser {
  private browserTabs: BrowserTabs | null = null
  /** Called with every tab that opens (the agent's browser tools adopt them). */
  private tabListeners = new Set<(wc: WebContents) => void>()
  /** The HTTP sign-ins the browser last answered with (see syncSignIns). */
  private signInsKey: string | null = null
  /** Its identity's Chrome extensions, once its pages are made (none on a Private or legacy browser). */
  private extensions: TabExtensions | null = null

  constructor(
    readonly meta: SessionBrowser,
    private host: WorkspaceBrowserHost
  ) {
    // Read now, so the address bar's first focus finds it loaded.
    warmHistory(this.historyKey)
  }

  get id() {
    return this.meta.id
  }

  /** The session it belongs to. */
  get sessionId(): string {
    return this.host.session.id
  }

  get partition(): string {
    return browserPartition(this.meta)
  }

  get name(): string {
    return browserName(this.meta, this.host.settings())
  }

  /** How a capture made in it names it. */
  get capture(): CaptureBrowser {
    return { name: this.name, kind: this.meta.kind }
  }

  get driver(): ChatId | undefined {
    return this.meta.driver
  }

  /** How a clip made in it names it: its id, name and identity (with the identity's name) as they are now. */
  get clip(): ClipBrowser {
    const identity = this.meta.kind === 'identity' ? this.meta.identity : undefined
    const identityName = identity ? this.host.settings().browserIdentities.find((i) => i.id === identity)?.name : undefined
    return { id: this.id, name: this.name, ...(identity && { identity }), ...(identityName && { identityName }) }
  }

  /** What the session's captures (features/captures) act on: its name and kind, its driver, its tabs' captures. */
  captureSource(): CaptureSource {
    // eslint-disable-next-line @typescript-eslint/no-this-alias
    const browser = this
    return {
      get capture() {
        return browser.capture
      },
      get driver() {
        return browser.driver
      },
      get clip() {
        return browser.clip
      },
      current: () => browser.current().captures,
      openTabs: () => (browser.browserTabs?.all ?? []).map((tab) => tab.captures)
    }
  }

  /** Its pages, when it has been used. */
  get tabsIfOpen(): BrowserTabs | null {
    return this.browserTabs
  }

  /** Its pages, created on first use (the session's downloads listen to the partition). */
  get tabs(): BrowserTabs {
    if (this.browserTabs) return this.browserTabs
    const { host } = this
    host.watchDownloads(this.partition)
    const identity = this.meta.kind === 'identity' && !this.meta.legacyPartition ? this.meta.identity : undefined
    // The browser extensions open tabs in while it is their identity's one used last: these pages, while they last.
    let made: BrowserTabs | null = null
    const owner: ExtensionsOwner = {
      window: host.views.window,
      openTab: (url) => this.tabs.open(url).view.webContents,
      controlled: () => !!this.meta.driver,
      closed: () => !!made && this.browserTabs !== made
    }
    const extensions = identity && host.extensions ? host.extensions(identity, owner) : null
    this.extensions = extensions
    if (this.meta.kind === 'private' && !this.meta.legacyPartition) host.privateStore?.(this.partition)
    const tabs = new BrowserTabs(this.partition, {
      extensions,
      onState: (state) => host.stateChanged(this, state),
      attach: (view) => host.views.attach(view),
      detach: (view) => host.views.detach(view),
      raise: (view) => {
        if (host.onScreen(this)) host.views.raise(view)
      },
      onDevtools: (view, open) => host.views.setDevtoolsView(view, open),
      onTabOpened: (tab) => {
        for (const listener of this.tabListeners) listener(tab.view.webContents)
      },
      httpCredentials: (url) => {
        this.signInsKey = host.signInsKey()
        return host.httpCredentials(url)
      },
      pageSettings: () => this.pageSettings(),
      contextMenu: (tab, params) => void this.contextMenu(tab, params),
      onVisit: ({ url, title, typed }) =>
        recordVisit(this.historyKey, { url, title, project: host.session.project, typed, agent: !typed && this.agentActive }),
      onVisitTitle: (id, title) => retitleVisit(this.historyKey, id, title),
      onFavicon: (pageUrl, dataUrl) => setFavicon(this.historyKey, pageUrl, dataUrl)
    })
    this.browserTabs = made = tabs
    this.browserTabs.setControlled(!!this.meta.driver)
    this.applySpellcheck()
    return this.browserTabs
  }

  /** Whose history its visits go in: its identity's, else the Private one (read per project). */
  get historyKey(): string {
    return this.meta.kind === 'identity' && this.meta.identity ? this.meta.identity : PRIVATE_HISTORY
  }

  historyPages() {
    return historyPages(this.historyKey, this.host.session.project)
  }

  historyVisits(scope: HistoryScope, query: string) {
    return historyVisits(this.historyKey, this.host.session.project, scope === 'all', query)
  }

  deleteHistory(scope: HistoryScope, deletion: HistoryDeletion) {
    return deleteHistory(this.historyKey, this.host.session.project, scope === 'all', deletion)
  }

  /** What its identity gives its pages (a private browser: nothing, the computer's). */
  private pageSettings(): IdentityPageSettings {
    if (this.meta.kind !== 'identity') return {}
    return identityPageSettings(this.host.settings().browserIdentities.find((i) => i.id === this.meta.identity))
  }

  /** The settings changed: its open tabs follow their identity's page settings. */
  syncPageSettings() {
    this.browserTabs?.applyPageSettings(this.pageSettings())
    if (this.browserTabs) this.applySpellcheck()
  }

  /**
   * Spelling in its fields follows the identity's language, else the computer's. macOS always uses its own checker,
   * which finds the language by itself; elsewhere Chromium's dictionaries are downloaded on first use.
   */
  private applySpellcheck() {
    if (this.host.spellcheck) setSpellcheckLanguage(this.partition, this.pageSettings().language)
  }

  /** The page's right-click menu (page-menu.ts). None while the agent acts in it: its own right-clicks would open one. */
  private async contextMenu(tab: BrowserController, params: ContextMenuParams) {
    if (this.agentActive) return
    const defaultBrowser = isWebUrl(params.linkURL) ? await this.host.defaultBrowserName() : null
    if (tab.closed) return
    popupMenu(
      pageMenu(tab, params, {
        openTab: (url) => void this.tabs.open(url, { background: true }),
        comment: (point) => this.host.comment(this, point),
        addImage: (_point, srcURL) => this.host.addImage(this, { srcURL, alt: params.altText, frame: params.frame }),
        addSelection: () => this.host.addSelection(this, params.frame),
        screenshot: () => this.host.takeScreenshot(),
        defaultBrowser,
        extensionItems: this.extensions?.menuItems(tab.view.webContents, params, !!this.meta.driver) ?? []
      })
    )
  }

  /** Its driver changed (`SessionBrowsers.setDriver`): its extensions without agent access are walled off while a chat drives. */
  driverChanged() {
    this.browserTabs?.setControlled(!!this.meta.driver)
  }

  /**
   * ⌃⇧Q in its active tab: the focused frame's selection as a clip. Nothing while its agent acts in it (as the page's
   * menu), nor when that tab's page does not have the keyboard. Returns whether it was read.
   */
  addFocusedSelection(focused: WebContents | null): boolean {
    const tab = this.browserTabs?.active
    if (this.agentActive || !tab || tab.closed || !focused || tab.view.webContents !== focused) return false
    this.host.addSelection(this, focused.focusedFrame)
    return true
  }

  /** The active tab; when every tab was closed (the agent's browser_close), a new one on the session's start page. */
  current(): BrowserController {
    return this.tabs.current(this.host.session.startUrl || 'about:blank')
  }

  state(): BrowserState | null {
    return this.browserTabs?.state() ?? null
  }

  /** The page belongs to one of its tabs (downloads are routed by the page that started them). */
  owns(wc: WebContents): boolean {
    return !!this.browserTabs?.byContents(wc)
  }

  /** The agent is using it now (its downloads count as the agent's). */
  get agentActive(): boolean {
    return !!this.browserTabs?.agentActive
  }

  setAgent(active: boolean) {
    this.browserTabs?.setAgent(active)
  }

  /** Its tabs as a Playwright MCP server sees them (see playwright.ts). */
  sessionTabs(): SessionTabs {
    return {
      tabs: () => this.tabs.all.map((t) => t.view.webContents),
      current: () => this.current().view.webContents,
      open: () => this.tabs.open().view.webContents,
      activate: (wc) => {
        const tab = this.tabs.byContents(wc)
        if (tab) this.tabs.select(tab.id)
      },
      onTabOpened: (listener) => {
        this.tabListeners.add(listener)
        return () => this.tabListeners.delete(listener)
      }
    }
  }

  /**
   * Chromium keeps the credentials a site accepted and sends them again without asking: when the
   * environment's sign-ins (or the variables they read) change, forget them so the next challenge
   * gets the new ones, and a removed sign-in stops being sent.
   */
  syncSignIns() {
    if (this.signInsKey === null) return
    const key = this.host.signInsKey()
    if (key === this.signInsKey) return
    this.signInsKey = key
    clearAuthCache(this.partition)
  }

  /** Tears its pages down (the partition and its storage are the caller's business). */
  dispose() {
    this.tabListeners.clear()
    this.browserTabs?.dispose()
    this.browserTabs = null
    this.extensions = null
    this.host.stateChanged(this, null)
  }
}
