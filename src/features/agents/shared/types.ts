/**
 * The agents feature's types, moved out of src/shared/types.ts (restructure plan, decision 21).
 */
import type { PermissionMode, ProviderId } from '../../../shared/core/agents'

/**
 * What is too old for an installed agent to run: the agent itself, the Node.js it runs on, or Renshi (an agent newer
 * than its SDK speaks with).
 */
export type AgentOutdated = 'agent' | 'node' | 'renshi'

export interface ProviderStatus {
  id: ProviderId
  installed: boolean
  path?: string
  version?: string
  /** Signed in (the CLI's own login) or set up (the other connections). */
  loggedIn?: boolean
  /** Short human-readable account/plan line or a hint about what is missing. */
  detail: string
  /** The connection in use: a ConnectionDef id (./connections.ts). */
  connection: string
  /** What the agent runs as, shown as a table: version, plan, account… */
  facts?: Array<{ label: string; value: string }>
  /** This agent's secrets saved in the keychain, as `connection:field`. */
  secrets: string[]
  /** Installed, but it cannot run until something is updated (`detail` says what is installed and needed): never usable until then. */
  outdated?: AgentOutdated
  /** With `outdated: 'agent'`: the command that updates the copy at `path` ("Update" runs it in a terminal). */
  updateCommand?: string
  /**
   * Usable, but not as set up in Renshi: what the user should know, shown under the connection and marking the agent's
   * tab (DeepSeek's own saved key wins over the API key saved in Renshi).
   */
  attention?: string
}

export interface AgentDefaults {
  /** Empty means the agent's own default. */
  model: string
  effort: string
  /** Claude Code only. */
  fast?: boolean
}

/** How an agent reaches its models (Settings → Agents). */
export interface AgentConnection {
  /** A ConnectionDef id from ./connections.ts. */
  method: string
  /** Non-secret field values, by connection id then field key. Secrets live in the keychain. */
  values: Record<string, Record<string, string>>
  /** Models the user listed, by connection id (connections that do not use the agent's own catalog only). */
  models: Record<string, string[]>
}

/** A model in the loadout (Settings → Default models): what the model pickers offer first. */
export interface LoadoutModel {
  provider: ProviderId
  model: string
  effort: string
}

/** Every agent's connection (`Settings.connections`). */
export type AgentConnections = Record<ProviderId, AgentConnection>

/** The part of Settings the agents read and change (Settings → Agents and Default models). */
export interface AgentSettings {
  /** The agent new sessions start on (the loadout's first model's, `loadoutPatch`). */
  defaultProvider: ProviderId
  /** Each agent's model and effort for new sessions (its first loadout model's). */
  agents: Record<ProviderId, AgentDefaults>
  /** Up to LOADOUT_SIZE models, offered first by the model pickers; the first is the default. */
  loadout: LoadoutModel[]
  connections: AgentConnections
}

/** The agents' settings actions (part of `SettingsAction`, applied by `applySettingsAction`; rules in main/settings.ts). */
export type AgentAction =
  | { type: 'loadout'; loadout: LoadoutModel[] }
  | { type: 'fast-mode'; enabled: boolean }
  | { type: 'agent-connection'; provider: ProviderId; method: string; values?: Record<string, string> }
  /** The models the user listed for a connection that takes its own (`custom` / `catalog+custom`). */
  | { type: 'agent-models'; provider: ProviderId; method: string; models: string[] }
  /** The permission mode new chats start with. */
  | { type: 'default-permissions'; mode: PermissionMode }

/** What a chat runs on, as the model pickers show it. */
export interface ModelValue {
  provider: ProviderId
  /** Always a concrete model id: callers fill in the app's default (`agentDefaults`). */
  model: string
  /** Always a concrete effort level, like `model`. */
  effort: string
  fast: boolean
}

/** A model the pickers offer. */
export interface ModelChoice {
  provider: ProviderId
  id: string
  label: string
}
