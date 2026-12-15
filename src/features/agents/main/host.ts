import type { McpServerStatus } from '@anthropic-ai/claude-agent-sdk'
import type { ToolId } from '../../../shared/core/agents'
import type { AgentCatalogs, AgentSettings, CodexWorkspaces, ProviderStatus } from '../shared'

/**
 * What the agents feature needs from the app, app-wide: given once at startup by core (`configureAgents` in
 * src/main/index.ts). What a runner needs from its chat is the per-chat `RunnerHost` (./runner.ts).
 */
export interface AgentsHost {
  /** Renshi's version, told to the Copilot runtime. */
  appVersion: string
  /** The settings now (the agents read their part: models, effort, connections). */
  settings(): AgentSettings & { executables: Partial<Record<ToolId, string>> }
  /** Called on every settings change (a changed connection or executable path drops the agents' statuses). */
  onSettingsChange(listener: (settings: AgentSettings & { executables: Partial<Record<ToolId, string>> }) => void): void
  /** The environment an agent process runs with in a project (empty project: the global variables only). */
  agentEnv(project: string, environmentId: string | undefined, cwd: string | undefined): Record<string, string>
  /** The keychain store of the connections' API keys and tokens (`agent-secrets.json`), keyed `provider:connection:field`. */
  secrets: AgentSecrets
  /** Where a connection's key or an agent's launch files wait for its CLI to read them (`privateFolder`): in the data folder, outside every working folder. */
  keysFolder: string
  /** Where the agents' model lists are kept between launches (`agent-models.json`, in the data folder). */
  modelsFile: string
  /** An agent's model list was read, is being read, or could not be (the `catalogsChanged` event). */
  catalogsChanged(catalogs: AgentCatalogs): void
  /** Codex's ChatGPT workspaces were read, or a switch went a step further (the `codexWorkspacesChanged` event). */
  codexWorkspacesChanged(workspaces: CodexWorkspaces): void
  /** Opens a web page in the user's browser (a sign-in). */
  openExternal(url: string): Promise<void>
  /** A usage event (`agent_connected`). */
  track(event: string, properties: Record<string, string | number | boolean | undefined>): void
  /** The agents were looked at again without the window asking (one could not start): it shows these. */
  statusesChanged(providers: ProviderStatus[]): void
  /** What a Claude Code process reported about its own MCP servers, without Renshi's (`ours`): the apps' connectors keep it. */
  noteClaudeServers(statuses: McpServerStatus[], ours: Set<string>): void
}

export interface AgentSecrets {
  get(id: string): string | undefined
  set(id: string, secret: string | null): void
  ids(): string[]
  /** The saved ids this keychain cannot decrypt (saved by vQA before the rename): Settings asks for them again. */
  unreadable(): string[]
}

let host: AgentsHost | null = null
const configured: Array<(host: AgentsHost) => void> = []

/** Gives the feature its host (once, before any agent starts or any status is asked). */
export function configureAgents(next: AgentsHost) {
  host = next
  for (const run of configured) run(next)
}

/** Runs `run` once the host is given (now, if it is). */
export function whenConfigured(run: (host: AgentsHost) => void) {
  if (host) run(host)
  else configured.push(run)
}

export function agentsHost(): AgentsHost {
  if (!host) throw new Error('The agents feature has no host yet: call configureAgents first.')
  return host
}
