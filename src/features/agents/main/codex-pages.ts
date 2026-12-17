import type { McpToolCallItem } from '@openai/codex-sdk'
import type { ResultContent, ResultResource, ResultSource, ResultTool, ToolPageRef } from '../../interactive-results/shared'
import { toolUi } from '../../interactive-results/shared'
import { wholeResult } from './claude-pages'
import { openCodexAppServer, type CodexAppServer, type CodexAppServerLaunch } from './codex-workspaces/app-server'
import { mcpRowName } from './tool-rows'

/**
 * Codex's pages. `codex exec` never tells servers it shows pages and reads no resource, so a side `codex app-server`
 * does, started at the chat's first call of a user's server and ended with its process: `mcpServerStatus/list` gives a
 * server's tools with their `_meta.ui`, `mcpServer/resource/read` a page (no conversation needed), and
 * `mcpServer/tool/call` a page's call, in an ephemeral thread of its own. It tells servers it shows pages
 * (`CODEX_PAGES.capabilities`). Proven on Codex 0.175.
 */
export const CODEX_PAGES = {
  capabilities: { extensions: { 'io.modelcontextprotocol/ui': { mimeTypes: ['text/html;profile=mcp-app'] } } },
  /** A list or a read; a call may take as long as a connector's. */
  readMs: 30_000,
  callMs: 300_000
} as const

/** What `CodexPages` reads of the chat's Codex. */
export interface CodexPagesHost {
  /** How its turns run Codex, for the side app-server: the same config, env and folder (so the same sign-ins). Null before its first turn. */
  launch(): CodexAppServerLaunch | null
  /** One of the app's own servers or the apps' connectors: their pages are not Codex's to show. */
  own(server: string): boolean
  /** Asks the user before a page's call (`PageAsking`): Codex runs it without asking anyone. */
  allows(server: string, tool: string, args: Record<string, unknown>): Promise<boolean>
  /** Starts the app-server (tests give a fake). */
  open?(launch: CodexAppServerLaunch, signal: AbortSignal): Promise<CodexAppServer>
}

const isPlainObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)
const tomlKey = (key: string) => (/^[A-Za-z0-9_-]+$/.test(key) ? key : JSON.stringify(key))

function tomlValue(value: unknown): string {
  if (typeof value === 'string') return JSON.stringify(value)
  if (typeof value === 'number' || typeof value === 'boolean') return String(value)
  if (Array.isArray(value)) return `[${value.map(tomlValue).join(', ')}]`
  if (isPlainObject(value)) {
    const parts = Object.entries(value).flatMap(([key, child]) => (child === undefined ? [] : [`${tomlKey(key)} = ${tomlValue(child)}`]))
    return `{${parts.join(', ')}}`
  }
  throw new Error(`No TOML value for ${String(value)}`)
}

/** The Codex SDK's `config` as the `-c key=value` pairs it passes `codex exec` (its `serializeConfigOverrides`, not exported). */
export function codexConfigArgs(config: Record<string, unknown>, prefix = ''): string[] {
  const entries = Object.entries(config)
  if (prefix && !entries.length) return ['-c', `${prefix}={}`]
  return entries.flatMap(([key, child]) => {
    if (child === undefined) return []
    const path = prefix ? `${prefix}.${key}` : key
    return isPlainObject(child) ? codexConfigArgs(child, path) : ['-c', `${path}=${tomlValue(child)}`]
  })
}

/** A finished call's whole result as `codex exec` gives it (`content`, `structured_content`, `_meta`). */
export function codexWholeResult(item: McpToolCallItem): ResultContent | undefined {
  const result = item.result
  if (!result) return undefined
  return wholeResult({ content: result.content, structuredContent: result.structured_content, _meta: result._meta, ...(item.status === 'failed' && { isError: true }) })
}

type ServerTools = Record<string, { name?: string; _meta?: Record<string, unknown> } | undefined>

