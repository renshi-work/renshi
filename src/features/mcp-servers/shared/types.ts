import type { ChatId } from '../../../shared/core/ids'

/** How a chat's MCP server is. `unknown`: nothing says it, so the row says nothing. */
export type McpStatus =
  | 'connected'
  | 'used'
  | 'checking'
  | 'needs-sign-in'
  | 'failed'
  | 'not-used'
  | 'key-refused'
  | 'unreachable'
  | 'missing'
  | 'unknown'

/** Where a server is set up or fixed: what a click on its row opens. Main opens the first three (`open`), the window the others. */
export type McpPlace =
  | { kind: 'claude.ai' }
  | { kind: 'sign-in' }
  /** A file outside the session's folder: only its name, never its path. */
  | { kind: 'agent-file'; name: string }
  /** `path`: in the session's folder. */
  | { kind: 'project-file'; name: string; path: string }
  | { kind: 'app'; installation: string }
  | { kind: 'profile'; profile: string }

/** One row of the list. Built by main's `mcpRows` only, which keeps every address, argument and key out of it. */
export interface McpServerRow {
  /** `renshi:qa`, `app:<installation>` (`app:<installation>:<server>` for one named in its app), `own:<name>`. */
  id: string
  name: string
  /** After the name of one of an app's several servers: whose it is ("Catalogue · Release desk"). */
  app?: string
  /** Who answers for it: Renshi itself, an app installed in it, the user's own agent. */
  owner: 'renshi' | 'app' | 'own'
  installation?: string
  /** An app's: the agent says this status, so a check reconnects it. */
  reconnects?: true
  status: McpStatus
  tools?: number
  /** The card's sentence: "Failed. Executable not found: pg-mcp". */
  reason?: string
  /** "pg-mcp · .mcp.json in the project". */
  where?: string
  /** None: the row leads nowhere. */
  place?: McpPlace
}

export interface ChatMcpServers {
  /** The chat's agent runs: before that only names are known. */
  started: boolean
  canCheck: boolean
  /** The agent may have servers of the user's that Renshi cannot list (DeepSeek). */
  unseen: boolean
  servers: McpServerRow[]
}

/** What the window asks of main: `window.api.mcpServers`. */
export interface McpServersCalls {
  list(chatId: ChatId): Promise<ChatMcpServers>
  /** Reads every status again; `reconnect`: after reconnecting the servers that are not connected. Resolves once they settled. */
  check(chatId: ChatId, reconnect: boolean): Promise<void>
  /** Opens a row's place outside Renshi (claude.ai, the sign-in page, a file); rejects with why it could not. */
  open(chatId: ChatId, id: string): Promise<void>
}

export interface McpServersEvents {
  /** The chat's list changed: ask for it again. */
  changed: { chatId: ChatId }
}
