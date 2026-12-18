import { randomUUID } from 'node:crypto'
import type { ContextMenuParams, WebContents, WebContentsView, WebContentsViewConstructorOptions } from 'electron'
import type { BrowserState, IdentityPageSettings } from '../shared'
import { BrowserController } from './browser'
import type { TabExtensions } from './extensions/types'

/** What a chat's tabs need from the chat and the window. */
export interface BrowserTabsHost {
  /** The tabs or the active tab changed. */
  onState(state: BrowserState): void
  /** A tab's view was created; it goes in the window under the active one. */
  attach(view: WebContentsView): void
  detach(view: WebContentsView): void
  /** The active tab changed; its view must be on top. */
  raise(view: WebContentsView): void
  onDevtools(view: WebContentsView, open: boolean): void
  /** A tab appeared, whoever opened it; the agent's browser tools pick it up. */
  onTabOpened(tab: BrowserController): void
  /** See BrowserTabHost.httpCredentials. */
  httpCredentials(url: string): { username: string; password: string } | null
  /** See BrowserTabHost.pageSettings. */
  pageSettings(): IdentityPageSettings
  /** See BrowserTabHost.contextMenu. */
  contextMenu(tab: BrowserController, params: ContextMenuParams): void
  /** See BrowserTabHost.onVisit. */
  onVisit(visit: { url: string; title: string; typed: boolean }): string | null
  onVisitTitle(id: string, title: string): void
  onFavicon(pageUrl: string, dataUrl: string): void
  /** Its identity's Chrome extensions (main/extensions); none on a Private or legacy browser. */
  readonly extensions?: TabExtensions | null
}

/**
 * A chat's browser tabs. They share the chat's partition (cookies,
 * storage), like the tabs of one browser profile. The user and the agent see
 * the same tabs; the toolbar, comments, recordings and DevTools act on the
 * active one.
 */
export class BrowserTabs {
  private tabs: BrowserController[] = []
  private activeId: string | null = null
  private disposed = false
  /** The only tab is being closed: its blank successor is open, itself not gone yet. */
  private swapping = false
  /** The agent is using the browser (see ChatBrowsers.using). */
  private agent = false
  /** A chat controls the browser (it has a driver): its extensions without agent access are walled off in every tab. */
  private controlled = false
  private offExtensions: () => void

  constructor(
    /** Electron partition of the chat's browser, e.g. `persist:vqa-<session>-<chat>` (saved by vQA, the name kept). */
    private partition: string,
    private host: BrowserTabsHost
  ) {
    // The toolbar's extensions changed (an icon, a badge, the popup, one loaded or pinned).
    this.offExtensions = host.extensions?.onChange(() => this.emit()) ?? (() => {})
  }

  get all(): readonly BrowserController[] {
    return this.tabs
  }

  /** The agent is using the browser now (its downloads are counted as the agent's). */
  get agentActive(): boolean {
    return this.agent
  }

  get active(): BrowserController | null {
    return this.tabs.find((t) => t.id === this.activeId) ?? null
  }

  find(id: string): BrowserController | undefined {
    return this.tabs.find((t) => t.id === id)
  }

  byContents(wc: WebContents): BrowserController | undefined {
    return this.tabs.find((t) => t.view.webContents === wc)
  }

  /** The active tab, opening one on `url` when every tab is closed. */
  current(url: string): BrowserController {
    return this.active ?? this.open(url)
  }

