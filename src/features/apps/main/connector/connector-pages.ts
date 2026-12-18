import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js'
import { toolUi, type CallRow, type ConnectorSource, type ResultContent, type ResultResource, type ResultTool, type ToolPageRef } from '../../../interactive-results/shared'
import { connectorOf, toolAccess } from '../../shared'
import { holder } from '../keys/holders'
import type { ChatConnector } from './agent-connectors'
import { asksOf, callConnectorTool, connectorLive, forAgent, readConnectorResource, type ConnectorTarget } from './connector'
import { toolPage } from './own-source'

/**
 * The `_meta` key under which an agent sends a call's id with `tools/call`: its row's id. Proven with the real CLIs
 * (`pnpm check:agents`): Claude Code 2.1.346 and Copilot 1.0.128 send theirs; Codex and DeepSeek send none.
 */
export const CALL_ID_META = ['claudecode/toolUseId', 'com.github.copilot/toolCallId'] as const

/** DeepSeek cuts a server's name to 32 characters in its tools' names (features/agents' `deepseek.ts`). */
const DEEPSEEK_NAME = 32
/** Calls kept until their row ends: a call whose row never ends (a subagent's) is dropped past this many. */
const KEPT = 50

/** What the chat's pages of its connectors need of it. */
export interface ConnectorPagesHost {
  /** The apps' servers its agent was given (or would get now), by the name it knows each under. */
  connectors(): Array<Pick<ChatConnector, 'installationId' | 'server' | 'name'>>
  /** What a call goes through: the chat's permission mode and its asking. */
  target(): ConnectorTarget
  /** The agent's calls still running, as their rows have them. */
  running(): CallRow[]
}

/** A call the agent made through a connector, until its row takes its result. */
interface Passed {
  server: string
  tool: string
  /** Its arguments as canonical JSON. */
  args: string
  /** The row it is, by the id the agent sent, else by the running row it was matched to at its start. */
  row?: string
  /** Its answer, once it came. */
  result?: CallToolResult
  /** SDK 1.6: what an app's own tool's `run` gave, for its page in the chat. */
  data?: { value: unknown }
}

/** JSON with every object's keys sorted: the same arguments read the same whoever wrote them. */
function canonical(value: unknown): string {
  return JSON.stringify(value ?? {}, (_, v: unknown) =>
    v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) : v
  )
}

/** A result as a page is sent it: MCP's `CallToolResult`, its fields as they came. */
function asResult(answer: CallToolResult): ResultContent {
  const { content, structuredContent, isError, _meta } = answer
  return { content: Array.isArray(content) ? content : [], ...(structuredContent && { structuredContent }), ...(isError && { isError }), ...(_meta && { _meta }) }
}

/**
 * The pages of a chat's connectors (features/interactive-results' `ConnectorSource`), for every agent: Renshi is the
 * client of the vendor's server, so it reads a tool's `_meta.ui` and the page itself, and sees each call's whole answer
 * pass. A page's tool call goes through the connector's own rules (`callConnectorTool`).
 *
 * A call is matched to its transcript row by the id the agent sent (`CALL_ID_META`), else by server, tool and
 * arguments: at the call, the first running row of them no other call took; at the row's end, the first such call left.
 */
export class ConnectorPages implements ConnectorSource {
  private passed: Passed[] = []
  /** The data of the calls `result` took, until `data` takes it (by row id). */
  private taken = new Map<string, { value: unknown }>()

  constructor(private host: ConnectorPagesHost) {}

  /** The connector a server's name is (DeepSeek's may be cut), as the agent names it. */
  private connector(server: string): Pick<ChatConnector, 'installationId' | 'server' | 'name'> | undefined {
    const all = this.host.connectors()
    return all.find((c) => c.name === server) ?? (server.length === DEEPSEEK_NAME ? all.find((c) => c.name.startsWith(server)) : undefined)
  }

  /** The connector and tool a row's name (`mcp__<server>__<tool>`) calls, with the server's name as the row has it. */
  private ofRow(name: string): { connector: Pick<ChatConnector, 'installationId' | 'server' | 'name'>; server: string; tool: string } | undefined {
    for (const connector of this.host.connectors()) {
      for (const server of new Set([connector.name, connector.name.slice(0, DEEPSEEK_NAME)])) {
        const prefix = `mcp__${server}__`
        if (name.startsWith(prefix) && name.length > prefix.length) return { connector, server, tool: name.slice(prefix.length) }
      }
    }
    return undefined
  }

