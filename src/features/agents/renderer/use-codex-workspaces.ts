import { useSyncExternalStore } from 'react'
import { ignore } from '@/lib/report'
import type { ProviderId } from '../../../shared/core/agents'
import { ACCOUNT_WORKSPACES, type CodexWorkspaces } from '../shared'
import { agentsClient } from './client'

// The ChatGPT workspaces of the Codex account, read by the main process from the installed Codex.
let current: CodexWorkspaces = { workspaces: [] }
const listeners = new Set<() => void>()

function publish(next: CodexWorkspaces) {
  current = next
  for (const l of listeners) l()
}

agentsClient.on('codexWorkspacesChanged', ({ workspaces }) => publish(workspaces))
agentsClient.codexWorkspaces().then(publish).catch(ignore)

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function useCodexWorkspaces(): CodexWorkspaces {
  return useSyncExternalStore(subscribe, () => current)
}

/** Asks main to read them again if this agent has any: when the account changed or the list is old, or whatever its age (`force`). */
export function refreshWorkspaces(provider: ProviderId, force?: boolean): void {
  if (ACCOUNT_WORKSPACES[provider]) agentsClient.refreshCodexWorkspaces(force).catch(ignore)
}

/** The name of a workspace of the account. */
export const workspaceName = ({ workspaces }: CodexWorkspaces, id: string | undefined): string | undefined => workspaces.find((w) => w.id === id)?.name

/** The workspace the agent runs in, named only where there is another one it could be. */
export function chosenWorkspace(provider: ProviderId, state: CodexWorkspaces): string | undefined {
  return ACCOUNT_WORKSPACES[provider] && state.workspaces.length > 1 ? workspaceName(state, state.current) : undefined
}
