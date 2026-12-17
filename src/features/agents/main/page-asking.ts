import type { PermissionMode, ProviderId } from '../../../shared/core/agents'
import { agentPermission } from '../shared'
import type { RunnerHost } from './runner'
import { mcpRowName } from './tool-rows'

/** What `PageAsking` reads of the chat. */
export interface PageAskingHost {
  provider: ProviderId
  /** The chat's mode now: read at each call. */
  mode(): PermissionMode
  requestPermission: RunnerHost['requestPermission']
}

/**
 * The question before a page's tool call, for an agent whose CLI runs such a call without asking anyone (Copilot's
 * `mcp.apps.callTool`, Codex's `mcpServer/tool/call`): Renshi asks, as for the agent's own call of that tool, the card
 * naming the page's server. Full access runs it unasked, every other mode asks. "Allow for this chat" holds for that
 * tool until the agent's process ends (`reset`), as Copilot's own does.
 */
export class PageAsking {
  private always = new Set<string>()
  /** Aborted when the process ends: a question still open is then refused. */
  private ended = new AbortController()

  constructor(private host: PageAskingHost) {}

  /** Whether the page's call of `tool` may run; false when the user refused (it must then never reach the server). */
  async allows(server: string, tool: string, args: Record<string, unknown>): Promise<boolean> {
    if (agentPermission(this.host.provider, this.host.mode()) === 'bypass') return true
    const name = mcpRowName(server, tool)
    if (this.always.has(name)) return true
    const decision = await this.host.requestPermission(name, args, true, this.ended.signal, { page: server })
    if (decision === 'always') this.always.add(name)
    return decision !== 'deny'
  }

  /** The agent's process ended: its allowances go, a question still open is refused. */
  reset() {
    this.always.clear()
    this.ended.abort()
    this.ended = new AbortController()
  }
}
