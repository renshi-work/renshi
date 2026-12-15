import type { ProviderId } from '../../../shared/core/agents'
import { defineContract } from '../../../shared/ipc-contract'
import type { AgentCatalogs } from './types'

/** What the renderer asks of main about the agents' models: `window.api.agents`. Statuses and sign-in are on `system`. */
export interface AgentsCalls {
  /** Every agent's models as known now (the live list, the saved one or the one shipped with Renshi); never waits for an agent. */
  catalogs(): Promise<AgentCatalogs>
  /**
   * Reads an agent's list again when it is stale (a picker opened on it), or whatever its age (`force`: "Try again").
   * Resolves once read; the `changed` event carries every step.
   */
  refreshCatalog(provider: ProviderId, force?: boolean): Promise<void>
}

export interface AgentsEvents {
  /** A list was read, is being read, or could not be. */
  catalogsChanged: { catalogs: AgentCatalogs }
}

export const agentsContract = defineContract<AgentsCalls, AgentsEvents>('agents', {
  calls: { catalogs: 'invoke', refreshCatalog: 'invoke' },
  events: { catalogsChanged: true }
})
