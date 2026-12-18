import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import type { WebContents } from 'electron'
import { createConnection } from '@playwright/mcp'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { Server } from '@modelcontextprotocol/sdk/server/index.js'
import {
  CallToolRequestSchema,
  ListRootsRequestSchema,
  ListToolsRequestSchema,
  type CallToolResult,
  type Tool
} from '@modelcontextprotocol/sdk/types.js'
import { chromium, type Browser, type BrowserContext, type Page } from 'playwright-core'
import { withoutAgentOverlay } from './agent-overlay'
import { CdpBridge, isExtensionUrl } from './cdp-bridge'
import { withFreshWalls, withoutExtensionUi } from './extensions/walls-dom'
import { hookPage } from './page-hooks'
import { PASTE_FILES, browserCallArgs, browserToolRefusal, playwrightConfig, reviewedTools, savesNamedFile } from './browser-tools'
import { PASTE_FILES_TOOL, markedPage, pasteFiles, pasteInPage } from './paste-files'
import { errorMessage } from '../../../shared/core/errors'
import { sleep } from '../../../shared/core/async'

/** How long one browser tool call may take before the proxy gives up on it (the agent's own client times out first). */
const CALL_TIMEOUT_MS = 10 * 60_000

/** The browser a chat's agent acts on, which changes when it opens, switches or is handed another (see ChatBrowsers.forAgent). */
export interface BrowserTarget {
  /** The browser the next call acts on (opened when the chat drives none). Throws to refuse the call with that message. */
  current(): { id: string; tabs: SessionTabs }
  /** The browser still exists (closed ones lose their Playwright server). */
  alive(id: string): boolean
  /** A call saved a file the agent named (in the output folder): the chat counts it as a change the agent made. */
  wrote(): void
}

/** One browser's tabs, as the agent's tools see them (see browser-tabs.ts). */
export interface SessionTabs {
  /** The tabs' contents, in tab-strip order. */
  tabs(): WebContents[]
  /** The active tab, opened if every tab was closed. */
  current(): WebContents
  /** Opens a blank tab and shows it. */
  open(): WebContents
  /** Shows this tab to the user. */
  activate(wc: WebContents): void
  /** Calls back with every tab that opens from now on (the user's, the page's popups, the agent's). */
  onTabOpened(listener: (wc: WebContents) => void): () => void
}

/** A browser's tabs as the agent's tools list them: not one showing an extension's page (the bridge refuses it too). */
export function agentTabs(session: Pick<SessionTabs, 'tabs'>): WebContents[] {
  return session.tabs().filter((wc) => !isExtensionUrl(wc.getURL()))
}

/**
 * Over the CDP bridge, every tab of every session the agents use is a page of one shared context. This wraps that
 * context so Playwright MCP sees exactly the session's own tabs: `pages()` lists them, `newPage()` opens one in the
 * session, and 'page' events announce only the session's tabs (`announce` feeds them).
 */
function scopeToTabs(
  context: BrowserContext,
  pages: () => Page[],
  newPage: () => Promise<Page>,
  pageListeners: Set<(page: Page) => void>
): BrowserContext {
  const subscribe = new Set(['on', 'addListener', 'once', 'prependListener'])
  const unsubscribe = new Set(['off', 'removeListener'])
  return new Proxy(context, {
    get(target, prop) {
      if (prop === 'pages') return pages
      if (prop === 'newPage') return newPage
      // The context belongs to the app, not to one agent connection.
      if (prop === 'close') return async () => {}
      // No browser handle: isolated contexts would escape the session's tabs.
      if (prop === 'browser') return () => null
      if (typeof prop === 'string' && (subscribe.has(prop) || unsubscribe.has(prop))) {
        return (event: string, listener: (...args: unknown[]) => void) => {
          if (event !== 'page') return (target as unknown as Record<string, (e: string, l: (...args: unknown[]) => void) => unknown>)[prop](event, listener)
          // Pages of other sessions must never be announced to this one.
          if (subscribe.has(prop)) pageListeners.add(listener)
          else pageListeners.delete(listener)
        }
      }
      const value = Reflect.get(target, prop, target)
      return typeof value === 'function' ? value.bind(target) : value
    }
  })
}

