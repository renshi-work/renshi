import { get } from 'node:http'
import { afterEach, describe, expect, it } from 'vitest'
import { WebSocket } from 'ws'
import { CdpBridge, type BridgedPage } from './cdp-bridge'

type Listener = (...args: unknown[]) => void

/** A tab with a fake debugger: its own target, the session the bridge attaches for Playwright, a log of commands. */
function fakeTab(targetId: string) {
  const log: string[] = []
  const listeners = { message: new Set<Listener>(), detach: new Set<Listener>() }
  let attached = false
  let destroyed = false
  const own = `own-${targetId}`
  const sessions = new Set<string>()
  const page: BridgedPage = {
    isDestroyed: () => destroyed,
    close: () => void log.push('close'),
    debugger: {
      isAttached: () => attached,
      attach: () => {
        attached = true
      },
      detach: () => {
        attached = false
        log.push('detach')
      },
      sendCommand: (async (method: string, params: Record<string, unknown> = {}, sessionId?: string) => {
        log.push(sessionId ? `${method} @${sessionId}` : method)
        if (sessionId && !sessions.has(sessionId)) throw new Error('Session with given id not found.')
        if (method === 'Target.getTargetInfo' && !sessionId) return { targetInfo: { targetId, type: 'page', url: `https://${targetId}.test/`, title: targetId } }
        if (method === 'Target.attachToTarget') {
          sessions.add(own)
          // Chromium announces a self-attach on the root session: never Playwright's business.
          emit('Target.attachedToTarget', { sessionId: own, targetInfo: { targetId, type: 'page' } })
          return { sessionId: own }
        }
        if (method === 'Target.detachFromTarget') sessions.delete(params.sessionId as string)
        return { answered: method }
      }) as never,
      on: ((name: 'message' | 'detach', l: Listener) => void listeners[name].add(l)) as never,
      removeListener: ((name: 'message' | 'detach', l: Listener) => void listeners[name].delete(l)) as never
    }
  }
  const emit = (method: string, params: unknown, sessionId?: string) => [...listeners.message].forEach((l) => l({}, method, params, sessionId))
  const child = (id: string) => {
    sessions.add(id)
    emit('Target.attachedToTarget', { sessionId: id, targetInfo: { targetId: `${id}-target`, type: 'iframe' } }, own)
  }
  const end = () => {
    attached = false
    destroyed = true
    for (const l of [...listeners.detach]) l({}, 'target closed')
  }
  return { page, log, own, emit, child, end, listeners }
}

interface Message {
  id?: number
  method?: string
  params?: Record<string, unknown>
  sessionId?: string
  result?: Record<string, unknown>
  error?: { message: string }
}

/** A CDP client as Playwright is one: sends commands, collects events. */
async function connect(url: string) {
  const ws = new WebSocket(url)
  await new Promise((resolve, reject) => {
    ws.once('open', resolve)
    ws.once('error', reject)
  })
  const events: Message[] = []
  const waiting = new Map<number, (m: Message) => void>()
  ws.on('message', (data) => {
    const message = JSON.parse(String(data)) as Message
    if (message.id !== undefined) waiting.get(message.id)?.(message)
    else events.push(message)
  })
  let next = 1
  const send = (method: string, params: Record<string, unknown> = {}, sessionId?: string) =>
    new Promise<Message>((resolve) => {
      const id = next++
      waiting.set(id, resolve)
      ws.send(JSON.stringify({ id, method, params, sessionId }))
    })
  const closed = new Promise((resolve) => ws.once('close', resolve))
  return { ws, events, send, close: () => (ws.close(), closed) }
}

