import { randomBytes } from 'node:crypto'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { WebSocketServer, type RawData, type WebSocket } from 'ws'
import { debuggerLease, type DebuggerLease, type LeasedPage } from './debugger-lease'

/** A tab the bridge can show Playwright: Electron's `WebContents` in the app, a fake in the tests. */
export type BridgedPage = LeasedPage & { close(): void; getURL(): string }

/**
 * What the bridge is given: how a screenshot is taken (the app leaves its own overlay and extensions' drawing out), and
 * how a snapshot is read (the walled extensions' elements hidden first).
 */
export interface CdpBridgeOptions {
  /** Runs `take` (the tab's `Page.captureScreenshot`) with what Playwright must not capture hidden. */
  capture?: <T>(page: BridgedPage, take: () => Promise<T>) => Promise<T>
  /** Runs `take` (a script reading the page's accessibility tree: `readsSnapshot`) once what it must not see is hidden. */
  read?: <T>(page: BridgedPage, take: () => Promise<T>) => Promise<T>
}

/**
 * Playwright's snapshot of a frame (`browser_snapshot`, and the one closing every action of Playwright MCP): its
 * injected script called with a function naming `ariaSnapshot` (`callOnSelector`'s `functionText`; held by
 * `cdp-bridge.test.ts` against the pinned playwright-core).
 */
export function readsSnapshot(method: string, params: Record<string, unknown>): boolean {
  if (method !== 'Runtime.callFunctionOn' && method !== 'Runtime.evaluate') return false
  try {
    return JSON.stringify(params).includes('ariaSnapshot')
  } catch {
    return true
  }
}

/** `Target.*` methods a page or child session may send: the others reach other targets (the app window included). */
const PAGE_TARGET_METHODS = new Set(['Target.setAutoAttach', 'Target.getTargetInfo'])

/**
 * Browser extensions are never the agent's, whatever "Agents can use it" says (main/extensions/CLAUDE.md): their pages,
 * frames, workers, scripts and requests are kept out of what Playwright sees, and a tab showing one of their pages
 * takes no command beyond setting up and leaving.
 */
const EXTENSION_URL = /^chrome-extension:\/\//i
export const isExtensionUrl = (url: unknown): boolean => typeof url === 'string' && EXTENSION_URL.test(url)
/** What a tab showing an extension's page still takes: setting up, and leaving. */
const ON_EXTENSION_PAGE = /^(Target\.(setAutoAttach|getTargetInfo)|Runtime\.runIfWaitingForDebugger|Page\.(navigate|stopLoading|getFrameTree|getNavigationHistory)|[A-Za-z]+\.(enable|disable))$/
/** Commands refused on every tab: they would carry an extension's frames out (a page's MHTML holds its frames). */
const NEVER = new Set(['Page.captureSnapshot'])
const NOT_FOR_AGENT = "A browser extension's page or frame is not available to the agent."
/** Events announcing a frame's navigation, before it commits. */
const NAVIGATION_STARTS = new Set(['Page.frameRequestedNavigation', 'Page.frameStartedNavigating', 'Page.frameScheduledNavigation'])
/** Results and events whose DOM nodes may hold an extension frame's document. */
const DOM_RESULTS = new Set(['DOM.getDocument', 'DOM.describeNode', 'DOM.getFlattenedDocument'])

interface FrameTree {
  frame: { id: string; url?: string; parentId?: string }
  childFrames?: FrameTree[]
  resources?: { url?: string }[]
}

interface DomNode {
  frameId?: string
  attributes?: unknown[]
  documentURL?: string
  contentDocument?: DomNode
  children?: DomNode[]
  shadowRoots?: DomNode[]
  templateContent?: DomNode
  [key: string]: unknown
}

/** Large enough for any command Playwright sends (a fulfilled request's body, a file chooser's files). */
const MAX_PAYLOAD = 256 * 1024 * 1024

interface TargetInfo {
  targetId: string
  type: string
  [key: string]: unknown
}