/** Codex's pages (features/interactive-results' `ResultSource`), for the user's own MCP servers. */
export class CodexPages implements ResultSource {
  /** This process's MCP calls by their row's name: the server and tool as Codex names them. */
  private calls = new Map<string, { server: string; tool: string }>()
  private server: Promise<CodexAppServer> | undefined
  private stop = new AbortController()
  private thread: Promise<string> | undefined
  /** Each server's tools as the side app-server listed them. */
  private listed = new Map<string, Promise<ServerTools>>()

  constructor(private host: CodexPagesHost) {}

  /** A call started: its row's name is that server's tool. */
  started(server: string, tool: string) {
    this.calls.set(mcpRowName(server, tool), { server, tool })
  }

  /** Codex runs otherwise now (another connection): the side app-server ends, the next page starts another. */
  close() {
    this.stop.abort()
    this.stop = new AbortController()
    this.server = undefined
    this.thread = undefined
    this.listed.clear()
    this.calls.clear()
  }

  private app(): Promise<CodexAppServer> {
    if (this.server) return this.server
    const launch = this.host.launch()
    if (!launch) return Promise.reject(new Error('Codex is not running.'))
    const opening = (this.host.open ?? ((l, signal) => openCodexAppServer(l.executable, signal, l)))({ ...launch, capabilities: CODEX_PAGES.capabilities }, this.stop.signal)
    // A failed start is tried again at the next page.
    this.server = opening
    opening.catch(() => this.server === opening && (this.server = undefined))
    return opening
  }

  private async request<T>(method: string, params: unknown, ms: number = CODEX_PAGES.readMs): Promise<T> {
    return (await this.app()).request<T>(method, params, ms)
  }

  private tools$(server: string): Promise<ServerTools> {
    let listing = this.listed.get(server)
    if (!listing) {
      listing = this.request<{ data?: Array<{ name?: string; tools?: ServerTools }> }>('mcpServerStatus/list', { detail: 'toolsAndAuthOnly', serverName: server }).then(
        (answer) => answer.data?.find((s) => s.name === server)?.tools ?? {}
      )
      this.listed.set(server, listing)
      listing.catch(() => this.listed.get(server) === listing && this.listed.delete(server))
    }
    return listing
  }

  async page(tool: string): Promise<ToolPageRef | undefined> {
    const call = this.calls.get(tool)
    if (!call || this.host.own(call.server)) return undefined
    try {
      const found = (await this.tools$(call.server))[call.tool]
      const uri = found && toolUi(found).uri
      return uri ? { server: call.server, uri } : undefined
    } catch {
      return undefined
    }
  }

  async read(server: string, uri: string): Promise<ResultResource> {
    const { contents } = await this.request<{ contents?: ResultResource['contents'] }>('mcpServer/resource/read', { server, uri })
    if (!Array.isArray(contents)) throw new Error('Codex read no resource.')
    return { contents }
  }

  async tools(server: string): Promise<ResultTool[]> {
    return Object.entries(await this.tools$(server)).map(([name, tool]) => {
      const { visibility } = toolUi(tool ?? {})
      return { name, ...(visibility && { visibility }) }
    })
  }

  async call(server: string, tool: string, args: Record<string, unknown>): Promise<ResultContent> {
    if (this.host.own(server)) throw new Error('This server shows no pages here.')
    if (!this.host.launch()) throw new Error('Codex is not running.')
    if (!(await this.host.allows(server, tool, args))) throw new Error('The user denied this action.')
    const threadId = await this.ephemeralThread()
    const answer = await this.request('mcpServer/tool/call', { threadId, server, tool, arguments: args }, CODEX_PAGES.callMs)
    const result = wholeResult(answer)
    if (!result) throw new Error('The tool gave no result.')
    return result
  }

  /** A thread a call needs, never saved (`ephemeral`), no turn run in it. */
  private ephemeralThread(): Promise<string> {
    const launch = this.host.launch()
    if (!this.thread) {
      const starting = this.request<{ thread?: { id?: string } }>('thread/start', { ephemeral: true, cwd: launch?.cwd, approvalPolicy: 'never' }).then((answer) => {
        if (!answer.thread?.id) throw new Error('Codex started no thread.')
        return answer.thread.id
      })
      this.thread = starting
      starting.catch(() => this.thread === starting && (this.thread = undefined))
    }
    return this.thread
  }
}
