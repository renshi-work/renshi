import type { ChatId } from '../../../shared/core/ids'
import type { Handlers } from '../../../shared/ipc-contract'
import type { McpServersCalls } from '../shared'
import { PlainError, type ChatMcpServers, type Opener } from './chat-mcp-servers'
import { logUnexpected } from './unexpected'

export interface McpServersHandlersDeps {
  /** An open chat's servers (throws when it is closed or gone). */
  chatServers(chatId: ChatId): ChatMcpServers
  opener: Opener
}

/** Runs a call; what it throws reaches the window and the log (Electron's), so only our own words do. */
async function guarded<T>(call: keyof McpServersCalls, run: () => T | Promise<T>, failure: string): Promise<T> {
  try {
    return await run()
  } catch (err) {
    if (err instanceof PlainError) throw err
    logUnexpected(call, err)
    // eslint-disable-next-line preserve-caught-error -- Electron logs the cause whole
    throw new Error(failure)
  }
}

/** Main's side of `window.api.mcpServers`. */
export function mcpServersHandlers({ chatServers, opener }: McpServersHandlersDeps): Handlers<McpServersCalls> {
  return {
    list: (chatId) => guarded('list', () => chatServers(chatId).list(), 'Could not list the MCP servers.'),
    check: (chatId, reconnect) => guarded('check', () => chatServers(chatId).check(reconnect), 'Could not check the MCP servers.'),
    open: (chatId, id) => guarded('open', () => chatServers(chatId).open(id, opener), 'Could not open it.')
  }
}