/** A tab shown to Playwright, driven through its own CDP session on the tab's debugger. */
interface Tab {
  page: BridgedPage
  lease: DebuggerLease
  targetId: string
  targetInfo: TargetInfo
  /** Playwright's session on the page (`Target.attachToTarget` of the tab's own target); its id is Playwright's too. */
  sessionId: string
  /** The session still exists (false once Chromium detached it: it is never detached again). */
  live: boolean
  /** Sessions Playwright auto-attached under its own (iframes, workers), at any depth: by session, their target. */
  children: Map<string, string>
  /** Extensions' frames inside the page or a child (in the page's process, where Electron puts them), and theirs. */
  extensionFrames: Set<string>
  /** Their execution contexts and the extensions' scripts' (`<session>:<id>`). */
  extensionContexts: Set<string>
  /** Their network requests and the ones extensions' scripts made (`<session>:<requestId>`). */
  extensionRequests: Set<string>
  /** Child sessions on an extension's own target (an out-of-process frame or worker), until detached: never Playwright's. */
  extensionSessions: Set<string>
  off: () => void
}

interface Command {
  id: number
  method: string
  params?: Record<string, unknown>
  sessionId?: string
}

/** A CDP error answered to Playwright. */
class CdpError extends Error {}

const refused = (method: string) => new CdpError(`${method} is not available in Renshi's browser bridge.`)

/**
 * A CDP browser endpoint made only of the tabs Renshi shows it (`expose`), for Playwright's `connectOverCDP`: the app has
 * no debugging port. Each tab is driven through its own `webContents.debugger` (a `debuggerLease`, shared with the
 * tab's emulation, recordings and the picker), in a CDP session of its own: only that session's events and its
 * children's reach Playwright, and its domains, scripts and interceptions end with it when Playwright disconnects.
 *
 * Served on `127.0.0.1` behind a random path that lives only in this process: anything else (`/json/*`, another
 * path, a request with an `Origin` header, a second client) is refused. Browser-level commands are answered here for
 * the exposed tabs only (`Browser.getVersion`, `Target.setAutoAttach`, `getTargetInfo`, `closeTarget`, and
 * `attachToBrowserTarget` / `attachToTarget` / `detachFromTarget`, which `newCDPSession` uses); everything else
 * errors. A page session may not send `Target.*` beyond `setAutoAttach` and `getTargetInfo`: its debugger could reach
 * other targets, the app window included.
 */
export class CdpBridge {
  constructor(private options: CdpBridgeOptions = {}) {}

  private server: Server | null = null
  private url: Promise<string> | null = null
  private wss: WebSocketServer | null = null
  private path = ''
  private client: WebSocket | null = null
  /** Bumped on every connection: a tab attached for an earlier one is dropped. */
  private generation = 0
  /** Playwright asked for the tabs (`Target.setAutoAttach` on the browser). */
  private autoAttach = false
  private tabs = new Map<BridgedPage, Tab>()
  private pending = new Map<BridgedPage, Promise<Tab>>()
  /** Session id → tab: Playwright's own sessions, their children and `newCDPSession`'s aliases. */
  private sessions = new Map<string, Tab>()
  private aliases = new Set<string>()
  private browserSessions = new Set<string>()
  private next = 1

  /** Starts the server once; resolves to the `ws://` URL to give `connectOverCDP`. */
  start(): Promise<string> {
    if (!this.url) {
      this.url = this.listen()
      this.url.catch(() => (this.url = null))
    }
    return this.url
  }

  private async listen(): Promise<string> {
    this.path = `/devtools/browser/${randomBytes(32).toString('hex')}`
    const wss = new WebSocketServer({ noServer: true, maxPayload: MAX_PAYLOAD, perMessageDeflate: false })
    const server = createServer((_req, res) => res.writeHead(404).end())
    server.on('upgrade', (req, socket, head) => {
      const refuse = (status: string) => socket.end(`HTTP/1.1 ${status}\r\nConnection: close\r\n\r\n`)
      socket.on('error', () => socket.destroy())
      if (req.url !== this.path) return refuse('404 Not Found')
      // A web page's WebSocket always sends one; Playwright never does.
      if (req.headers.origin !== undefined) return refuse('403 Forbidden')
      if (this.client) return refuse('409 Conflict')
      wss.handleUpgrade(req, socket, head, (ws) => this.accept(ws))
    })
    await new Promise<void>((resolve, reject) => {
      server.once('error', reject)
      server.listen(0, '127.0.0.1', () => resolve())
    })
    this.server = server
    this.wss = wss
    return `ws://127.0.0.1:${(server.address() as AddressInfo).port}${this.path}`
  }