  owns(server: string): boolean {
    return !!this.connector(server)
  }

  async page(tool: string): Promise<ToolPageRef | undefined> {
    const found = this.ofRow(tool)
    if (!found) return undefined
    const live = await connectorLive(found.connector.installationId, found.connector.server).catch(() => undefined)
    const listed = live?.tools.find((t) => t.name === found.tool)
    // SDK 1.6: an app's own tool names a page of the app, which its own frame draws (never a `ui://` page).
    const path = listed && forAgent(listed) ? toolPage(listed) : undefined
    if (listed && path) {
      const title = listed.title ?? listed.annotations?.title
      return { server: found.server, app: { holder: found.connector.installationId, path, tool: found.tool, ...(title && { title }) } }
    }
    const uri = listed && toolUi(listed).uri
    return uri ? { server: found.server, uri } : undefined
  }

  async read(server: string, uri: string): Promise<ResultResource> {
    const connector = this.connector(server)
    if (!connector) throw new Error(`No connector ${server} in this chat.`)
    return (await readConnectorResource(connector.installationId, connector.server, uri, this.host.target().sessionId)) as ResultResource
  }

  async tools(server: string): Promise<ResultTool[]> {
    const connector = this.connector(server)
    if (!connector) return []
    const state = connectorOf(holder(connector.installationId), connector.server)
    if (state?.off) return []
    const { tools } = await connectorLive(connector.installationId, connector.server)
    return tools.flatMap((t) => {
      if (toolAccess(state, { name: t.name, readOnly: t.annotations?.readOnlyHint === true, asks: asksOf(t) }) === 'off') return []
      const { visibility } = toolUi(t)
      return [{ name: t.name, ...(visibility && { visibility }) }]
    })
  }

  async call(server: string, tool: string, args: Record<string, unknown>): Promise<ResultContent> {
    const connector = this.connector(server)
    if (!connector) throw new Error(`No connector ${server} in this chat.`)
    // Asked as any call of the chat: a question still open when the chat closes is denied with it.
    const answer = await callConnectorTool(connector.installationId, connector.server, connector.name, this.host.target(), { name: tool, args, page: true }, new AbortController().signal)
    return asResult(answer)
  }

  /**
   * The agent called `tool` of the connector `server` (its proxy, `connectorServer`): kept to give its row the answer.
   * Returns what takes the answer once it came.
   */
  called(call: { server: string; tool: string; args: Record<string, unknown>; meta?: Record<string, unknown> }): (answer: CallToolResult, data?: { value: unknown }) => void {
    const sent = CALL_ID_META.map((key) => call.meta?.[key]).find((id): id is string => typeof id === 'string' && !!id)
    const passed: Passed = { server: call.server, tool: call.tool, args: canonical(call.args), ...(sent && { row: sent }) }
    passed.row ??= this.host.running().find((row) => this.same(passed, row) && !this.passed.some((p) => p.row === row.id))?.id
    this.passed.push(passed)
    if (this.passed.length > KEPT) this.passed.shift()
    return (answer, data) => {
      passed.result = answer
      if (data) passed.data = data
    }
  }

  /** Whether a row is that call: the same connector, tool and arguments. */
  private same(passed: Passed, row: CallRow): boolean {
    const found = this.ofRow(row.name)
    return found?.connector.name === passed.server && found.tool === passed.tool && canonical(row.input) === passed.args
  }

  result(row: CallRow): ResultContent | undefined {
    const at = this.passed.findIndex((p) => p.row === row.id)
    const index = at >= 0 ? at : this.passed.findIndex((p) => !p.row && p.result && this.same(p, row))
    const passed = this.passed[index]
    if (!passed?.result) return undefined
    this.passed.splice(index, 1)
    if (passed.data) {
      this.taken.set(row.id, passed.data)
      while (this.taken.size > KEPT) this.taken.delete(this.taken.keys().next().value!)
    }
    return asResult(passed.result)
  }

  data(row: CallRow): { value: unknown } | undefined {
    const found = this.taken.get(row.id)
    this.taken.delete(row.id)
    return found
  }
}
