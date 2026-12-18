import { nativeTheme, WebContentsView, type ContextMenuParams, type WebContents, type WebContentsViewConstructorOptions } from 'electron'
import { normalizeUrl } from '../../../shared/core/links'
import { acceptLanguage, identityPartition, type BrowserFind, type BrowserState, type BrowserTab, type IdentityPageSettings, type ViewportPreset, type ZoomDirection } from '../shared'
import { TabCaptures } from '../../captures/main'
import { debuggerLease, type DebuggerLease } from './debugger-lease'
import { agentOverlayCommand, withoutAgentOverlay, type AgentOverlayCommand, type AgentPoint } from './agent-overlay'
import { samePage } from './history/store'
import { sleep, withTimeout } from '../../../shared/core/async'

const VIEWPORTS: Record<Exclude<ViewportPreset, 'fit'>, { width: number; height: number; mobile: boolean }> = {
  desktop: { width: 1440, height: 900, mobile: false },
  tablet: { width: 820, height: 1180, mobile: true },
  mobile: { width: 390, height: 844, mobile: true }
}

/** Chrome's zoom steps. */
const ZOOM_STEPS = [0.25, 0.33, 0.5, 0.67, 0.75, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5, 3, 4, 5]

/** The zoom step after `factor` going `direction` (a factor between steps snaps to the next one that way). */
/** A viewport as `Page.getLayoutMetrics` gives it. */
type CssViewport = { pageX?: number; pageY?: number; clientWidth: number; clientHeight: number }

export function nextZoom(factor: number, direction: ZoomDirection): number {
  if (direction === 'reset') return 1
  if (direction === 'in') return ZOOM_STEPS.find((z) => z > factor + 0.001) ?? ZOOM_STEPS[ZOOM_STEPS.length - 1]
  return [...ZOOM_STEPS].reverse().find((z) => z < factor - 0.001) ?? ZOOM_STEPS[0]
}

/** What a tab needs from the session's tab set (browser-tabs.ts). */
export interface BrowserTabHost {
  /** Something about the tab changed (URL, title, loading, recording…). */
  onState(): void
  /** The page was closed from the outside (the agent's browser_close, window.close()). */
  onClosed(): void
  /** The DevTools view opened or closed; the session manager places it in the window. */
  onDevtools(view: WebContentsView, open: boolean): void
  /** The page opened a tab or window (target=_blank, window.open). Returns the new tab's contents. */
  openTab(options: WebContentsViewConstructorOptions, background: boolean): WebContents
  /** The credentials of the environment's HTTP sign-in covering `url`, if it has one. */
  httpCredentials(url: string): { username: string; password: string } | null
  /** What its pages get from the browser's identity: language, time zone, light or dark (empty: the computer's). */
  pageSettings(): IdentityPageSettings
  /** The user right-clicked the page: the browser shows its menu. */
  contextMenu(tab: BrowserController, params: ContextMenuParams): void
  /** The tab landed on a page (history): returns the visit's id, null when it is not kept. */
  onVisit(visit: { url: string; title: string; typed: boolean }): string | null
  /** The page of a recorded visit named itself. */
  onVisitTitle(id: string, title: string): void
  /** The page's site gave its icon (a data URL). */
  onFavicon(pageUrl: string, dataUrl: string): void
}

/** Schemes a saved password may answer. NTLM/Negotiate would hand it to a domain sign-in it was never meant for. */
const SIGN_IN_SCHEMES = new Set(['basic', 'digest'])

/** Favicons above this size are not worth an IPC round trip. */
const MAX_FAVICON_BYTES = 64 * 1024

/**
 * One tab of a session's embedded browser: a real Chromium view the user can
 * watch and use. The agent drives the same views through Playwright MCP (see
 * playwright.ts); this class owns the view and the user-facing controls.
 */