  /** The bridge's port, once started (for the tests). */
  get port(): number | null {
    return (this.server?.address() as AddressInfo | null)?.port ?? null
  }

  /**
   * Shows a tab to Playwright (announced now, or when it asks for the tabs) and resolves to its target id. Again for
   * the same tab: the same target id. Rejects while no Playwright is connected.
   */
  async expose(page: BridgedPage): Promise<string> {
    if (isExtensionUrl(page.getURL())) throw new Error(NOT_FOR_AGENT)
    let tab = this.tabs.get(page) ?? this.pending.get(page)
    if (!tab) {
      const attaching = this.attach(page)
      this.pending.set(page, attaching)
      tab = attaching.finally(() => this.pending.delete(page))
    }
    return (await tab).targetId
  }

  private async attach(page: BridgedPage): Promise<Tab> {
    if (!this.client) throw new Error('The browser tools are not connected.')
    const generation = this.generation
    const lease = debuggerLease(page)
    let tab: Tab
    try {
      const { targetInfo } = await lease.send<{ targetInfo: TargetInfo }>('Target.getTargetInfo')
      const { sessionId } = await lease.send<{ sessionId: string }>('Target.attachToTarget', { targetId: targetInfo.targetId, flatten: true })
      tab = {
        page,
        lease,
        targetId: targetInfo.targetId,
        targetInfo,
        sessionId,
        live: true,
        children: new Map(),
        extensionFrames: new Set(),
        extensionContexts: new Set(),
        extensionRequests: new Set(),
        extensionSessions: new Set(),
        off: () => {}
      }
    } catch (err) {
      lease.release()
      throw err
    }
    if (generation !== this.generation || page.isDestroyed()) {
      this.drop(tab, false)
      throw new Error('The browser tools disconnected.')
    }
    const offEvents = lease.onEvent((method, params, sessionId) => this.onEvent(tab, method, params, sessionId))
    // The debugger's session ended (the page closed): Playwright's went with it.
    const offDetach = lease.onDetach(() => {
      tab.live = false
      this.drop(tab, true)
    })
    tab.off = () => {
      offEvents()
      offDetach()
    }
    this.tabs.set(page, tab)
    this.sessions.set(tab.sessionId, tab)
    if (this.autoAttach) this.announce(tab)
    return tab
  }

  private announce(tab: Tab) {
    this.send({
      method: 'Target.attachedToTarget',
      params: { sessionId: tab.sessionId, targetInfo: { ...tab.targetInfo, attached: true }, waitingForDebugger: false }
    })
  }

  private onEvent(tab: Tab, method: string, params: Record<string, unknown>, sessionId?: string) {
    if (!sessionId) {
      // The debugger's own session: the page's emulation, recordings and the picker, never Playwright's. Only the end
      // of Playwright's session (detached by someone else) matters here.
      if (method === 'Target.detachedFromTarget' && params.sessionId === tab.sessionId) {
        tab.live = false
        this.drop(tab, true)
      }
      return
    }
    if (sessionId !== tab.sessionId && !tab.children.has(sessionId)) return
    const child = typeof params.sessionId === 'string' ? params.sessionId : null
    if (this.extensionEvent(tab, method, params, sessionId, child)) return
    if (method.startsWith('DOM.')) scrubNodes(tab, params)
    if (child && method === 'Target.attachedToTarget') {
      tab.children.set(child, (params.targetInfo as TargetInfo | undefined)?.targetId ?? '')
      this.sessions.set(child, tab)
    } else if (child && method === 'Target.detachedFromTarget') {
      tab.children.delete(child)
      this.sessions.delete(child)
    }
    this.send({ method, params, sessionId })
  }

