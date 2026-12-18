import type { ToolPage } from '../../../shared/core/agents'
import {
  callableByPage,
  LIMITS,
  type CallRow,
  type ConnectorSource,
  type DeclaredSites,
  type PageContext,
  type ResultContent,
  type ResultFailure,
  type ResultResource,
  type ResultSource,
  type ResultTool,
  type SavedCall
} from '../shared'
import type { ResultStore, SavedPage, StoredCall } from './store'
import type { ChatEventProperties } from '../../../shared/core/telemetry-events'

/** What a chat's results need of it (core's `Chat`). */
export interface ChatResultsHost {
  /** The pages of the chat's agent as it runs now (`Runner.pages`): undefined for an agent that shows none (yet). */
  source(): ResultSource | undefined
  /** The pages of the installed apps' connectors the chat has, whatever its agent: theirs, never the agent's. */
  connectors?(): ConnectorSource | undefined
  /** The session's saved pages and results. */
  store(): ResultStore
  /** Puts the call's page on its row, or takes it off (the page could not be read: the row shows as any other). */
  mark(callId: string, page: ToolPage | undefined): void
  /** Its chat adds its ids. */
  track<E extends 'tool_page_read' | 'tool_page_call' | 'tool_page_failed'>(event: E, properties: ChatEventProperties<E>): void
}

/**
 * The page an MCP server ships in a `ui://` resource: its HTML (`text/html`, MCP Apps' `;profile=mcp-app`) and the sites it
 * declares. Undefined for anything else.
 */
export function resourcePage(resource: ResultResource | undefined, uri: string): SavedPage | undefined {
  const contents = Array.isArray(resource?.contents) ? resource.contents : []
  const item = contents.find((c) => c?.uri === uri) ?? contents[0]
  if (!item || !/^text\/html(\s*;|$)/i.test(item.mimeType ?? '')) return undefined
  const html = typeof item.text === 'string' ? item.text : typeof item.blob === 'string' ? Buffer.from(item.blob, 'base64').toString('utf8') : undefined
  if (html === undefined || !html.trim() || html.length > LIMITS.pageBytes) return undefined
  const ui = (item._meta as { ui?: { csp?: unknown } } | undefined)?.ui
  const csp = ui?.csp && typeof ui.csp === 'object' ? (ui.csp as DeclaredSites) : undefined
  return { html, ...(csp && { csp }) }
}

/** The servers a row's name (`mcp__<server>__<tool>`) may be of: a server's name may hold `__` too. */
function rowServers(name: string): string[] {
  const parts = name.split('__').slice(1, -1)
  return parts.map((_, i) => parts.slice(0, i + 1).join('__'))
}

/** What an app's page in the chat has to tell the agent (`ChatResults.pendingContexts`). */
export interface PendingContext {
  callId: string
  /** The app's holder (`AppHolder.id`), and the tool as people name it. */
  holder: string
  tool: string
  text: string
  at: number
}

/** A call's page context before it was told (`ChatResults.told`), to put back (`untold`). */
export interface ToldContext {
  callId: string
  context: PageContext
}

/** What an app's own tool's `run` gave, as JSON, for its page in the chat: past this the call shows as its row. */
export const APP_DATA_MAX = 1024 * 1024

const isObject = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value)

/**
 * A chat's calls whose server ships a page. At the call's start its row gets the page (the frame shows at once) while
 * the page is read and kept with its input; at its end its whole result is kept. The window then opens a kept call:
 * the tool is never called again for it, and a chat reopened after a restart shows it from what was kept.
 */
export class ChatResults {
  /** Calls whose page is being read, with whether it was kept: the window's `open` waits for it. */
  private reading = new Map<string, Promise<boolean>>()
  /** Rows of the connectors' calls whose page is kept: their whole result comes from what passed through the connector. */
  private connectorRows = new Map<string, CallRow>()
  /** Calls started here whose page was not shown yet: their first showing is fresh, not shown again. */
  private fresh = new Set<string>()

  constructor(private host: ChatResultsHost) {}

  /** Where a server's pages come from: an app's connector's from the connector, the others' from the agent. */
  private sourceOf(server: string): ResultSource | undefined {
    const connectors = this.host.connectors?.()
    return connectors?.owns(server) ? connectors : this.host.source()
  }

  /** A call of the agent started: when its server ships a page, its row says so and the page is read. */
  started(call: CallRow) {
    if (!call.name.startsWith('mcp__') || this.reading.has(call.id)) return
    const connectors = this.host.connectors?.()
    const ofConnector = !!connectors && rowServers(call.name).some((server) => connectors.owns(server))
    const source = ofConnector ? connectors : this.host.source()
    if (!source) return
    const reading = (async () => {
      const ref = await source.page(call.name).catch(() => undefined)
      if (!ref) return false
      const title = 'app' in ref ? ref.app.title : undefined
      this.host.mark(call.id, { server: ref.server, ...(title && { title }) })
      const input = isObject(call.input) ? call.input : {}
      if ('app' in ref) {
        // SDK 1.6: an app's own tool's call, shown by the app's own page; its data comes with its end.
        const kept = !!ofConnector && this.host.store().saveApp(call.id, { server: ref.server, app: ref.app, input })
        if (!kept) this.host.mark(call.id, undefined)
        else this.connectorRows.set(call.id, call)
        return kept
      }
      const page = resourcePage(await source.read(ref.server, ref.uri).catch(() => undefined), ref.uri)
      const kept = !!page && this.host.store().savePage(call.id, { server: ref.server, uri: ref.uri, input }, page)
      if (!kept) this.host.mark(call.id, undefined)
      else if (ofConnector) this.connectorRows.set(call.id, call)
      this.host.track('tool_page_read', { kept })
      return kept
    })()
    this.reading.set(call.id, reading)
    this.fresh.add(call.id)
  }