export class BrowserController {
  readonly view: WebContentsView
  /** Data URL of the page's icon, once it has one. */
  private favicon: string | undefined
  private viewport: ViewportPreset = 'fit'
  private disposed = false
  /** What the user captures in it: element comments, recordings, screenshots (features/captures). */
  readonly captures: TabCaptures
  /** The tab's own hold on its debugger (viewport and page-settings emulation last as long), from its first command. */
  private debugger: DebuggerLease | null = null
  /** Chrome DevTools for this page, shown in its own view docked under it. */
  private devtools: WebContentsView | null = null
  /** Console errors and warnings since the last full navigation. */
  private console = { errors: 0, warnings: 0 }
  private consoleTimer: NodeJS.Timeout | null = null
  /** The agent is using the browser: the page shows its cursor and a glow (agent-overlay.ts). */
  private agent = false
  /** Where the agent's pointer was last, carried over to the next page. */
  private agentPointer: AgentPoint | null = null
  /** The page settings last applied (see applyPageSettings); none at first. */
  private pageSettingsKey = '{}'
  /** Find in page while its row is open (per tab, like Chrome's). */
  private finding: BrowserFind | null = null
  /** The next page was asked for by the user (address bar, suggestion, bookmark): its visit counts as typed. */
  private typedNext = false
  /** The page this tab's last recorded visit is about (a reload or the same page again is not a new visit). */
  private lastVisit: { id: string | null; url: string } | null = null

  constructor(
    readonly id: string,
    /** Electron partition shared by the chat's tabs (cookies, storage). */
    partition: string,
    private host: BrowserTabHost,
    /** Set for a tab the page opened: its view adopts the contents Chromium already created (and keeps `window.opener`). */
    adopt?: WebContentsViewConstructorOptions
  ) {
    // A persistent partition per chat keeps logins between runs, is shared
    // by the chat's tabs and isolates chats from each other.
    const subFramePreloads = partition.startsWith(identityPartition(''))
    this.view = new WebContentsView(
      adopt ?? {
        webPreferences: {
          partition,
          sandbox: true,
          contextIsolation: true,
          nodeIntegration: false,
          // An identity's extensions: the session's preloads (the walls first) run in their sub-frames too, an inline
          // menu in a page or a frame of their own page; without it an extension frame's `chrome` is unwrapped
          // (extensions/walls-electron.ts refuses such a frame where this is not set). No Node.js: sandboxed.
          nodeIntegrationInSubFrames: subFramePreloads,
          // The page stays hidden while another tab (Changes, Files) is shown; the
          // agent keeps driving it and recordings keep capturing frames.
          backgroundThrottling: false
        }
      }
    )
    this.view.setBackgroundColor('#ffffff')
    const wc = this.view.webContents
    this.captures = new TabCaptures({
      contents: wc,
      cdp: (method, params) => this.cdp(method, params),
      lease: () => debuggerLease(wc),
      viewport: () => this.viewport,
      withoutOverlay: (capture) => (this.agent ? withoutAgentOverlay(this.wc, capture) : capture()),
      screenshot: (quality) => this.screenshot(quality),
      closed: () => this.closed,
      changed: () => this.emitState()
    })

    // Popups and target=_blank links become tabs of the same session.
    wc.setWindowOpenHandler(({ disposition }) => ({
      action: 'allow',
      outlivesOpener: true,
      // A page it opens gets the same (Electron's child windows do not inherit it).
      ...(subFramePreloads && { overrideBrowserWindowOptions: { webPreferences: { nodeIntegrationInSubFrames: true } } }),
      createWindow: (options) => this.host.openTab(options as WebContentsViewConstructorOptions, disposition === 'background-tab')
    }))
    wc.once('destroyed', () => {
      this.captures.abort()
      this.dropDevtools()
      if (!this.disposed) this.host.onClosed()
    })
    // A site's own sign-in pop-up (HTTP Basic Auth): Electron has none, so without an answer the
    // page gets the 401. Answered for the environment's sign-ins only, once per request: a second
    // challenge means the site refused the saved credentials, and retrying would be refused too.
    wc.on('login', (event, details, authInfo, callback) => {
      if (authInfo.isProxy || !SIGN_IN_SCHEMES.has(authInfo.scheme.toLowerCase()) || !details.firstAuthAttempt) return
      const credentials = this.host.httpCredentials(details.url)
      if (!credentials) return
      event.preventDefault()
      callback(credentials.username, credentials.password)
    })
    wc.on('page-favicon-updated', (_e, favicons) => void this.loadFavicon(favicons[0]))
    // Closing DevTools (our toggle or its own menu) leaves its view behind: we own it.
    wc.on('devtools-closed', () => this.dropDevtools())

    wc.on('console-message', ({ level }) => {
      if (level === 'error') this.console.errors++
      else if (level === 'warning') this.console.warnings++
      else return
      // A noisy page logs in bursts; one state update per burst is enough.
      this.consoleTimer ??= setTimeout(() => {
        this.consoleTimer = null
        this.emitState()
      }, 250)
    })
    // History: each page the tab lands on, routes changed inside a single-page app included; frames and reloads are not.
    wc.on('did-navigate', (_e, url) => this.visit(url, ''))
    wc.on('did-navigate-in-page', (_e, url, isMainFrame) => {
      if (isMainFrame) this.visit(url, wc.getTitle())
    })
    wc.on('page-title-updated', (_e, title) => {
      const last = this.lastVisit
      if (last?.id && samePage(wc.getURL(), last.url)) this.host.onVisitTitle(last.id, title)
    })
    wc.on('did-navigate', () => {
      this.console = { errors: 0, warnings: 0 }
      this.favicon = undefined
      if (this.finding) this.finding = { ...this.finding, active: 0, matches: 0 }
    })
    // Find stays open across pages and searches the new one once it is loaded.
    wc.on('did-finish-load', () => {
      if (this.finding?.query) this.wc.findInPage(this.finding.query, { findNext: true })
    })
    wc.on('found-in-page', (_e, result) => {
      if (!this.finding) return
      this.finding = {
        ...this.finding,
        matches: result.matches ?? this.finding.matches,
        active: result.activeMatchOrdinal ?? this.finding.active
      }
      this.emitState()
    })
    // Esc in the page closes find, and still reaches the page.
    wc.on('before-input-event', (_e, input) => {
      if (this.finding && input.type === 'keyDown' && input.key === 'Escape') this.closeFind()
    })
    wc.on('context-menu', (_e, params) => {
      if (!this.captures.picking) this.host.contextMenu(this, params)
    })
    // A new document has no overlay: note where the pointer was before it goes, draw it again once the next one is ready.
    wc.on('did-start-navigation', (details) => {
      if (this.agent && details.isMainFrame && !details.isSameDocument) void this.overlay({ type: 'where' })
    })
    wc.on('dom-ready', () => {
      if (this.agent) void this.overlay({ type: 'show', at: this.agentPointer })
    })

    // Before its first page loads: the identity's language, time zone and appearance.
    void this.applyPageSettings(host.pageSettings())

    const emit = () => this.emitState()
    for (const ev of [
      'did-navigate',
      'did-navigate-in-page',
      'page-title-updated',
      'did-start-loading',
      'did-stop-loading',
      'did-fail-load'
    ] as const) {
      wc.on(ev as 'did-stop-loading', emit)
    }
  }