/**
 * Connects Playwright to the session browsers' tabs (through the CDP bridge, `cdp-bridge.ts`: only the tabs shown to
 * it, never the app window) and builds Playwright MCP servers that drive one session's browser tabs.
 */
export class PlaywrightBridge {
  private browser: Promise<Browser> | null = null
  private cdp: CdpBridge | null = null
  private targetIds = new WeakMap<Page, string>()

  /** The CDP bridge's loopback port, once the agent's browser tools started it. */
  get cdpPort(): number | undefined {
    return this.cdp?.port ?? undefined
  }

  constructor() {
    exposeAgentToolsForTry(this)
  }

  private bridge(): CdpBridge {
    // Every screenshot Playwright takes (the page, an element, full page) leaves out the cursor and glow drawn for the
    // user and every extension's drawing, whatever "Agents can use it" says: at the CDP command, so none escapes. Every
    // snapshot waits for the walls' marks in its tab: the extensions agents can't use hidden, those they can left.
    return (this.cdp ??= new CdpBridge({
      capture: (page, take) => withoutAgentOverlay(page as unknown as WebContents, () => withoutExtensionUi(page, take)),
      read: (page, take) => withFreshWalls(page, take)
    }))
  }

  private async context(): Promise<BrowserContext> {
    if (!this.browser) {
      this.browser = (async () => {
        const url = await this.bridge().start()
        // noDefaults: no Browser.setDownloadBehavior (or focus emulation) sent; downloads are the sessions' own
        // (will-download, see downloads.ts).
        return chromium.connectOverCDP(url, { noDefaults: true } as unknown as Parameters<typeof chromium.connectOverCDP>[0])
      })()
      this.browser.catch(() => (this.browser = null))
    }
    const browser = await this.browser
    if (!browser.isConnected()) {
      this.browser = null
      return this.context()
    }
    return browser.contexts()[0]
  }

  /** Shows this webContents to Playwright (`CdpBridge.expose`) and finds its Page. */
  async pageFor(wc: WebContents): Promise<Page> {
    const context = await this.context()
    const wanted = await this.bridge().expose(wc)
    // A tab just shown takes a moment to show up on the Playwright side.
    for (let attempt = 0; attempt < 60; attempt++) {
      for (const page of context.pages()) {
        let id = this.targetIds.get(page)
        if (!id) {
          try {
            const cdp = await context.newCDPSession(page)
            id = ((await cdp.send('Target.getTargetInfo')) as { targetInfo: { targetId: string } }).targetInfo.targetId
            await cdp.detach().catch(() => {})
            this.targetIds.set(page, id)
          } catch {
            continue // page went away while we were asking
          }
        }
        if (id === wanted) return page
      }
      await sleep(100)
    }
    throw new Error("Could not connect the browser tools to this session's browser view.")
  }

