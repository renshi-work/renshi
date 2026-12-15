import { createStore } from '@/lib/store'

/** The problems the user saw in a list of MCP servers (`nowSeen`), on this computer, for every chat. */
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

export function saveMcpSeen(seen: string[]) {
  if (seen === mcpSeenStore.get()) return
  mcpSeenStore.set(seen)
  try {
    localStorage.setItem(KEY, JSON.stringify(seen))
  } catch {
    /* storage unavailable */
  }
}