  private get wc() {
    return this.view.webContents
  }

  get closed() {
    return this.disposed || this.wc.isDestroyed()
  }

  /** The active tab's part of BrowserState (the tab set adds the tab list). */
  state(): Omit<BrowserState, 'tabs' | 'activeTab'> {
    const wc = this.wc
    return {
      // The blank page a new view starts on counts as no page for the UI.
      url: wc.getURL() === 'about:blank' ? '' : wc.getURL(),
      title: wc.getTitle(),
      loading: wc.isLoading(),
      canGoBack: wc.navigationHistory.canGoBack(),
      canGoForward: wc.navigationHistory.canGoForward(),
      viewport: this.viewport,
      recording: this.captures.progress,
      picking: this.captures.picking || undefined,
      devtools: !!this.devtools,
      console: { ...this.console },
      zoom: this.zoomPercent(),
      find: this.finding ?? undefined
    }
  }

  private zoomPercent(): number | undefined {
    const percent = Math.round(this.wc.getZoomFactor() * 100)
    return percent === 100 ? undefined : percent
  }

  /**
   * Page zoom, in Chrome's steps. Chromium keeps it per site (every tab of the partition on that site follows), and
   * remembers it while the app runs.
   */
  zoom(direction: ZoomDirection) {
    if (this.closed) return
    this.wc.setZoomFactor(nextZoom(this.wc.getZoomFactor(), direction))
    this.emitState()
  }

  /** Opens the find row (an empty search until the user types). */
  openFind() {
    if (this.closed || this.finding) return
    this.finding = { query: '', active: 0, matches: 0 }
    this.emitState()
  }

  /** Searches `query` from the top, or steps to the next / previous match of the same search. */
  find(query: string, step?: 'next' | 'previous') {
    if (this.closed) return
    if (!query) {
      this.wc.stopFindInPage('clearSelection')
      this.finding = { query: '', active: 0, matches: 0 }
      return this.emitState()
    }
    const again = !!step && this.finding?.query === query
    this.finding = again && this.finding ? this.finding : { query, active: 0, matches: 0 }
    this.wc.findInPage(query, { forward: step !== 'previous', findNext: !again })
    if (!again) this.emitState()
  }

