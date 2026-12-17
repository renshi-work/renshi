import type { McpServerStatus, Query } from '@anthropic-ai/claude-agent-sdk'
import type { ResultContent, ResultResource, ResultSource, ResultTool, ToolPageRef } from '../../interactive-results/shared'

/** How Claude Code names a server in its tool names (`claude.ai Linear` → `claude_ai_Linear`). */
export const claudeServerKey = (name: string) => name.replace(/[^a-zA-Z0-9_-]/g, '_')

/**
 * What Claude Code must say it does (`system/init`'s `capabilities`) for a page to show (its tools' `_meta.ui`, reading
 * a `ui://` resource), and for the page to call a tool (the user asked as for the model's own call, its result kept
 * out of the model's context). A CLI without the second ran a page's call with no check at all (2.1.311): refused.
 * `CLAUDE_CODE_MCP_APPS_HOST=1` (not documented) has it tell servers it shows pages. Proven on 2.1.346.
 */
export const CLAUDE_PAGES = {
  env: 'CLAUDE_CODE_MCP_APPS_HOST',
  show: ['mcp_tool_ui_meta_v1', 'mcp_read_resource_v1'],
  call: ['mcp_call_check_permissions_v1', 'mcp_call_result_not_for_model_v1']
} as const

/** What `ClaudePages` reads of the running Claude Code. */
export interface ClaudePagesHost {
  /** The process's query, null when none runs. */
  query(): Pick<Query, 'mcpServerStatus' | 'readMcpResource'> | null
  /** What it said it does, at its `init`. */
  capabilities(): ReadonlySet<string>
  /** One of the app's own servers or the apps' connectors: their pages are not Claude Code's to show. */
  own(server: string): boolean
}

/** A tool's `_meta.ui`, as Claude Code passes it on (`resourceUri`, `visibility`; the flat `ui/resourceUri` deprecated). */
function toolUi(tool: { _meta?: Record<string, unknown> }): { uri?: string; visibility?: string[] } {
  const meta = tool._meta ?? {}
  const ui = meta.ui && typeof meta.ui === 'object' ? (meta.ui as { resourceUri?: unknown; visibility?: unknown }) : {}
  const uri = typeof ui.resourceUri === 'string' ? ui.resourceUri : typeof meta['ui/resourceUri'] === 'string' ? meta['ui/resourceUri'] : undefined
  const visibility = Array.isArray(ui.visibility) ? ui.visibility.filter((v): v is string => typeof v === 'string') : undefined
  return { ...(uri && /^ui:\/\/\S+$/.test(uri) && { uri }), ...(visibility && { visibility }) }
}

/**
 * A result as Claude Code reports it to the SDK (`tool_use_result`) in MCP's shape again: its images are put back as MCP's
 * `{ data, mimeType }` and the line naming the file it saved each one in is left out (no path goes to a page). Undefined
 * for anything that is no MCP result.
 */
export function wholeResult(reported: unknown): ResultContent | undefined {
  if (!reported || typeof reported !== 'object' || Array.isArray(reported)) return undefined
  const r = reported as { content?: unknown; structuredContent?: unknown; isError?: unknown; _meta?: unknown }
  if (!Array.isArray(r.content) && (!r.structuredContent || typeof r.structuredContent !== 'object')) return undefined
  const content = (Array.isArray(r.content) ? r.content : []).flatMap((block: unknown) => {
    const b = block as { type?: unknown; text?: unknown; source?: { type?: unknown; data?: unknown; media_type?: unknown } }
    if (b?.type === 'text' && typeof b.text === 'string' && /^\[Image: source: [^\]]*\]$/.test(b.text.trim())) return []
    if (b?.type === 'image' && b.source?.type === 'base64' && typeof b.source.data === 'string') {
      return [{ type: 'image', data: b.source.data, mimeType: String(b.source.media_type ?? 'image/png') }]
    }
    return block && typeof block === 'object' ? [block] : []
  })
  const record = (value: unknown) => (value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : undefined)
  const structuredContent = record(r.structuredContent)
  const meta = record(r._meta)
  return { content, ...(structuredContent && { structuredContent }), ...(r.isError === true && { isError: true }), ...(meta && { _meta: meta }) }
}