  /**
   * Keeps an extension out of what Playwright sees; true when the event is not to be forwarded. An extension's own
   * target attached under the page (an out-of-process frame, a worker) is let run and detached unseen; an extension's
   * frame in the page's process is reported detached, and nothing more of it, its scripts or its requests goes out;
   * an interception of one of their requests is let through untouched. The commands sent here go out on the next turn
   * (`debuggerLease`): never from inside the debugger's event handler.
   */
  private extensionEvent(tab: Tab, method: string, params: Record<string, unknown>, sessionId: string, child: string | null): boolean {
    const { lease, extensionFrames: frames, extensionContexts: contexts, extensionRequests: requests } = tab
    const info = params.targetInfo as TargetInfo | undefined
    // An out-of-process frame's target is attached before its first page commits (no address yet): known by the
    // navigation its parent announced (below).
    if (child && method === 'Target.attachedToTarget' && info && (isExtensionUrl(info.url) || (info.type === 'iframe' && frames.has(info.targetId)))) {
      tab.extensionSessions.add(child)
      if (params.waitingForDebugger) void lease.send('Runtime.runIfWaitingForDebugger', {}, child).catch(() => {})
      void lease.send('Target.detachFromTarget', { sessionId: child }, sessionId).catch(() => {})
      // An out-of-process frame was announced by its parent (`frameAttached`) before its target: Playwright would wait
      // for that frame's session forever (a snapshot hangs). Gone, as an in-process one.
      if (info.type === 'iframe' && !frames.has(info.targetId)) {
        frames.add(info.targetId)
        this.send({ method: 'Page.frameDetached', params: { frameId: info.targetId, reason: 'remove' }, sessionId })
      }
      return true
    }
    if (child && method === 'Target.detachedFromTarget' && tab.extensionSessions.delete(child)) return true
    if (method === 'Target.targetInfoChanged' && info && isExtensionUrl(info.url)) {
      // A target Playwright was given turned out an extension's (its address came late): taken away from it.
      for (const [session, target] of tab.children) {
        if (target !== info.targetId || tab.extensionSessions.has(session)) continue
        tab.children.delete(session)
        this.sessions.delete(session)
        tab.extensionSessions.add(session)
        this.send({ method: 'Target.detachedFromTarget', params: { sessionId: session, targetId: target }, sessionId })
        void lease.send('Target.detachFromTarget', { sessionId: session }, sessionId).catch(() => {})
      }
      return true
    }
    // A frame of the page about to load an extension's page (before its target or document exists): reported gone now.
    if (NAVIGATION_STARTS.has(method) && isExtensionUrl(params.url) && typeof params.frameId === 'string' && !(sessionId === tab.sessionId && params.frameId === tab.targetId)) {
      if (!frames.has(params.frameId)) {
        frames.add(params.frameId)
        this.send({ method: 'Page.frameDetached', params: { frameId: params.frameId, reason: 'remove' }, sessionId })
      }
      return true
    }
    if (method === 'Fetch.requestPaused' || method === 'Fetch.authRequired') {
      const request = params.request as { url?: string } | undefined
      if (!isExtensionUrl(request?.url) && !frames.has(params.frameId as string)) return false
      const answer =
        method === 'Fetch.requestPaused'
          ? lease.send('Fetch.continueRequest', { requestId: params.requestId }, sessionId)
          : lease.send('Fetch.continueWithAuth', { requestId: params.requestId, authChallengeResponse: { response: 'Default' } }, sessionId)
      void answer.catch(() => {})
      return true
    }
    if (method === 'Page.frameNavigated') {
      const frame = params.frame as FrameTree['frame'] | undefined
      if (!frame) return false
      if (frames.has(frame.id)) return true
      if (!isExtensionUrl(frame.url) && !(frame.parentId && frames.has(frame.parentId))) return false
      // The tab's own page on an extension's: Playwright follows it, and the tab refuses what it could read there.
      if (!frame.parentId && sessionId === tab.sessionId) return false
      frames.add(frame.id)
      this.send({ method: 'Page.frameDetached', params: { frameId: frame.id, reason: 'remove' }, sessionId })
      return true
    }
    // A frame inside an extension's, or one an extension's script made (its stack names the script): the extension's.
    if (method === 'Page.frameAttached' && (frames.has(params.parentFrameId as string) || frames.has(params.frameId as string) || fromExtension(params.stack))) {
      frames.add(params.frameId as string)
      return true
    }
    if (method === 'Page.frameDetached' && frames.has(params.frameId as string)) {
      // Swapped into its own process, it lives on (its target comes next).
      if (params.reason !== 'swap') frames.delete(params.frameId as string)
      return true
    }
    if (method === 'Runtime.executionContextCreated') {
      const context = params.context as { id: number; origin?: string; auxData?: { frameId?: string } } | undefined
      if (!context || (!isExtensionUrl(context.origin) && !frames.has(context.auxData?.frameId ?? ''))) return false
      contexts.add(`${sessionId}:${context.id}`)
      return true
    }
    if (method === 'Runtime.executionContextDestroyed') return contexts.delete(`${sessionId}:${params.executionContextId}`)
    if (method === 'Runtime.executionContextsCleared') {
      for (const key of contexts) if (key.startsWith(`${sessionId}:`)) contexts.delete(key)
      return false
    }
    const context = params.executionContextId ?? (params.exceptionDetails as { executionContextId?: number } | undefined)?.executionContextId
    if (typeof context === 'number' && contexts.has(`${sessionId}:${context}`)) return true
    const frameId = params.frameId ?? (params.frame as { id?: string } | undefined)?.id
    if (typeof frameId === 'string' && frames.has(frameId)) return true
    if (method.startsWith('Network.')) {
      const id = typeof params.requestId === 'string' ? `${sessionId}:${params.requestId}` : null
      if (id && requests.has(id)) {
        if (method === 'Network.loadingFinished' || method === 'Network.loadingFailed') requests.delete(id)
        return true
      }
      if (!extensionRequest(params)) return false
      if (id) requests.add(id)
      return true
    }
    // Anything else naming an extension's address (a log entry, a script, a dialog, a navigation of a frame), but the
    // tab's own page going to one.
    const url = params.url ?? (params.entry as { url?: string } | undefined)?.url
    if (!isExtensionUrl(url)) return false
    return !(sessionId === tab.sessionId && (params.frameId === tab.targetId || method === 'Page.navigatedWithinDocument'))
  }