  /** Closes the find row; the current match stays selected, as in Chrome. */
  closeFind() {
    if (!this.finding) return
    this.finding = null
    if (!this.closed) this.wc.stopFindInPage('keepSelection')
    this.emitState()
  }

  /** The system print dialog (it offers Save as PDF itself). */
  print() {
    if (this.closed) return
    this.wc.print({}, (ok, reason) => {
      if (!ok && reason && reason !== 'cancelled') console.warn('Printing failed:', reason)
    })
  }

  /** Opens the docked DevTools on the element at (x, y) of the view. */
  inspect(x: number, y: number) {
    if (this.closed) return
    this.setDevtools(true)
    this.wc.inspectElement(x, y)
  }

  /** What the tab strip shows. */
  tab(): BrowserTab {
    const url = this.wc.isDestroyed() || this.wc.getURL() === 'about:blank' ? '' : this.wc.getURL()
    return {
      id: this.id,
      url,
      // A blank tab's title is its URL; the strip calls it "New tab".
      title: url ? this.wc.getTitle() : '',
      loading: !this.wc.isDestroyed() && this.wc.isLoading(),
      favicon: this.favicon
    }
  }

  private emitState() {
    if (!this.closed) this.host.onState()
  }

  private visit(url: string, title: string) {
    const typed = this.typedNext
    this.typedNext = false
    if (this.lastVisit && samePage(this.lastVisit.url, url)) return
    this.lastVisit = { id: this.host.onVisit({ url, title: title === url ? '' : title, typed }), url }
  }

  /** The renderer's CSP only allows data: images, so the icon travels inline. */
  private async loadFavicon(url: string | undefined) {
    if (!url || this.closed) return
    try {
      const res = await this.wc.session.fetch(url)
      const type = res.headers.get('content-type') ?? ''
      if (!res.ok || !type.startsWith('image/')) return
      const body = Buffer.from(await res.arrayBuffer())
      if (body.length > MAX_FAVICON_BYTES || this.closed || this.wc.getURL() === 'about:blank') return
      this.favicon = `data:${type.split(';')[0]};base64,${body.toString('base64')}`
      this.host.onFavicon(this.wc.getURL(), this.favicon)
      this.emitState()
    } catch {
      /* no icon then */
    }
  }

  dispose() {
    this.disposed = true
    this.captures.dispose()
    if (this.consoleTimer) clearTimeout(this.consoleTimer)
    this.dropDevtools()
    this.debugger?.release()
    this.debugger = null
    if (!this.wc.isDestroyed()) this.wc.close()
  }

  private async cdp<T = unknown>(method: string, params?: Record<string, unknown>): Promise<T> {
    if (this.disposed) throw new Error('This tab is closed.')
    this.debugger ??= debuggerLease(this.wc)
    return this.debugger.send<T>(method, params)
  }

  private async settle(maxMs = 10_000) {
    await sleep(250)
    const start = Date.now()
    while (!this.closed && this.wc.isLoading() && Date.now() - start < maxMs) await sleep(100)
  }

  /** Navigates where the user asked (address bar, suggestion, bookmark): the visit counts as typed. */
  async navigateTyped(input: string): Promise<void> {
    this.typedNext = true
    await this.navigate(input)
  }

  async navigate(input: string): Promise<void> {
    try {
      await withTimeout(this.wc.loadURL(normalizeUrl(input)), 45_000, 'Navigation')
    } catch (err) {
      // ERR_ABORTED fires for redirects and downloads; the page may still be fine.
      if (!String(err instanceof Error ? err.message : err).includes('ERR_ABORTED')) throw err
    }
    await this.settle()
  }

  async back() {
    if (this.wc.navigationHistory.canGoBack()) this.wc.navigationHistory.goBack()
    await this.settle()
  }

  async forward() {
    if (this.wc.navigationHistory.canGoForward()) this.wc.navigationHistory.goForward()
    await this.settle()
  }

  async reload() {
    this.wc.reload()
    await this.settle()
  }

  /** Viewport presets from the toolbar. The agent resizes through Playwright instead. */
  async setViewport(preset: ViewportPreset) {
    if (preset === 'fit') {
      await this.cdp('Emulation.clearDeviceMetricsOverride')
    } else {
      const v = VIEWPORTS[preset]
      await this.cdp('Emulation.setDeviceMetricsOverride', { width: v.width, height: v.height, deviceScaleFactor: 0, mobile: v.mobile })
    }
    this.viewport = preset
    this.emitState()
  }

