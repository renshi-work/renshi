import type { CopilotSession, SessionEvent } from '@microsoft/copilot-sdk'
import type { ResultContent, ResultResource, ResultSource, ResultTool, ToolPageRef } from '../../interactive-results/shared'
import { toolUi } from '../../interactive-results/shared'
import { wholeResult } from './claude-pages'
import { mcpRowName } from './tool-rows'

type Started = Extract<SessionEvent, { type: 'tool.execution_start' }>['data']
type Completed = Extract<SessionEvent, { type: 'tool.execution_complete' }>['data']

/**
 * How Copilot shows MCP servers' pages (MCP Apps): the session asks for it (`mcp.enableApps`) and the runtime's feature
 * flag is on (`COPILOT_MCP_APPS=true` in its env). Only a session whose `capabilities.ui.mcpApps` says yes tells its
 * servers, and offers `rpc.mcp.apps`. Proven on Copilot CLI 1.0.128.
 */
export const COPILOT_PAGES = { env: 'COPILOT_MCP_APPS' } as const

/** What `CopilotPages` reads of the running Copilot. */
export interface CopilotPagesHost {
  /** The chat's session, null while none runs. */
  session(): Pick<CopilotSession, 'rpc' | 'capabilities'> | null
  /** One of the app's own servers or the apps' connectors: their pages are not Copilot's to show. */
  own(server: string): boolean
  /** Asks the user before a page's call (`PageAsking`): Copilot runs it without asking anyone. */
  allows(server: string, tool: string, args: Record<string, unknown>): Promise<boolean>
}

/** A call's whole result as `tool.execution_complete` gives it (its MCP blocks, `structuredContent`, `mcpResultMeta`). */
export function copilotWholeResult(data: Completed): ResultContent | undefined {
  const result = data.result
  if (!result || (!Array.isArray(result.contents) && result.structuredContent === undefined)) return undefined
  return wholeResult({ content: result.contents ?? [], structuredContent: result.structuredContent, _meta: result.mcpResultMeta, isError: !data.success })
}

/** Copilot's pages (features/interactive-results' `ResultSource`), for the user's own MCP servers. */
export class CopilotPages implements ResultSource {
  /** This process's MCP calls by their row's name: the server and tool as Copilot names them, and what their start said of the tool. */
  private calls = new Map<string, { server: string; tool: string; described: boolean; uri?: string }>()

  constructor(private host: CopilotPagesHost) {}

  /** A call of the main agent started: its tool's `_meta.ui` comes with it. */
  started(data: Started) {
    const { mcpServerName: server, mcpToolName: tool } = data
    if (!server || !tool) return
    const { uri } = toolUi((data.toolDescription ?? {}) as { _meta?: Record<string, unknown> })
    this.calls.set(mcpRowName(server, tool), { server, tool, described: !!data.toolDescription, ...(uri && { uri }) })
  }

  /** The process ended. */
  reset() {
    this.calls.clear()
  }

  private shows(session: ReturnType<CopilotPagesHost['session']>): session is NonNullable<typeof session> {
    return session?.capabilities?.ui?.mcpApps === true
  }

  private session() {
    const session = this.host.session()
    if (!session) throw new Error('Copilot is not running.')
    if (!this.shows(session)) throw new Error('This Copilot shows no pages.')
    return session
  }

  async page(tool: string): Promise<ToolPageRef | undefined> {
    const call = this.calls.get(tool)
    const session = this.host.session()
    if (!call || !this.shows(session) || this.host.own(call.server)) return undefined
    let uri = call.uri
    // A start that says nothing of the tool: its server's list does.
    if (!uri && !call.described) {
      const listed = await session.rpc.mcp.listTools({ serverName: call.server }).catch(() => undefined)
      const found = listed?.tools.find((t) => t.name === call.tool)
      uri = found && toolUi(found as { _meta?: Record<string, unknown> }).uri
    }
    return uri ? { server: call.server, uri } : undefined
  }

  async read(server: string, uri: string): Promise<ResultResource> {
    return (await this.session().rpc.mcp.apps.readResource({ serverName: server, uri })) as ResultResource
  }

  async tools(server: string): Promise<ResultTool[]> {
    const { tools } = await this.session().rpc.mcp.apps.listTools({ serverName: server, originServerName: server })
    return tools.flatMap((tool) => {
      if (typeof tool.name !== 'string') return []
      const { visibility } = toolUi(tool as { _meta?: Record<string, unknown> })
      return [{ name: tool.name, ...(visibility && { visibility }) }]
    })
  }

  async call(server: string, tool: string, args: Record<string, unknown>): Promise<ResultContent> {
    if (this.host.own(server)) throw new Error('This server shows no pages here.')
    this.session()
    if (!(await this.host.allows(server, tool, args))) throw new Error('The user denied this action.')
    const answer = await this.session().rpc.mcp.apps.callTool({ serverName: server, toolName: tool, arguments: args as never, originServerName: server })
    const result = wholeResult(answer)
    if (!result) throw new Error('The tool gave no result.')
    return result
  }
}
