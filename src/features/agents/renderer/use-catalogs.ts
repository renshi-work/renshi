import { useSyncExternalStore } from 'react'
import type { ProviderId } from '../../../shared/core/agents'
import { ignore } from '@/lib/report'
import { FALLBACK_CATALOGS, type AgentCatalogs } from '../shared'
import { agentsClient } from './client'

// The agents' models, read by the main process from the installed agents.
let current: AgentCatalogs = FALLBACK_CATALOGS
const listeners = new Set<() => void>()

function publish(next: AgentCatalogs) {
  current = next
  for (const l of listeners) l()
}

agentsClient.on('catalogsChanged', ({ catalogs }) => publish(catalogs))
agentsClient.catalogs().then(publish).catch(ignore)

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

/** Every agent's models as known now, outside React. */
export const agentCatalogs = (): AgentCatalogs => current

export function useCatalogs(): AgentCatalogs {
  return useSyncExternalStore(subscribe, agentCatalogs)
}

/**
 * Asks main to read an agent's list again: when it is stale (a picker opened), or whatever its age (`force`: "Try
 * again"). How it goes is on the catalog (`refreshing`, `failed`), so a refusal is nothing more to tell.
 */
export function refreshCatalog(provider: ProviderId, force?: boolean): void {
  agentsClient.refreshCatalog(provider, force).catch(ignore)
}