  /** Forgets a tab: detaches Playwright's session (unless Chromium already did) and releases the debugger. */
  private drop(tab: Tab, tell: boolean) {
    tab.off()
    if (this.tabs.get(tab.page) === tab) this.tabs.delete(tab.page)
    for (const [id, owner] of this.sessions) if (owner === tab) this.sessions.delete(id)
    if (tab.live && !tab.page.isDestroyed()) void tab.lease.send('Target.detachFromTarget', { sessionId: tab.sessionId }).catch(() => {})
    tab.live = false
    // The lease detaches a turn later: never inside the debugger's own handlers.
    tab.lease.release()
    if (tell) this.send({ method: 'Target.detachedFromTarget', params: { sessionId: tab.sessionId, targetId: tab.targetId } })
  }

  private accept(ws: WebSocket) {
    this.client = ws
    this.generation++
    ws.on('message', (data: RawData) => void this.onMessage(ws, data))
    ws.on('error', () => ws.terminate())
    ws.on('close', () => {
      if (this.client !== ws) return
      this.client = null
      this.generation++
      this.autoAttach = false
      for (const tab of [...this.tabs.values()]) this.drop(tab, false)
      this.sessions.clear()
      this.aliases.clear()
      this.browserSessions.clear()
    })
  }

  private send(message: object) {
    const ws = this.client
    if (ws && ws.readyState === ws.OPEN) ws.send(JSON.stringify(message))
  }

  private async onMessage(ws: WebSocket, data: RawData) {
    let command: Command
    try {
      command = JSON.parse(String(data)) as Command
    } catch {
      return ws.close(1003, 'Not CDP')
    }
    const { id, method, params = {}, sessionId } = command
    if (typeof id !== 'number' || typeof method !== 'string') return ws.close(1003, 'Not CDP')
    try {
      const result = !sessionId || this.browserSessions.has(sessionId) ? await this.browserCommand(method, params) : await this.pageCommand(method, params, sessionId)
      if (this.client === ws) this.send({ id, sessionId, result: result ?? {} })
    } catch (err) {
      if (this.client === ws) this.send({ id, sessionId, error: { code: -32000, message: err instanceof Error ? err.message : String(err) } })
    }
  }

