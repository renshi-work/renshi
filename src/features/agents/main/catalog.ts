import type { ProviderId } from '../../../shared/core/agents'
import { FALLBACK_CATALOGS, type AgentCatalogs } from '../shared'

/** Every agent's models as known now (in memory, never waits). */
export function agentCatalogs(): AgentCatalogs {
  return FALLBACK_CATALOGS
}

/** Reads an agent's list again when it is stale, or whatever its age (`force`). */
export async function refreshCatalog(_provider: ProviderId, _force?: boolean): Promise<void> {}
