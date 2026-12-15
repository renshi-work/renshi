import type { ChatId } from '../../../shared/core/ids'
import type { Handlers } from '../../../shared/ipc-contract'
import type { McpServersCalls } from '../shared'
import { PlainError, type ChatMcpServers, type Opener } from './chat-mcp-servers'

export interface McpServersHandlersDeps {
  /** An open chat's servers (throws when it is closed or gone). */
  chatServers(chatId: ChatId): ChatMcpServers
  opener: Opener
}

/** Runs a call; what it throws reaches the window and the log (Electron's), so only its own words do. */
async function guarded<T>(run: () => T | Promise<T>, failure: string): Promise<T> {
  try {
    return await run()
  } catch (err) {
    throw err instanceof PlainError ? err : new Error(failure)
  }
}

/** Main's side of `window.api.mcpServers`. */
export function mcpServersHandlers({ chatServers, opener }: McpServersHandlersDeps): Handlers<McpServersCalls> {
  return {
    list: (chatId) => guarded(() => chatServers(chatId).list(), 'Could not list the MCP servers.'),
    check: (chatId, reconnect) => guarded(() => chatServers(chatId).check(reconnect), 'Could not check the MCP servers.'),
    open: (chatId, id) => guarded(() => chatServers(chatId).open(id, opener), 'Could not open it.')
  }
}
