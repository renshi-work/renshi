import type { Handlers } from '../../../shared/ipc-contract'
import type { AgentsCalls } from '../shared'
import { agentCatalogs, refreshCatalog } from './catalog'

/** Main's side of `window.api.agents`. */
export function agentsHandlers(): Handlers<AgentsCalls> {
  return {
    catalogs: async () => agentCatalogs(),
    refreshCatalog: (provider, force) => refreshCatalog(provider, force)
  }
}
