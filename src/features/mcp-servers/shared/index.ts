import { defineContract } from '../../../shared/ipc-contract'
import type { McpServersCalls, McpServersEvents } from './types'

export type * from './types'

export const mcpServersContract = defineContract<McpServersCalls, McpServersEvents>('mcpServers', {
  calls: { list: 'invoke', check: 'invoke', open: 'invoke' },
  events: { changed: true }
})