/** The request a page's tool call is (`mcp_call`: not in the SDK's declared `Query`, read from its `request`). */
type Requesting = { request?: (request: Record<string, unknown>) => Promise<unknown> }

/** Claude Code's pages (features/interactive-results' `ResultSource`), for the user's own MCP servers. */
export class ClaudePages implements ResultSource {
  private statuses: McpServerStatus[] = []
  /** Calls a page asked for that may be waiting on the user: the permission card names the page. */
  private asked: Array<{ tool: string; input: string; server: string }> = []

  constructor(private host: ClaudePagesHost) {}

  /** The process started again: what the last one said is gone. */
  reset() {
    this.statuses = []
  }

  private has(names: readonly string[]) {
    const capabilities = this.host.capabilities()
    return names.every((name) => capabilities.has(name))
  }

  private query() {
    const q = this.host.query()
    if (!q) throw new Error('Claude Code is not running.')
    return q
  }

  /** The server and tool a row's name (`mcp__<key>__<tool>`) is, among the servers it last reported. */
  private find(tool: string) {
    for (const status of this.statuses) {
      const prefix = `mcp__${claudeServerKey(status.name)}__`
      const name = tool.startsWith(prefix) ? tool.slice(prefix.length) : undefined
      const found = name && status.tools?.find((t) => t.name === name)
      if (found) return { status, tool: found }
    }
    return undefined
  }

  async page(tool: string): Promise<ToolPageRef | undefined> {
    if (!this.has(CLAUDE_PAGES.show) || !tool.startsWith('mcp__')) return undefined
    try {
      if (!this.find(tool)) this.statuses = await this.query().mcpServerStatus()
    } catch {
      return undefined
    }
    const found = this.find(tool)
    const uri = found && toolUi(found.tool).uri
    return found && uri && !this.host.own(found.status.name) ? { server: found.status.name, uri } : undefined
  }

  async read(server: string, uri: string): Promise<ResultResource> {
    if (!this.has(CLAUDE_PAGES.show)) throw new Error('This Claude Code reads no pages.')
    return this.query().readMcpResource(server, uri)
  }

  async tools(server: string): Promise<ResultTool[]> {
    if (!this.statuses.some((s) => s.name === server)) this.statuses = await this.query().mcpServerStatus()
    const status = this.statuses.find((s) => s.name === server)
    return (status?.tools ?? []).map((tool) => {
      const { visibility } = toolUi(tool)
      return { name: tool.name, ...(visibility && { visibility }) }
    })
  }

  async call(server: string, tool: string, args: Record<string, unknown>): Promise<ResultContent> {
    const q = this.query() as ReturnType<ClaudePagesHost['query']> & Requesting
    if (!this.has(CLAUDE_PAGES.call) || typeof q?.request !== 'function' || this.host.own(server)) throw new Error('This Claude Code cannot ask before a page calls a tool.')
    const name = `mcp__${claudeServerKey(server)}__${tool}`
    const asked = { tool: name, input: JSON.stringify(args), server }
    this.asked.push(asked)
    try {
      const answer = (await q.request.call(q, { subtype: 'mcp_call', tool: name, arguments: args, result_not_for_model: true, check_permissions: true })) as { response?: unknown }
      const result = wholeResult(answer && typeof answer === 'object' && 'response' in answer ? answer.response : answer)
      if (!result) throw new Error('The tool gave no result.')
      return result
    } finally {
      this.asked.splice(this.asked.indexOf(asked), 1)
    }
  }

  /** The server whose page asked for this call, when one is waiting for exactly it (Claude Code says no more of it). */
  askedBy(toolName: string, input: unknown): string | undefined {
    const json = JSON.stringify(input ?? {})
    return this.asked.find((a) => a.tool === toolName && a.input === json)?.server
  }
}