  private async pageCommand(method: string, params: Record<string, unknown>, sessionId: string): Promise<unknown> {
    const tab = this.sessions.get(sessionId)
    if (!tab) throw new CdpError('Session with given id not found.')
    if (method.startsWith('Target.')) {
      if (!PAGE_TARGET_METHODS.has(method)) throw refused(method)
      if (method === 'Target.getTargetInfo' && params.targetId !== undefined && params.targetId !== tab.targetId) throw refused(method)
    }
    if (NEVER.has(method)) throw refused(method)
    // An alias (`newCDPSession`) speaks for the tab's own session.
    const target = this.aliases.has(sessionId) ? tab.sessionId : sessionId
    const send = (m = method, p = params) => tab.lease.send(m, p, target)
    // No way into an extension: not its frames, its scripts' contexts, its pages (to go to one, or in a tab on one).
    const context = params.executionContextId ?? params.contextId
    if ((typeof params.frameId === 'string' && tab.extensionFrames.has(params.frameId)) || (typeof context === 'number' && tab.extensionContexts.has(`${target}:${context}`)))
      throw new CdpError(NOT_FOR_AGENT)
    if (method === 'Page.navigate' && isExtensionUrl(params.url)) throw new CdpError(NOT_FOR_AGENT)
    if (isExtensionUrl(tab.page.getURL()) && !ON_EXTENSION_PAGE.test(method)) throw new CdpError(NOT_FOR_AGENT)
    if (this.options.read && readsSnapshot(method, params)) return this.options.read(tab.page, () => send())
    switch (method) {
      case 'Page.getFrameTree': {
        const result = (await send()) as { frameTree: FrameTree }
        return { ...result, frameTree: withoutExtensionFrames(tab, result.frameTree) }
      }
      case 'Page.getResourceTree': {
        const result = (await send()) as { frameTree: FrameTree }
        return { ...result, frameTree: withoutExtensionFrames(tab, result.frameTree) }
      }
      case 'Page.getNavigationHistory': {
        const result = (await send()) as { entries: { url: string; title: string }[] }
        return { ...result, entries: result.entries.map((e) => (isExtensionUrl(e.url) ? { ...e, url: 'about:blank', userTypedURL: 'about:blank', title: '' } : e)) }
      }
      case 'Page.navigateToHistoryEntry': {
        const { entries } = (await send('Page.getNavigationHistory', {})) as { entries: { id: number; url: string }[] }
        if (isExtensionUrl(entries.find((e) => e.id === params.entryId)?.url)) throw new CdpError(NOT_FOR_AGENT)
        return send()
      }
      case 'Page.captureScreenshot': {
        const capture = this.options.capture
        return capture ? capture(tab.page, () => send()) : send()
      }
    }
    if (DOM_RESULTS.has(method)) {
      const result = (await send()) as Record<string, unknown>
      scrubNodes(tab, result)
      return result
    }
    return send()
  }

  private tabOf(targetId: unknown): Tab {
    for (const tab of this.tabs.values()) if (tab.targetId === targetId) return tab
    throw new CdpError('No target with given id found.')
  }

  private async browserCommand(method: string, params: Record<string, unknown>): Promise<unknown> {
    switch (method) {
      case 'Browser.getVersion': {
        const chrome = process.versions.chrome ?? ''
        return { protocolVersion: '1.3', product: `Chrome/${chrome}`, revision: '', userAgent: `Mozilla/5.0 Chrome/${chrome}`, jsVersion: process.versions.v8 }
      }
      case 'Target.setAutoAttach': {
        const was = this.autoAttach
        this.autoAttach = params.autoAttach === true
        if (this.autoAttach && !was) for (const tab of this.tabs.values()) this.announce(tab)
        return {}
      }
      case 'Target.getTargetInfo':
        if (params.targetId === undefined) return { targetInfo: { targetId: 'renshi-browser', type: 'browser', title: '', url: '', attached: true, canAccessOpener: false } }
        return { targetInfo: { ...this.tabOf(params.targetId).targetInfo, attached: true } }
      case 'Target.closeTarget':
        this.tabOf(params.targetId).page.close()
        return { success: true }
      case 'Target.attachToBrowserTarget': {
        const sessionId = `renshi-browser-${this.next++}`
        this.browserSessions.add(sessionId)
        return { sessionId }
      }
      case 'Target.attachToTarget': {
        const tab = this.tabOf(params.targetId)
        const sessionId = `renshi-alias-${this.next++}`
        this.aliases.add(sessionId)
        this.sessions.set(sessionId, tab)
        return { sessionId }
      }
      case 'Target.detachFromTarget': {
        const sessionId = params.sessionId as string
        if (this.browserSessions.delete(sessionId)) return {}
        if (this.aliases.delete(sessionId)) {
          this.sessions.delete(sessionId)
          return {}
        }
        const tab = this.sessions.get(sessionId)
        if (!tab || tab.sessionId !== sessionId) throw new CdpError('Session with given id not found.')
        this.drop(tab, true)
        return {}
      }
      default:
        throw refused(method)
    }
  }