/** The status a request to the bridge's port gets: an HTTP one, or a WebSocket upgrade's. */
function upgradeStatus(url: string, headers: Record<string, string> = {}) {
  return new Promise<number | 'open'>((resolve) => {
    const ws = new WebSocket(url, { headers })
    ws.once('open', () => (ws.close(), resolve('open')))
    ws.once('unexpected-response', (_req, res) => resolve(res.statusCode ?? 0))
    ws.once('error', () => resolve(0))
  })
}
const httpStatus = (url: string) => new Promise<number>((resolve) => get(url, (res) => resolve(res.statusCode ?? 0)).on('error', () => resolve(0)))
const nextTurn = () => new Promise<void>((resolve) => setImmediate(resolve))
/** Lets the bridge's messages reach the client. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 20))

let bridge: CdpBridge
afterEach(() => bridge?.close())

async function started() {
  bridge = new CdpBridge()
  const url = await bridge.start()
  return { url, base: `http://127.0.0.1:${bridge.port}` }
}

describe('CdpBridge', () => {
  it('serves only its random path, on loopback, to one client with no Origin', async () => {
    const { url, base } = await started()
    expect(url).toMatch(/^ws:\/\/127\.0\.0\.1:\d+\/devtools\/browser\/[0-9a-f]{64}$/)
    expect(await httpStatus(`${base}/json/version`)).toBe(404)
    expect(await httpStatus(`${base}/json/list`)).toBe(404)
    expect(await upgradeStatus(url.replace(/[0-9a-f]{64}$/, '0'.repeat(64)))).toBe(404)
    expect(await upgradeStatus(url, { Origin: 'http://127.0.0.1:1234' })).toBe(403)
    const playwright = await connect(url)
    expect(await upgradeStatus(url)).toBe(409)
    await playwright.close()
    expect(await upgradeStatus(url)).toBe('open')
  })

  it('lists only the tabs it was shown, each on a session of its own, never the app window', async () => {
    const { url } = await started()
    const playwright = await connect(url)
    const tab = fakeTab('tab-1')
    const appWindow = fakeTab('app-window')
    expect(await bridge.expose(tab.page)).toBe('tab-1')
    expect(playwright.events).toEqual([])
    await playwright.send('Target.setAutoAttach', { autoAttach: true, waitForDebuggerOnStart: true, flatten: true })
    const second = fakeTab('tab-2')
    await bridge.expose(second.page)
    await settle()
    const attached = playwright.events.filter((e) => e.method === 'Target.attachedToTarget').map((e) => [e.params?.sessionId, (e.params?.targetInfo as { targetId: string }).targetId])
    expect(attached).toEqual([
      [tab.own, 'tab-1'],
      [second.own, 'tab-2']
    ])
    expect(tab.log).toContain('Target.attachToTarget')
    expect((await playwright.send('Target.attachToTarget', { targetId: 'app-window', flatten: true })).error?.message).toMatch(/No target/)
    expect((await playwright.send('Target.getTargetInfo', { targetId: 'app-window' })).error).toBeDefined()
    expect((await playwright.send('Target.getTargets')).error?.message).toMatch(/not available/)
    expect(appWindow.log).toEqual([])
  })

  it("sends a page command to its tab's debugger, on Playwright's session or a child's", async () => {
    const { url } = await started()
    const playwright = await connect(url)
    await playwright.send('Target.setAutoAttach', { autoAttach: true, flatten: true })
    const one = fakeTab('tab-1')
    const two = fakeTab('tab-2')
    await bridge.expose(one.page)
    await bridge.expose(two.page)
    expect((await playwright.send('Page.navigate', { url: 'https://example.test/' }, two.own)).result).toEqual({ answered: 'Page.navigate' })
    expect(two.log).toContain(`Page.navigate @${two.own}`)
    expect(one.log.some((l) => l.startsWith('Page.navigate'))).toBe(false)
    two.child('frame-1')
    expect((await playwright.send('Runtime.evaluate', { expression: '1' }, 'frame-1')).result).toEqual({ answered: 'Runtime.evaluate' })
    expect(two.log).toContain('Runtime.evaluate @frame-1')
    expect((await playwright.send('Runtime.evaluate', {}, 'nobody')).error?.message).toMatch(/Session with given id not found/)
  })

  it("forwards only Playwright's session's events and its children's", async () => {
    const { url } = await started()
    const playwright = await connect(url)
    await playwright.send('Target.setAutoAttach', { autoAttach: true, flatten: true })
    const tab = fakeTab('tab-1')
    await bridge.expose(tab.page)
    await settle()
    playwright.events.length = 0
    tab.emit('Page.loadEventFired', { at: 'root' }) // the page's emulation, a recording, the picker
    tab.emit('Target.attachedToTarget', { sessionId: 'recorder-child', targetInfo: { type: 'iframe' } }) // a recording's iframe
    tab.emit('Runtime.consoleAPICalled', {}, 'recorder-child')
    tab.emit('Page.loadEventFired', { at: 'own' }, tab.own)
    tab.child('frame-1')
    tab.emit('Runtime.executionContextCreated', {}, 'frame-1')
    await settle()
    expect(playwright.events.map((e) => [e.method, e.sessionId])).toEqual([
      ['Page.loadEventFired', tab.own],
      ['Target.attachedToTarget', tab.own],
      ['Runtime.executionContextCreated', 'frame-1']
    ])
  })

  it('refuses Target methods on a page session but setAutoAttach and getTargetInfo of its own', async () => {
    const { url } = await started()
    const playwright = await connect(url)
    const tab = fakeTab('tab-1')
    await bridge.expose(tab.page)
    for (const method of ['Target.attachToTarget', 'Target.getTargets', 'Target.createTarget', 'Target.detachFromTarget', 'Target.exposeDevToolsProtocol']) {
      expect((await playwright.send(method, { targetId: 'app-window' }, tab.own)).error?.message).toMatch(/not available/)
    }
    expect((await playwright.send('Target.getTargetInfo', { targetId: 'app-window' }, tab.own)).error).toBeDefined()
    expect((await playwright.send('Target.getTargetInfo', {}, tab.own)).error).toBeUndefined()
    expect((await playwright.send('Target.setAutoAttach', { autoAttach: true, flatten: true }, tab.own)).error).toBeUndefined()
    expect(tab.log.filter((l) => l.includes(tab.own)).map((l) => l.split(' ')[0])).toEqual(['Target.getTargetInfo', 'Target.setAutoAttach'])
  })

  it('answers the browser-level commands Playwright sends, and refuses every other one', async () => {
    const { url } = await started()
    const playwright = await connect(url)
    const tab = fakeTab('tab-1')
    await bridge.expose(tab.page)
    expect((await playwright.send('Browser.getVersion')).result?.protocolVersion).toBe('1.3')
    // newCDPSession: a browser session, then an alias onto the tab's session (commands only).
    const browserSession = (await playwright.send('Target.attachToBrowserTarget')).result?.sessionId as string
    const alias = (await playwright.send('Target.attachToTarget', { targetId: 'tab-1', flatten: true }, browserSession)).result?.sessionId as string
    expect((await playwright.send('Target.getTargetInfo', {}, alias)).result).toEqual({ answered: 'Target.getTargetInfo' })
    expect(tab.log.at(-1)).toBe(`Target.getTargetInfo @${tab.own}`)
    expect((await playwright.send('Target.detachFromTarget', { sessionId: alias }, browserSession)).error).toBeUndefined()
    expect((await playwright.send('Runtime.evaluate', {}, alias)).error).toBeDefined()
    expect((await playwright.send('Target.closeTarget', { targetId: 'tab-1' })).result).toEqual({ success: true })
    expect(tab.log).toContain('close')
    for (const method of ['Browser.close', 'Target.createTarget', 'Target.createBrowserContext', 'Storage.getCookies', 'Browser.setDownloadBehavior', 'Target.exposeDevToolsProtocol']) {
      expect((await playwright.send(method)).error?.message).toMatch(/not available/)
    }
  })

  it('detaches its sessions and releases the debuggers when Playwright disconnects', async () => {
    const { url } = await started()
    const playwright = await connect(url)
    const tab = fakeTab('tab-1')
    await bridge.expose(tab.page)
    expect(tab.page.debugger.isAttached()).toBe(true)
    await playwright.close()
    await settle()
    await nextTurn()
    expect(tab.log).toContain('Target.detachFromTarget')
    expect(tab.log.at(-1)).toBe('detach')
    expect(tab.listeners.message.size).toBe(0)
    await expect(bridge.expose(tab.page)).rejects.toThrow('not connected')
  })

  it('tells Playwright when a tab ends, without detaching a session Chromium already ended', async () => {
    const { url } = await started()
    const playwright = await connect(url)
    await playwright.send('Target.setAutoAttach', { autoAttach: true, flatten: true })
    const closing = fakeTab('tab-1')
    const robbed = fakeTab('tab-2')
    await bridge.expose(closing.page)
    await bridge.expose(robbed.page)
    closing.end()
    robbed.emit('Target.detachedFromTarget', { sessionId: robbed.own })
    await settle()
    expect(playwright.events.filter((e) => e.method === 'Target.detachedFromTarget').map((e) => e.params?.sessionId)).toEqual([closing.own, robbed.own])
    expect(robbed.log).not.toContain('Target.detachFromTarget')
    expect((await playwright.send('Page.enable', {}, robbed.own)).error?.message).toMatch(/Session with given id not found/)
    // Shown again: a new session.
    await bridge.expose(robbed.page)
    expect(robbed.log.filter((l) => l === 'Target.attachToTarget')).toHaveLength(2)
  })
})