  /**
   * The MCP server one agent connection talks to: Playwright MCP's tools, each call run by a Playwright MCP server
   * bound to the chat's current browser (one per browser, made on its first call, so element refs and tab numbers stay
   * that browser's). Switching browsers is the next call going to another server; the connection never changes.
   * `secrets` (name → value): the agent types a name to fill in its value, and values are replaced by
   * `<secret>NAME</secret>` in tool results. `workspace` (the session's folder) is the MCP root, where files the agent
   * gives a page (an upload's) must be; without it Playwright MCP falls back to the app's own working directory. Files
   * the agent saves (a screenshot, browser_evaluate's `filename`) go only in `outputDir` (`browserCallArgs`).
   */
  async createServer(target: BrowserTarget, workspace: string, outputDir: string, secrets: Record<string, string>): Promise<Server> {
    const inner = new Map<string, Promise<Client>>()
    // The pages each browser's Playwright MCP server was shown, by its client (the paste looks for its current one).
    const pagesOf = new WeakMap<Client, () => Page[]>()
    const connect = async (tabs: SessionTabs | null): Promise<Client> => {
      const { server, pages } = await this.createBrowserServer(tabs, outputDir, secrets)
      const [clientSide, serverSide] = InMemoryTransport.createLinkedPair()
      await server.connect(serverSide)
      const client = new Client({ name: 'renshi', version: '1.0.0' }, { capabilities: { roots: {} } })
      client.setRequestHandler(ListRootsRequestSchema, async () => ({ roots: [{ uri: pathToFileURL(workspace).href, name: 'session' }] }))
      await client.connect(clientSide)
      pagesOf.set(client, pages)
      return client
    }
    const clientFor = (id: string, tabs: SessionTabs) => {
      let client = inner.get(id)
      if (!client) {
        client = connect(tabs)
        client.catch(() => inner.delete(id))
        inner.set(id, client)
      }
      return client
    }
    const prune = () => {
      for (const [id, client] of inner) {
        if (target.alive(id)) continue
        inner.delete(id)
        void client.then((c) => c.close()).catch(() => {})
      }
    }
    // The tool list is the same for every browser: read once from a server bound to none (listing opens no browser),
    // only the reviewed tools (browser-tools.ts), then Renshi's paste (paste-files.ts).
    let tools: Promise<Tool[]> | null = null
    const listTools = () => {
      if (!tools) {
        tools = connect(null).then(async (client) => {
          const list = (await client.listTools()).tools
          void client.close().catch(() => {})
          return [...reviewedTools(list), PASTE_FILES_TOOL]
        })
        tools.catch(() => (tools = null))
      }
      return tools
    }

    const server = new Server({ name: 'playwright', version: '1.0.0' }, { capabilities: { tools: {} } })
    server.setRequestHandler(ListToolsRequestSchema, async () => ({ tools: await listTools() }))
    server.setRequestHandler(CallToolRequestSchema, async (request, extra): Promise<CallToolResult> => {
      // First, so a tool that is not reviewed (a page's webmcp_* included) never opens or reaches a browser.
      const refusal = browserToolRefusal(request.params.name)
      if (refusal) return refusal
      // Files it saves only in the output folder, with a safe extension, and files it gives a page only from the
      // session's folder; also before a browser is chosen.
      const call = browserCallArgs(request.params.name, request.params.arguments ?? {}, outputDir, workspace)
      if ('refusal' in call) return call.refusal
      prune()
      let browser: { id: string; tabs: SessionTabs }
      try {
        browser = target.current()
      } catch (err) {
        return { content: [{ type: 'text', text: errorMessage(err) }], isError: true }
      }
      const client = await clientFor(browser.id, browser.tabs)
      const options = { signal: extra.signal, timeout: CALL_TIMEOUT_MS }
      if (request.params.name === PASTE_FILES) {
        return pasteFiles(
          {
            click: async (args) => (await client.callTool({ name: 'browser_click', arguments: args }, undefined, options)) as CallToolResult,
            mark: async (script) => (await client.callTool({ name: 'browser_evaluate', arguments: { function: script } }, undefined, options)) as CallToolResult,
            // The page Playwright MCP marked: its current one, where the click went (not the tab the user shows).
            paste: async (token, files) => {
              const page = await markedPage(pagesOf.get(client)?.() ?? [], token)
              if (!page) throw new Error("the agent's tab was not found")
              return page.evaluate(pasteInPage, files)
            },
            snapshot: async () => (await client.callTool({ name: 'browser_snapshot', arguments: {} }, undefined, options)) as CallToolResult
          },
          call.args
        )
      }
      const result = (await client.callTool({ ...request.params, arguments: call.args }, undefined, options)) as CallToolResult
      if (savesNamedFile(request.params.name, call.args) && !result.isError) target.wrote()
      return result
    })
    server.onclose = () => {
      for (const client of inner.values()) void client.then((c) => c.close()).catch(() => {})
      inner.clear()
    }
    return server
  }