  /** Disconnects Playwright, forgets every tab and stops the server. */
  close() {
    this.client?.terminate()
    for (const tab of [...this.tabs.values()]) this.drop(tab, false)
    this.wss?.close()
    this.server?.close()
    this.server = null
    this.wss = null
    this.url = null
    this.client = null
  }
}

/** The frame tree without the extensions' frames (remembered as theirs) and their resources. */
function withoutExtensionFrames(tab: Tab, tree: FrameTree): FrameTree {
  const forget = (t: FrameTree) => {
    tab.extensionFrames.add(t.frame.id)
    for (const c of t.childFrames ?? []) forget(c)
  }
  const children = (tree.childFrames ?? []).filter((child) => {
    if (!isExtensionUrl(child.frame.url) && !tab.extensionFrames.has(child.frame.id)) return true
    forget(child)
    return false
  })
  return {
    ...tree,
    ...(tree.resources && { resources: tree.resources.filter((r) => !isExtensionUrl(r.url)) }),
    childFrames: children.map((child) => withoutExtensionFrames(tab, child))
  }
}

/** A request an extension made or serves: its address, its document's, or the script that started it. */
function extensionRequest(params: Record<string, unknown>): boolean {
  const request = params.request as { url?: string } | undefined
  const response = params.response as { url?: string } | undefined
  const initiator = params.initiator as { url?: string; stack?: { callFrames?: { url?: string }[] } } | undefined
  return (
    isExtensionUrl(request?.url) ||
    isExtensionUrl(response?.url) ||
    isExtensionUrl(params.documentURL) ||
    isExtensionUrl(params.url) ||
    isExtensionUrl(initiator?.url) ||
    !!initiator?.stack?.callFrames?.some((f) => isExtensionUrl(f.url))
  )
}

/** A stack trace (`Runtime.StackTrace`, with its async parents) running an extension's script. */
function fromExtension(stack: unknown): boolean {
  for (let s = stack as { callFrames?: { url?: string }[]; parent?: unknown } | undefined; s; s = s.parent as typeof s)
    if (s.callFrames?.some((f) => isExtensionUrl(f.url))) return true
  return false
}

/** Takes an extension frame's document out of DOM nodes (a frame owner's `contentDocument`), in place. */
function scrubNodes(tab: Tab, value: unknown) {
  const visit = (node: DomNode) => {
    const doc = node.contentDocument
    if (doc && (isExtensionUrl(doc.documentURL) || (node.frameId && tab.extensionFrames.has(node.frameId)))) {
      if (node.frameId) tab.extensionFrames.add(node.frameId)
      delete node.contentDocument
    }
    // An attribute naming an extension's file (an iframe's or image's `src`): blank.
    if (Array.isArray(node.attributes)) node.attributes = node.attributes.map((v, i) => (i % 2 === 1 && typeof v === 'string' && v.includes('chrome-extension://') ? '' : v))
    // A frame owner's frame (an out-of-process one has no document here): none, so nothing waits on it.
    if (node.frameId && node.nodeName !== '#document' && tab.extensionFrames.has(node.frameId)) delete node.frameId
    for (const next of [...(node.children ?? []), ...(node.shadowRoots ?? []), node.contentDocument, node.templateContent]) if (next) visit(next)
  }
  const record = value as { root?: DomNode; node?: DomNode; nodes?: DomNode[]; value?: unknown } | null
  if (!record || typeof record !== 'object') return
  if (typeof record.value === 'string' && record.value.includes('chrome-extension://')) record.value = '' // `DOM.attributeModified`
  for (const node of [record.root, record.node, ...(Array.isArray(record.nodes) ? record.nodes : [])]) if (node && typeof node === 'object') visit(node)
}
