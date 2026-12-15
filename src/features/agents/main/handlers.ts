import type { Handlers } from '../../../shared/ipc-contract'
import { PROVIDER_IDS, type AgentsCalls } from '../shared'
import { agentCatalogs, refreshCatalog } from './catalog'
import { cancelCodexWorkspaceSwitch, codexWorkspaces, openCodexSignIn, refreshCodexWorkspaces, switchCodexWorkspace } from './codex-workspaces/workspaces'

/** Main's side of `window.api.agents`. */
export function agentsHandlers(): Handlers<AgentsCalls> {
  return {
    catalogs: async () => agentCatalogs(),
    async refreshCatalog(provider, force) {
      if (PROVIDER_IDS.includes(provider)) await refreshCatalog(provider, force === true)
    },
    codexWorkspaces: async () => codexWorkspaces(),
    refreshCodexWorkspaces: (force) => refreshCodexWorkspaces(force === true),
    switchCodexWorkspace: async (id) => switchCodexWorkspace(String(id)),
    cancelCodexWorkspaceSwitch: async () => cancelCodexWorkspaceSwitch(),
    openCodexSignIn
  }
}
