import { readFileSync } from 'node:fs'
import { get } from 'node:http'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { WebSocket } from 'ws'
import { CdpBridge, readsSnapshot, type BridgedPage } from './cdp-bridge'

type Listener = (...args: unknown[]) => void

/** A tab with a fake debugger: its own target, the session the bridge attaches for Playwright, a log of commands. */
function fakeTab(targetId: string) {
  const log: string[] = []
  const listeners = { message: new Set<Listener>(), detach: new Set<Listener>() }
  let attached = false
  let destroyed = false
  const own = `own-${targetId}`
  const sessions = new Set<string>()
  /** What the page shows, and what its debugger answers some commands with. */
  const state = { url: `https://${targetId}.test/`, answers: {} as Record<string, unknown> }
  const page: BridgedPage = {
    isDestroyed: () => destroyed,
    close: () => void log.push('close'),
    getURL: () => state.url,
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
        if (method in state.answers) return structuredClone(state.answers[method])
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
  return { page, log, own, emit, child, end, listeners, state, sessions }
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

async function started(options?: ConstructorParameters<typeof CdpBridge>[0]) {
  bridge = new CdpBridge(options)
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

  describe('browser extensions, never the agent\'s', () => {
    const EXT = 'chrome-extension://abcdefghijklmnopabcdefghijklmnop'

    /** A tab shown to a connected Playwright, its menu iframe an extension's (in the page's process, as in Electron). */
    async function withExtensionFrame() {
      const { url } = await started()
      const playwright = await connect(url)
      await playwright.send('Target.setAutoAttach', { autoAttach: true, flatten: true })
      const tab = fakeTab('tab-1')
      await bridge.expose(tab.page)
      await settle()
      playwright.events.length = 0
      tab.emit('Page.frameAttached', { frameId: 'f-ext', parentFrameId: 'tab-1' }, tab.own)
      tab.emit('Page.frameNavigated', { frame: { id: 'f-ext', parentId: 'tab-1', url: `${EXT}/menu.html` } }, tab.own)
      tab.emit('Runtime.executionContextCreated', { context: { id: 7, origin: EXT, auxData: { frameId: 'f-ext' } } }, tab.own)
      await settle()
      return { playwright, tab }
    }

    it('hides their frames, contexts, scripts and requests from the events', async () => {
      const { playwright, tab } = await withExtensionFrame()
      const sent = tab.log.length
      tab.emit('Page.frameAttached', { frameId: 'f-inner', parentFrameId: 'f-ext' }, tab.own)
      tab.emit('Runtime.consoleAPICalled', { executionContextId: 7, args: [] }, tab.own)
      // A content script's isolated world in the page.
      tab.emit('Runtime.executionContextCreated', { context: { id: 9, origin: EXT, auxData: { frameId: 'tab-1', type: 'isolated' } } }, tab.own)
      tab.emit('Runtime.exceptionThrown', { exceptionDetails: { executionContextId: 9 } }, tab.own)
      tab.emit('Runtime.executionContextCreated', { context: { id: 8, origin: 'https://tab-1.test', auxData: { frameId: 'tab-1' } } }, tab.own)
      tab.emit('Network.requestWillBeSent', { requestId: 'r1', request: { url: `${EXT}/icon.svg` } }, tab.own)
      tab.emit('Network.responseReceived', { requestId: 'r1', response: { url: `${EXT}/icon.svg` } }, tab.own)
      tab.emit('Network.loadingFinished', { requestId: 'r1' }, tab.own)
      tab.emit('Network.requestWillBeSent', { requestId: 'r2', request: { url: 'https://api.test/vault' }, initiator: { type: 'script', stack: { callFrames: [{ url: `${EXT}/content.js` }] } } }, tab.own)
      tab.emit('Network.requestWillBeSent', { requestId: 'r3', request: { url: 'https://tab-1.test/app.js' } }, tab.own)
      tab.emit('Log.entryAdded', { entry: { source: 'network', url: `${EXT}/x.js` } }, tab.own)
      tab.emit('Page.frameDetached', { frameId: 'f-inner' }, tab.own)
      await settle()
      expect(playwright.events.map((e) => [e.method, e.params?.frameId ?? (e.params?.frame as { id: string } | undefined)?.id ?? (e.params?.context as { id: number } | undefined)?.id ?? e.params?.requestId])).toEqual([
        ['Page.frameAttached', 'f-ext'],
        ['Page.frameDetached', 'f-ext'],
        ['Runtime.executionContextCreated', 8],
        ['Network.requestWillBeSent', 'r3']
      ])
      expect(tab.log.slice(sent)).toEqual([])
    })

    it('lets an extension target under the page run and detaches it unseen, never from inside the event', async () => {
      const { playwright, tab } = await withExtensionFrame()
      tab.sessions.add('ext-child')
      const sent = tab.log.length
      tab.emit('Target.attachedToTarget', { sessionId: 'ext-child', targetInfo: { targetId: 'x', type: 'iframe', url: `${EXT}/menu.html` }, waitingForDebugger: true }, tab.own)
      tab.emit('Fetch.requestPaused', { requestId: 'p1', request: { url: `${EXT}/menu.js` } }, tab.own)
      tab.emit('Fetch.requestPaused', { requestId: 'p2', frameId: 'f-ext', request: { url: 'https://cdn.test/a.png' } }, tab.own)
      tab.emit('Fetch.requestPaused', { requestId: 'p3', frameId: 'tab-1', request: { url: 'https://tab-1.test/' } }, tab.own)
      // Nothing from inside the debugger's event handler.
      expect(tab.log.slice(sent)).toEqual([])
      await Promise.resolve()
      expect(tab.log.slice(sent)).toEqual([])
      await nextTurn()
      expect(tab.log.slice(sent)).toEqual([
        'Runtime.runIfWaitingForDebugger @ext-child',
        `Target.detachFromTarget @${tab.own}`,
        `Fetch.continueRequest @${tab.own}`,
        `Fetch.continueRequest @${tab.own}`
      ])
      tab.emit('Target.detachedFromTarget', { sessionId: 'ext-child' }, tab.own)
      await settle()
      expect(playwright.events.map((e) => [e.method, e.params?.requestId ?? e.params?.frameId])).toEqual([
        ['Page.frameAttached', 'f-ext'],
        ['Page.frameDetached', 'f-ext'],
        ['Page.frameDetached', 'x'], // its frame, were it announced
        ['Fetch.requestPaused', 'p3']
      ])
    })

    it('reports an out-of-process extension frame detached as soon as its parent says where it goes', async () => {
      const { playwright, tab } = await withExtensionFrame()
      playwright.events.length = 0
      tab.sessions.add('oopif')
      tab.sessions.add('late')
      // Chromium's order: the frame, its navigation (the address), then its target, still without one.
      tab.emit('Page.frameAttached', { frameId: 'x', parentFrameId: 'tab-1' }, tab.own)
      tab.emit('Page.frameStartedNavigating', { frameId: 'x', url: `${EXT}/menu.html` }, tab.own)
      tab.emit('Page.frameDetached', { frameId: 'x', reason: 'swap' }, tab.own)
      const sent = tab.log.length
      tab.emit('Target.attachedToTarget', { sessionId: 'oopif', targetInfo: { targetId: 'x', type: 'iframe', url: '' }, waitingForDebugger: true }, tab.own)
      tab.emit('Target.targetInfoChanged', { targetInfo: { targetId: 'x', type: 'iframe', url: `${EXT}/menu.html` } }, tab.own)
      // One whose address came only after Playwright had it: taken back.
      tab.emit('Target.attachedToTarget', { sessionId: 'late', targetInfo: { targetId: 'y', type: 'iframe', url: '' } }, tab.own)
      tab.emit('Target.targetInfoChanged', { targetInfo: { targetId: 'y', type: 'iframe', url: `${EXT}/menu.html` } }, tab.own)
      expect(tab.log.slice(sent)).toEqual([])
      await settle()
      expect(tab.log.slice(sent)).toEqual(['Runtime.runIfWaitingForDebugger @oopif', `Target.detachFromTarget @${tab.own}`, `Target.detachFromTarget @${tab.own}`])
      expect(playwright.events.map((e) => [e.method, e.params?.frameId ?? e.params?.sessionId])).toEqual([
        ['Page.frameAttached', 'x'],
        ['Page.frameDetached', 'x'],
        ['Target.attachedToTarget', 'late'],
        ['Target.detachedFromTarget', 'late']
      ])
      // Its owner element names no frame, nor the extension's file.
      tab.state.answers['DOM.describeNode'] = { node: { nodeId: 3, nodeName: 'IFRAME', frameId: 'x', attributes: ['src', `${EXT}/menu.html`, 'id', 'm'] } }
      expect((await playwright.send('DOM.describeNode', { nodeId: 3 }, tab.own)).result).toEqual({ node: { nodeId: 3, nodeName: 'IFRAME', attributes: ['src', '', 'id', 'm'] } })
      playwright.events.length = 0
      tab.emit('DOM.attributeModified', { nodeId: 3, name: 'src', value: `${EXT}/menu.html` }, tab.own)
      // A frame an extension's script makes, wherever it goes: the extension's, never told.
      tab.emit('Page.frameAttached', { frameId: 'z', parentFrameId: 'tab-1', stack: { callFrames: [], parent: { callFrames: [{ url: `${EXT}/content.js` }] } } }, tab.own)
      tab.emit('Page.frameNavigated', { frame: { id: 'z', parentId: 'tab-1', url: 'https://ads.test/' } }, tab.own)
      await settle()
      expect(playwright.events.map((e) => [e.method, e.params])).toEqual([['DOM.attributeModified', { nodeId: 3, name: 'src', value: '' }]])
    })

    it('refuses its frames, contexts and pages, and filters what would name them', async () => {
      const { playwright, tab } = await withExtensionFrame()
      const refusedWith = async (method: string, params: Record<string, unknown> = {}) => (await playwright.send(method, params, tab.own)).error?.message
      expect(await refusedWith('Page.navigate', { url: `${EXT}/options.html` })).toMatch(/not available to the agent/)
      expect(await refusedWith('Runtime.evaluate', { expression: 'document.body.innerHTML', contextId: 7 })).toMatch(/not available to the agent/)
      expect(await refusedWith('Page.createIsolatedWorld', { frameId: 'f-ext' })).toMatch(/not available to the agent/)
      expect(await refusedWith('Page.captureSnapshot')).toMatch(/not available/)
      tab.state.answers['Page.getFrameTree'] = {
        frameTree: {
          frame: { id: 'tab-1', url: 'https://tab-1.test/' },
          childFrames: [{ frame: { id: 'f-ext', url: `${EXT}/menu.html` }, childFrames: [{ frame: { id: 'f-deep', url: 'about:blank' } }] }, { frame: { id: 'f-ad', url: 'https://ads.test/' } }]
        }
      }
      const tree = (await playwright.send('Page.getFrameTree', {}, tab.own)).result as { frameTree: { childFrames: { frame: { id: string } }[] } }
      expect(tree.frameTree.childFrames.map((c) => c.frame.id)).toEqual(['f-ad'])
      expect(await refusedWith('Runtime.evaluate', { expression: '1', contextId: 1, frameId: 'f-deep' })).toMatch(/not available/)
      tab.state.answers['Page.getNavigationHistory'] = { currentIndex: 0, entries: [{ id: 1, url: 'https://tab-1.test/', title: 'Tab' }, { id: 2, url: `${EXT}/options.html`, title: 'Fake Vault' }] }
      const history = (await playwright.send('Page.getNavigationHistory', {}, tab.own)).result as { entries: { url: string; title: string }[] }
      expect(history.entries.map((e) => e.url)).toEqual(['https://tab-1.test/', 'about:blank'])
      expect(await refusedWith('Page.navigateToHistoryEntry', { entryId: 2 })).toMatch(/not available to the agent/)
      expect(await refusedWith('Page.navigateToHistoryEntry', { entryId: 1 })).toBeUndefined()
      tab.state.answers['DOM.getDocument'] = {
        root: {
          nodeId: 1,
          children: [
            { nodeId: 2, nodeName: 'IFRAME', frameId: 'f-ext', contentDocument: { nodeId: 3, documentURL: `${EXT}/menu.html`, children: [{ nodeId: 4, nodeName: 'BUTTON' }] } },
            { nodeId: 5, nodeName: 'IFRAME', frameId: 'f-new', contentDocument: { nodeId: 6, documentURL: `${EXT}/other.html` } },
            { nodeId: 7, nodeName: 'IFRAME', frameId: 'f-ad', contentDocument: { nodeId: 8, documentURL: 'https://ads.test/' } }
          ]
        }
      }
      const doc = (await playwright.send('DOM.getDocument', { depth: -1, pierce: true }, tab.own)).result as { root: { children: { contentDocument?: unknown }[] } }
      expect(doc.root.children.map((c) => !!c.contentDocument)).toEqual([false, false, true])
      expect(await refusedWith('Page.navigate', { url: 'about:blank', frameId: 'f-new' })).toMatch(/not available/)
    })

    it('keeps a tab showing an extension page to setting up and leaving, and never shows a new one', async () => {
      const { playwright, tab } = await withExtensionFrame()
      tab.state.url = `${EXT}/popup.html`
      const answer = async (method: string, params: Record<string, unknown> = {}) => (await playwright.send(method, params, tab.own)).error?.message
      expect(await answer('Runtime.evaluate', { expression: 'document.body.innerText' })).toMatch(/not available to the agent/)
      expect(await answer('Page.captureScreenshot')).toMatch(/not available to the agent/)
      expect(await answer('Accessibility.getFullAXTree')).toMatch(/not available to the agent/)
      expect(await answer('Runtime.enable')).toBeUndefined()
      expect(await answer('Page.navigate', { url: 'https://tab-1.test/' })).toBeUndefined()
      const other = fakeTab('tab-2')
      other.state.url = `${EXT}/welcome.html`
      await expect(bridge.expose(other.page)).rejects.toThrow(/not available to the agent/)
      expect(other.log).toEqual([])
    })
  })

  it('takes every screenshot through its capture hook', async () => {
    const order: string[] = []
    const { url } = await started({
      capture: async (page, take) => {
        order.push(`hide ${page.getURL()}`)
        try {
          return await take()
        } finally {
          order.push('show')
        }
      }
    })
    const playwright = await connect(url)
    const tab = fakeTab('tab-1')
    await bridge.expose(tab.page)
    tab.state.answers['Page.captureScreenshot'] = { data: 'png' }
    expect((await playwright.send('Page.captureScreenshot', { clip: { x: 0, y: 0, width: 10, height: 10, scale: 1 } }, tab.own)).result).toEqual({ data: 'png' })
    expect(order).toEqual(['hide https://tab-1.test/', 'show'])
  })

  it('reads every snapshot through its read hook, and nothing else', async () => {
    const order: string[] = []
    const { url } = await started({
      read: async (page, take) => {
        order.push(`fresh ${page.getURL()}`)
        return take()
      }
    })
    const playwright = await connect(url)
    const tab = fakeTab('tab-1')
    await bridge.expose(tab.page)
    // How playwright-core calls its snapshot: its injected script's `evaluate`, the function's text as an argument.
    const snapshot = {
      functionDeclaration: '(utilityScript, ...args) => utilityScript.evaluate(...args)',
      arguments: [{ objectId: '1' }, { value: true }, { value: { functionText: '({ injected, elements }, o) => injected.ariaSnapshotJSON(elements[0], o)' } }]
    }
    await playwright.send('Runtime.callFunctionOn', snapshot, tab.own)
    await playwright.send('Runtime.callFunctionOn', { functionDeclaration: '() => document.title' }, tab.own)
    expect(order).toEqual(['fresh https://tab-1.test/'])
    expect(tab.log.filter((l) => l.startsWith('Runtime.callFunctionOn'))).toHaveLength(2)
  })

  it('knows the pinned playwright-core’s snapshot by the function it sends', () => {
    expect(readsSnapshot('Runtime.evaluate', { expression: 'injected.ariaSnapshot(document.body)' })).toBe(true)
    expect(readsSnapshot('DOM.getDocument', { depth: -1 })).toBe(false)
    // The bundle's snapshot still calls `callOnSelector` with a function naming `ariaSnapshot`, sent as its text: if
    // this changes, the walls' hook on snapshots (`withFreshWalls`) must find another way in.
    const root = dirname(createRequire(import.meta.url).resolve('playwright-core/package.json'))
    const bundle = readFileSync(join(root, 'lib/coreBundle.js'), 'utf8')
    expect(bundle).toMatch(/callOnSelector\(\{ selector: selector \|\| documentRootSelector[^]{0,200}injected\.ariaSnapshotJSON\(/)
    expect(bundle).toContain('const documentRootSelector = "body,frameset')
    expect(bundle).toContain('functionText: String(pageFunction)')
  })
})

