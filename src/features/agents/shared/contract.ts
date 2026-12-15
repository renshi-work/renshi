import type { ProviderId } from '../../../shared/core/agents'
import { defineContract } from '../../../shared/ipc-contract'
import type { AgentCatalogs, CodexWorkspaces } from './types'

/** What the renderer asks of main about the agents' models: `window.api.agents`. Statuses and sign-in are on `system`. */
export interface AgentsCalls {
  /** Every agent's models as known now (the live list, the saved one or the one shipped with Renshi); never waits for an agent. */
  catalogs(): Promise<AgentCatalogs>
  /**
   * Reads an agent's list again when it is stale (a picker opened on it), or whatever its age (`force`: "Try again").
   * Resolves once read; the `changed` event carries every step.
   */
  refreshCatalog(provider: ProviderId, force?: boolean): Promise<void>
  /** The ChatGPT workspaces the Codex account belongs to as known now; never waits for Codex. */
  codexWorkspaces(): Promise<CodexWorkspaces>
  /** Asks Codex for them again when the account changed or the list is old, or whatever its age (`force`: "Refresh"). */
  refreshCodexWorkspaces(force?: boolean): Promise<void>
  /** Starts switching Codex to one of them; `codexWorkspacesChanged` carries each step, and why it failed. */
  switchCodexWorkspace(id: string): Promise<void>
  /** Gives up a switch that waits for a chat's turn or for a sign-in. */
  cancelCodexWorkspaceSwitch(): Promise<void>
  /** Opens the sign-in page a workspace asked for again. */
  openCodexSignIn(): Promise<void>
}

export interface AgentsEvents {
  /** A list was read, is being read, or could not be. */
  catalogsChanged: { catalogs: AgentCatalogs }
  /** Codex's workspaces were read, or a switch went a step further. */
  codexWorkspacesChanged: { workspaces: CodexWorkspaces }
}

export const agentsContract = defineContract<AgentsCalls, AgentsEvents>('agents', {
  calls: {
    catalogs: 'invoke',
    refreshCatalog: 'invoke',
    codexWorkspaces: 'invoke',
    refreshCodexWorkspaces: 'invoke',
    switchCodexWorkspace: 'invoke',
    cancelCodexWorkspaceSwitch: 'invoke',
    openCodexSignIn: 'invoke'
  },
  events: { catalogsChanged: true, codexWorkspacesChanged: true }
})
