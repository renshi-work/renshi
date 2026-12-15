import type { ChatId } from '../../../shared/core/ids'
import type { Handlers } from '../../../shared/ipc-contract'
import type { McpServersCalls } from '../shared'
import type { ChatMcpServers, Opener } from './chat-mcp-servers'

export interface McpServersHandlersDeps {
  /** An open chat's servers (throws when it is closed or gone). */
  chatServers(chatId: ChatId): ChatMcpServers
  opener: Opener
}

/** Main's side of `window.api.mcpServers`. */
export function mcpServersHandlers({ chatServers, opener }: McpServersHandlersDeps): Handlers<McpServersCalls> {
  return {
    list: (chatId) => chatServers(chatId).list(),
    check: (chatId, reconnect) => chatServers(chatId).check(reconnect),
    open: (chatId, id) => chatServers(chatId).open(id, opener)
  }
}
