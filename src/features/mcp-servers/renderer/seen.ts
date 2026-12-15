import type { ChatId } from '../../../shared/core/ids'
import type { ProviderId } from '../../../shared/core/agents'
import { createStore } from '@/lib/store'
import type { McpServerRow } from '../shared'
import { withoutFixed, withSeen } from './view'

/** The problems the user saw in a list of MCP servers (`noteServers`), on this computer, for every chat. */
const KEY = 'renshi:mcp-seen'

function saved(): string[] {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(KEY) ?? '[]')
    return Array.isArray(value) ? value.filter((v) => typeof v === 'string') : []
  } catch {
    return []
  }
}

export const mcpSeenStore = createStore<string[]>([], (store) => store.set(saved()))

function save(seen: string[]) {
  if (seen === mcpSeenStore.get()) return
  mcpSeenStore.set(seen)
  try {
    localStorage.setItem(KEY, JSON.stringify(seen))
  } catch {
    /* storage unavailable */
  }
}

/** Each chat's rows as they last were: they outlive its view, which closes and opens again with its session. */
const last = new Map<string, McpServerRow[]>()

/**
 * A chat's servers are now `rows`, on screen when its list is `open`. Called when one of the two changes, never because
 * the store did: several chats share it, and the same server can work in one and not in another.
 */
export function noteServers(chatId: ChatId, agent: ProviderId, rows: McpServerRow[], open: boolean) {
  const key = `${chatId}:${agent}`
  const seen = withoutFixed(mcpSeenStore.get(), agent, last.get(key) ?? [], rows)
  last.set(key, rows)
  save(open ? withSeen(seen, agent, rows) : seen)
}
