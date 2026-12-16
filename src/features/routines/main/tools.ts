import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import type { ChatMeta, SessionMeta } from '../../../shared/core/sessions'
import type { RoutineCenter } from './host'

/** What the routine tools need of the chat whose agent calls them. */
export interface RoutineToolsContext {
  routines: RoutineCenter
  session: SessionMeta
  chat: ChatMeta
  /** Asks the user (the card of a `RoutineAsk`); false when they deny. */
  approve(toolName: string, details: unknown): Promise<boolean>
}

export function registerRoutineTools(_server: McpServer, _ctx: RoutineToolsContext) {}
