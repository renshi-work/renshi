import type { Handlers } from '../../../shared/ipc-contract'
import { PROVIDER_IDS, type AgentsCalls } from '../shared'
import { agentCatalogs, refreshCatalog } from './catalog'

/** Main's side of `window.api.agents`. */
export function agentsHandlers(): Handlers<AgentsCalls> {
  return {
    catalogs: async () => agentCatalogs(),
    async refreshCatalog(provider, force) {
      if (PROVIDER_IDS.includes(provider)) await refreshCatalog(provider, force === true)
    }
  }
}