  /**
   * A Playwright MCP server bound to one browser's tabs (`null`: none, for listing the tools only), and the pages it
   * was shown.
   */
  private async createBrowserServer(
    session: SessionTabs | null,
    outputDir: string,
    secrets: Record<string, string>
  ): Promise<{ server: Server; pages: () => Page[] }> {
    if (!session) return { server: await this.connectPlaywright(null, outputDir, secrets), pages: () => [] }
    const context = await this.context()
    const pages = new Map<WebContents, Page>()
    const listeners = new Set<(page: Page) => void>()
    const announced = new WeakSet<Page>()
    // The Playwright Page of a tab, announced once to Playwright MCP (which then lists it in browser_tabs).
    const adopt = async (wc: WebContents): Promise<Page> => {
      let page = pages.get(wc)
      if (!page || page.isClosed()) {
        page = await this.pageFor(wc)
        pages.set(wc, page)
        page.once('close', () => pages.delete(wc))
      }
      // browser_tabs select shows that tab to the user (screenshots are the bridge's `capture`). Hooked once per page, this
      // connection's browser winning (see page-hooks.ts).
      hookPage(page, { activate: () => session.activate(wc), screenshot: (take) => take() })
      if (!announced.has(page)) {
        announced.add(page)
        for (const listener of listeners) listener(page)
      }
      return page
    }
    await adopt(session.current())
    await Promise.all(session.tabs().map((wc) => adopt(wc).catch(() => null)))
    const offTabs = session.onTabOpened((wc) => void adopt(wc).catch(() => {}))
    const scoped = scopeToTabs(
      context,
      () =>
        agentTabs(session)
          .flatMap((wc) => pages.get(wc) ?? [])
          .filter((p) => !p.isClosed()),
      () => adopt(session.open()),
      listeners
    )
    const server = await this.connectPlaywright(scoped, outputDir, secrets)
    const onclose = server.onclose
    server.onclose = () => {
      offTabs()
      onclose?.()
    }
    return { server, pages: () => [...pages.values()].filter((p) => !p.isClosed()) }
  }

  /** Playwright MCP over `context` (null: a server only asked for its tool list). */
  private async connectPlaywright(context: BrowserContext | null, outputDir: string, secrets: Record<string, string>): Promise<Server> {
    // Snapshots, screenshots and logs land where the agent can read them, in a folder that ignores itself in git.
    mkdirSync(outputDir, { recursive: true })
    writeFileSync(join(outputDir, '.gitignore'), '*\n')
    return (await createConnection(
      playwrightConfig(outputDir, secrets),
      async () => {
        if (!context) throw new Error('No browser.')
        return context as unknown as Awaited<ReturnType<NonNullable<Parameters<typeof createConnection>[1]>>>
      }
    )) as unknown as Server
  }

  async dispose() {
    const browser = await this.browser?.catch(() => null)
    this.browser = null
    // Disconnects only; the pages are Electron's and stay open.
    await browser?.close().catch(() => {})
    this.cdp?.close()
    this.cdp = null
  }
}

/**
 * The walls' matrix check (`scripts/try-examples/browser-extensions-walls.cjs`) calls the agent's browser tools as an
 * agent's call arrives (this bridge, its CDP bridge and scope) on tabs it names, with no agent and no chat message:
 * only when launched from the repository (`electron .`, never a packaged build) with `RENSHI_TRY_WALLS` set.
 */
function exposeAgentToolsForTry(bridge: PlaywrightBridge) {
  if (!process.defaultApp || !process.env.RENSHI_TRY_WALLS) return
  const g = globalThis as { __renshiTryAgentTools?: unknown }
  if (g.__renshiTryAgentTools) return
  g.__renshiTryAgentTools = async (tabIds: number[], outputDir: string) => {
    const { webContents } = await import('electron')
    const alive = () => tabIds.map((id) => webContents.fromId(id)).filter((wc): wc is WebContents => !!wc && !wc.isDestroyed())
    const tabs: SessionTabs = {
      tabs: alive,
      current: () => alive()[0],
      open: () => {
        throw new Error('No new tab in the walls check.')
      },
      activate: () => {},
      onTabOpened: () => () => {}
    }
    const server = await bridge.createServer({ current: () => ({ id: 'try', tabs }), alive: () => true, wrote: () => {} }, outputDir, outputDir, {})
    const [clientSide, serverSide] = InMemoryTransport.createLinkedPair()
    await server.connect(serverSide)
    const client = new Client({ name: 'walls-check', version: '0' })
    await client.connect(clientSide)
    return {
      call: (name: string, args: Record<string, unknown> = {}) => client.callTool({ name, arguments: args }, undefined, { timeout: 30_000 }),
      list: () => client.listTools(),
      close: () => client.close()
    }
  }
}