  /**
   * The identity's language (Accept-Language, navigator.language, Intl), time zone and prefers-color-scheme, through
   * CDP emulation, which lasts while our debugger session does (the tab's life): the page sees them from its next load.
   * An unset value goes back to the computer's.
   */
  async applyPageSettings(settings: IdentityPageSettings) {
    const key = JSON.stringify(settings)
    if (this.closed || key === this.pageSettingsKey) return
    this.pageSettingsKey = key
    const { language, timeZone, colorScheme } = settings
    const commands: [string, Record<string, unknown>][] = [
      // An empty user agent with no language clears the override.
      ['Emulation.setUserAgentOverride', language ? { userAgent: this.wc.getUserAgent(), acceptLanguage: acceptLanguage(language) } : { userAgent: '' }],
      ['Emulation.setLocaleOverride', language ? { locale: language } : {}],
      ['Emulation.setTimezoneOverride', { timezoneId: timeZone ?? '' }],
      ['Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: colorScheme ?? '' }] }]
    ]
    for (const [method, params] of commands) {
      try {
        await this.cdp(method, params)
      } catch (err) {
        if (!this.closed) console.warn(`${method} failed:`, err instanceof Error ? err.message : err)
      }
    }
  }

  /** Shows or hides the agent's cursor and glow in the page. */
  setAgent(active: boolean) {
    if (this.agent === active) return
    this.agent = active
    void this.overlay(active ? { type: 'show', at: this.agentPointer } : { type: 'hide' })
  }

  private async overlay(command: AgentOverlayCommand) {
    if (this.closed) return
    try {
      const point = await agentOverlayCommand(this.wc, command)
      if (point) this.agentPointer = point
    } catch {
      /* the page is navigating away; dom-ready draws it again */
    }
  }

  get devtoolsView() {
    return this.devtools
  }

  /** Opens or closes Chrome DevTools for the page, docked in the browser panel. */
  setDevtools(open: boolean) {
    if (this.closed || open === !!this.devtools) return
    if (!open) {
      // With a custom DevTools host, closeDevTools() does not emit 'devtools-closed': tear the view down here.
      this.wc.closeDevTools()
      return this.dropDevtools()
    }
    // A DevTools host must never have navigated, so every opening gets a fresh view.
    const view = new WebContentsView()
    view.setBackgroundColor(nativeTheme.shouldUseDarkColors ? '#202124' : '#ffffff')
    this.devtools = view
    this.wc.setDevToolsWebContents(view.webContents)
    this.wc.openDevTools({ mode: 'detach', activate: false })
    this.host.onDevtools(view, true)
    this.emitState()
  }

  private dropDevtools() {
    const view = this.devtools
    if (!view) return
    this.devtools = null
    this.host.onDevtools(view, false)
    if (!view.webContents.isDestroyed()) view.webContents.close()
    this.emitState()
  }

  /** A recording is running in this tab. */
  get recording() {
    return this.captures.recording
  }

  /** JPEG of the visible page as base64, attached to bug reports. The agent's cursor and glow, and find's highlights, are left out. */
  async screenshot(quality = 70): Promise<string> {
    const query = this.finding?.query
    if (query) this.wc.stopFindInPage('clearSelection')
    try {
      return await (this.agent ? withoutAgentOverlay(this.wc, () => this.capture(quality)) : this.capture(quality))
    } finally {
      if (query && this.finding?.query === query && !this.closed) this.wc.findInPage(query, { findNext: true })
    }
  }

  private async capture(quality: number): Promise<string> {
    const metrics = await this.cdp<{ cssLayoutViewport?: CssViewport; layoutViewport: CssViewport }>('Page.getLayoutMetrics')
    const dpr = Number(await this.wc.executeJavaScript('window.devicePixelRatio').catch(() => 1)) || 1
    const vp = metrics.cssLayoutViewport ?? metrics.layoutViewport
    const res = await withTimeout(
      this.cdp<{ data: string }>('Page.captureScreenshot', {
        format: 'jpeg',
        quality,
        clip: { x: vp.pageX ?? 0, y: vp.pageY ?? 0, width: vp.clientWidth, height: vp.clientHeight, scale: 1 / dpr },
        captureBeyondViewport: true
      }),
      15_000,
      'Screenshot'
    )
    return res.data
  }
}