  /**
   * Whether the window's showing of this call's page is one again from what was kept (a chat that came back, Try again),
   * rather than the first of a call started in this chat: a fresh result's addresses cannot have expired.
   */
  reopening(callId: string): boolean {
    return !this.fresh.delete(callId)
  }

  /**
   * A call ended. `result`: its whole result as the agent gave it; without one (an agent that gives only text, a failed
   * call) the text the row shows, as MCP's result.
   */
  async ended(callId: string, ended: { result?: ResultContent; output?: string; error: boolean }) {
    if (!(await this.reading.get(callId))) return
    const row = this.connectorRows.get(callId)
    this.connectorRows.delete(callId)
    const connectors = this.host.connectors?.()
    const passed = row && connectors?.result(row)
    const result: ResultContent = passed ?? ended.result ?? { content: [{ type: 'text', text: ended.output ?? '' }], ...(ended.error && { isError: true }) }
    const store = this.host.store()
    if (store.call(callId)?.app) {
      // An app's page gets what `run` gave; too large for it, the call shows as its row.
      const data = row && connectors?.data?.(row)
      if (data && !store.saveData(callId, data.value, APP_DATA_MAX)) this.host.mark(callId, undefined)
    }
    store.saveResult(callId, result)
  }

  /**
   * SDK 1.6: what an app's page told the agent about its call (`chat.setContext`), the latest replacing the one before;
   * false when the call is no app's. Kept with the call: `told` says what already went.
   */
  async setContext(callId: string, text: string): Promise<boolean> {
    const saved = await this.call(callId)
    if (!saved?.app) return false
    const context: PageContext = { ...saved.context, pending: { text, at: Date.now() } }
    if (context.told === text) delete context.pending
    this.host.store().saveContext(callId, context)
    return true
  }

  /**
   * SDK 1.6: the context of these calls went with a message: not said again (`PageContext.told`). Gives each one's
   * context before, for `untold`.
   */
  told(callIds: string[]): ToldContext[] {
    if (!callIds.length) return []
    const store = this.host.store()
    const before: ToldContext[] = []
    for (const callId of callIds) {
      const context = store.call(callId)?.context
      if (!context?.pending) continue
      before.push({ callId, context })
      store.saveContext(callId, { told: context.pending.text })
    }
    return before
  }

  /**
   * SDK 1.6: the message that carried these (`told`) did not reach the agent: each waits again as it was, unless the
   * page said something new since (that one waits already).
   */
  untold(before: ToldContext[]) {
    const store = this.host.store()
    for (const { callId, context } of before) {
      const now = store.call(callId)?.context
      if (now && !now.pending && now.told === context.pending?.text) store.saveContext(callId, context)
    }
  }

  /** SDK 1.6: the calls of `callIds` whose page has something to tell the agent, newest first. */
  pendingContexts(callIds: Iterable<string>): PendingContext[] {
    const ids = [...callIds]
    // A chat without pages reads no store.
    if (!ids.length) return []
    const store = this.host.store()
    return ids
      .flatMap((callId) => {
        const saved = store.call(callId)
        const app = saved?.app
        const pending = app && saved.context?.pending
        return pending && pending.text !== saved.context?.told ? [{ callId, holder: app.holder, tool: app.title ?? app.tool, text: pending.text, at: pending.at }] : []
      })
      .sort((a, b) => b.at - a.at)
  }

  /** The kept call, once its page was read (undefined: there is none). */
  async load(callId: string): Promise<StoredCall | undefined> {
    await this.reading.get(callId)
    return this.host.store().load(callId)
  }

  /** The call's saved part, without its page. */
  async call(callId: string): Promise<SavedCall | undefined> {
    await this.reading.get(callId)
    return this.host.store().call(callId)
  }

  /** The page's height, for next time. */
  async saveHeight(callId: string, height: number) {
    await this.reading.get(callId)
    this.host.store().saveHeight(callId, height)
  }

  /** The tools of the call's server a page may see; none while its agent does not run. */
  async tools(server: string): Promise<ResultTool[]> {
    return (await this.sourceOf(server)?.tools(server).catch(() => undefined)) ?? []
  }

  /** A tool of the call's server, for its page: only one its server lets pages call. */
  async callTool(callId: string, name: string, args: Record<string, unknown>): Promise<ResultContent> {
    const saved = await this.call(callId)
    const source = saved && this.sourceOf(saved.server)
    if (!saved || !source) throw new Error('The agent is not running.')
    const tool = (await source.tools(saved.server)).find((t) => t.name === name)
    if (!tool || !callableByPage(tool)) throw new Error('This tool is not available to the page.')
    try {
      const result = await source.call(saved.server, name, isObject(args) ? args : {})
      this.host.track('tool_page_call', { done: true })
      return result
    } catch (err) {
      this.host.track('tool_page_call', { done: false })
      throw err
    }
  }

  /** A `ui://` resource of the call's server. */
  async readResource(callId: string, uri: string): Promise<ResultResource> {
    const saved = await this.call(callId)
    const source = saved && this.sourceOf(saved.server)
    if (!saved || !source || !/^ui:\/\/\S+$/.test(uri) || uri.length > LIMITS.linkSize) throw new Error('This resource is not available to the page.')
    return source.read(saved.server, uri)
  }

  /** The call's page could not be shown; one whose pictures expired is not tried again. */
  async failed(callId: string, reason: ResultFailure) {
    this.host.track('tool_page_failed', { reason })
    if (reason !== 'expired') return
    await this.reading.get(callId)
    this.host.store().saveExpired(callId)
  }
}
