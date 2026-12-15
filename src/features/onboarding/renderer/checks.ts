import type { SystemChecks } from '../shared'
import { providerUsable } from '../../agents/shared'

/** At least one agent is installed and connected: the rule of the sidebar's "Connect Claude Code, Codex, Copilot or DeepSeek". */
export function agentReady(checks: SystemChecks): boolean {
  return checks.agents.some((p) => providerUsable(checks.agents, p.id))
}

/**
 * Enough to show the app rather than the setup dialog: git runs, and one agent is ready or only needs an update, which
 * its chats and Settings → Agents say.
 */
export function gatePasses(checks: SystemChecks): boolean {
  return checks.git.ok && (agentReady(checks) || checks.agents.some((p) => p.installed && !!p.outdated))
}

/** Nothing blocks Renshi: git runs and one agent is ready. */
export function setupComplete(checks: SystemChecks): boolean {
  return checks.git.ok && agentReady(checks)
}