  /**
   * Opens a tab. `adopt` carries the contents Chromium created for a popup;
   * otherwise the tab loads `url` (about:blank by default).
   */
  open(url = 'about:blank', opts: { adopt?: WebContentsViewConstructorOptions; background?: boolean; typed?: boolean } = {}): BrowserController {
    const tab: BrowserController = new BrowserController(
      randomUUID(),
      this.partition,
      {
        onState: () => this.emit(),
        onClosed: () => this.remove(tab),
        onDevtools: (view, open) => this.host.onDevtools(view, open),
        openTab: (options, background) => this.open(undefined, { adopt: options, background }).view.webContents,
        httpCredentials: (url) => this.host.httpCredentials(url),
        pageSettings: () => this.host.pageSettings(),
        contextMenu: (tab, params) => this.host.contextMenu(tab, params),
        onVisit: (visit) => this.host.onVisit(visit),
        onVisitTitle: (id, title) => this.host.onVisitTitle(id, title),
        onFavicon: (pageUrl, dataUrl) => this.host.onFavicon(pageUrl, dataUrl)
      },
      opts.adopt
    )
    // Always last: Playwright MCP numbers tabs in the order they appear, and the
    // agent's indexes must match the strip the user sees.
    this.tabs.push(tab)
    this.host.attach(tab.view)
    tab.setAgent(this.agent)
    // A view that never loaded anything is not reported as a page over CDP, so
    // Playwright MCP could not find it: always give it a document. Adopted
    // contents are already loading the popup's URL.
    if (!opts.adopt) {
      const go = () => void (opts.typed ? tab.navigateTyped(url) : tab.navigate(url)).catch(() => {})
      // The first page waits for the identity's extensions, so their document_start scripts reach it; unless something
      // (the user, the agent) navigated the tab meanwhile.
      const ready = this.host.extensions?.ready
      if (ready) void ready.then(() => !tab.view.webContents.isDestroyed() && !tab.view.webContents.getURL() && go())
      else go()
    }
    this.host.extensions?.tabOpened(tab.view.webContents, () => this.select(tab.id))
    if (this.controlled) this.host.extensions?.controlled(tab.view.webContents, true)
    if (opts.background && this.active) this.emit()
    else this.select(tab.id)
    this.host.onTabOpened(tab)
    return tab
  }

  /** The identity's page settings changed: every tab gets them from its next load. */
  applyPageSettings(settings: IdentityPageSettings) {
    for (const tab of this.tabs) void tab.applyPageSettings(settings)
  }

  select(id: string) {
    const tab = this.find(id)
    if (!tab) return
    if (this.activeId !== id) {
      // Picking belongs to the tab it started on.
      this.active?.captures.cancelPick()
      this.activeId = id
    }
    this.host.raise(tab.view)
    this.host.extensions?.tabSelected(tab.view.webContents)
    this.emit()
  }

  /**
   * A chat controls the browser now (it was given one), or no longer: in every tab, new ones too, its extensions
   * without agent access are hidden and cut off (main/extensions/walls.ts).
   */
  setControlled(on: boolean) {
    if (this.controlled === on) return
    this.controlled = on
    for (const tab of this.tabs) this.host.extensions?.controlled(tab.view.webContents, on)
    this.emit()
  }

  /** Activates the tab `offset` places away (wrapping around). */
  cycle(offset: number) {
    if (this.tabs.length < 2) return
    const at = Math.max(0, this.tabs.findIndex((t) => t.id === this.activeId))
    this.select(this.tabs[(at + offset + this.tabs.length) % this.tabs.length].id)
  }

  /** Closes a tab from the UI. Closing the last one leaves a blank tab, so the panel always has one. */
  close(id: string) {
    const tab = this.find(id)
    if (!tab) return
    // One change: in between, the panel would show its row of pages for a moment.
    this.swapping = this.tabs.length === 1
    try {
      if (this.swapping) this.open()
    } finally {
      this.swapping = false
    }
    this.remove(tab)
    tab.dispose()
  }

  private remove(tab: BrowserController) {
    const at = this.tabs.indexOf(tab)
    if (at === -1) return
    this.tabs.splice(at, 1)
    this.host.detach(tab.view)
    if (this.activeId === tab.id) {
      const next = this.tabs[Math.min(at, this.tabs.length - 1)]
      this.activeId = null
      if (next) return this.select(next.id)
    }
    this.emit()
  }

  /** Shows or hides the agent's cursor and glow, in every tab: it can switch tabs at any time. */
  setAgent(active: boolean) {
    if (this.agent === active) return
    this.agent = active
    for (const tab of this.tabs) tab.setAgent(active)
    this.emit()
  }

  state(): BrowserState {
    const active = this.active
    return {
      url: '',
      title: '',
      loading: false,
      canGoBack: false,
      canGoForward: false,
      viewport: 'fit',
      ...active?.state(),
      tabs: this.tabs.map((t) => t.tab()),
      activeTab: active?.id ?? null,
      agent: this.agent || undefined,
      extensions: this.host.extensions?.state(active?.view.webContents ?? null, this.controlled)
    }
  }

  private emit() {
    if (!this.disposed && !this.swapping) this.host.onState(this.state())
  }

  dispose() {
    this.disposed = true
    this.offExtensions()
    for (const tab of this.tabs) {
      this.host.detach(tab.view)
      tab.dispose()
    }
    this.tabs = []
    this.activeId = null
  }
}
