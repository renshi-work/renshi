import { randomBytes } from 'node:crypto'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { WebSocketServer, type RawData, type WebSocket } from 'ws'
import { debuggerLease, type DebuggerLease, type LeasedPage } from './debugger-lease'

/** A tab the bridge can show Playwright: Electron's `WebContents` in the app, a fake in the tests. */
export type BridgedPage = LeasedPage & { close(): void }

/** `Target.*` methods a page or child session may send: the others reach other targets (the app window included). */
const PAGE_TARGET_METHODS = new Set(['Target.setAutoAttach', 'Target.getTargetInfo'])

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
  /** Sessions Playwright auto-attached under its own (iframes, workers), at any depth. */
  children: Set<string>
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
      tab = { page, lease, targetId: targetInfo.targetId, targetInfo, sessionId, live: true, children: new Set(), off: () => {} }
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
    if (child && method === 'Target.attachedToTarget') {
      tab.children.add(child)
      this.sessions.set(child, tab)
    } else if (child && method === 'Target.detachedFromTarget') {
      tab.children.delete(child)
      this.sessions.delete(child)
    }
    this.send({ method, params, sessionId })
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

  private pageCommand(method: string, params: Record<string, unknown>, sessionId: string): Promise<unknown> {
    const tab = this.sessions.get(sessionId)
    if (!tab) throw new CdpError('Session with given id not found.')
    if (method.startsWith('Target.')) {
      if (!PAGE_TARGET_METHODS.has(method)) throw refused(method)
      if (method === 'Target.getTargetInfo' && params.targetId !== undefined && params.targetId !== tab.targetId) throw refused(method)
    }
    // An alias (`newCDPSession`) speaks for the tab's own session.
    return tab.lease.send(method, params, this.aliases.has(sessionId) ? tab.sessionId : sessionId)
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
