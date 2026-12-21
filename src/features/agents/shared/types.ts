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
  /** Fast mode, where the model has it (its first loadout model's). */
  fast?: boolean
}

/** What a model can be asked for. */
export interface ModelCapabilities {
  /** Its effort levels, lowest first; empty for a model without any (the pickers show no effort). */
  efforts: string[]
  /** The level it runs at by itself, when the agent says. */
  defaultEffort?: string
  /** It has a fast mode: faster output from the same model, for more of the user's plan. */
  fast: boolean
  /** It runs in the agent's Auto permission mode (Claude Code's classifier). */
  auto: boolean
  /** False when the user's organization turned Full access off (Codex's managed policy); absent: allowed. */
  fullAccess?: boolean
}

/** An effort level as the agent names and describes it (ACP names its levels, Codex and ACP describe them). */
export interface EffortOption {
  id: string
  /** The agent's own name for it; absent: `effortLabel`. */
  name?: string
  description?: string
}

/** A model's Fast as the agent names it (Codex's `priority` service tier). */
export interface FastOption {
  name: string
  description?: string
}

/** A model an agent lists, with what it can be asked for. */
export interface CatalogModel extends ModelCapabilities {
  id: string
  /** The agent's own name for it, untouched; the id when it gives none. */
  label: string
  /** What the agent says of it, in its words (Claude Code, Codex, ACP; Copilot says nothing). */
  description?: string
  /** `efforts` with the agent's names and descriptions, when it gives any. */
  effortOptions?: EffortOption[]
  /** Fast as the agent names it, when it does; absent on a model with Fast: "Fast". */
  fastOption?: FastOption
  /** Other names the agent knows it by (Claude Code's `opus` for the current Opus). */
  aliases?: string[]
  /** When it first appeared in the agent's list, for a model that came out after Renshi knew that list: "New" in the pickers. */
  newSince?: number
}

/** An organization's limits on an agent (Codex's managed policy). */
export interface AgentPolicy {
  /** False: Full access is turned off. */
  fullAccess: boolean
}

/**
 * An agent's models: what its installed CLI answered in this run of the app, never a list shipped with Renshi. An agent
 * never asked (DeepSeek) offers the last list saved for its connection, not `complete`, until one of its chats tells
 * (none saved: `live` and empty). `loading`: not read yet (or read again after a failure); `failed`: it could not say,
 * `error` in its words.
 */
export interface AgentCatalog {
  state: 'loading' | 'live' | 'failed'
  /** In the agent's order; empty unless `live`. */
  models: CatalogModel[]
  /** The agent lists every model it runs: only then is a model missing from `models` no longer offered. */
  complete: boolean
  /** When the agent gave this list. */
  readAt?: number
  /** A live list is being read again. */
  refreshing?: boolean
  /** With `failed`: what the agent said, at most 300 characters; absent when it said nothing. */
  error?: string
  /** The model the agent runs by default (one of `models`). */
  defaultModel?: string
  /** The models of the last list an earlier read gave: names and options of a model in use, never offered. */
  remembered: CatalogModel[]
  /** What the user's organization allows, when the agent says. */
  policy?: AgentPolicy
}

export type AgentCatalogs = Record<ProviderId, AgentCatalog>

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
  /** Fast mode, for a model that has it. */
  fast: boolean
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
  | { type: 'agent-connection'; provider: ProviderId; method: string; values?: Record<string, string> }
  /** The models the user listed for a connection that takes its own (`custom` / `catalog+custom`). */
  | { type: 'agent-models'; provider: ProviderId; method: string; models: string[] }
  /** The permission mode new chats start with. */
  | { type: 'default-permissions'; mode: PermissionMode }

/** What a chat runs on, as the model pickers show it. */
export interface ModelValue {
  provider: ProviderId
  /** A model id, filled in by callers (`resolvedDefaults`); `''`: the CLI's default, its list not read yet. */
  model: string
  /** An effort level, like `model`. */
  effort: string
  fast: boolean
}

/** A model the pickers offer. */
export interface ModelChoice {
  provider: ProviderId
  id: string
  label: string
  /** It came out recently (`CatalogModel.newSince`). */
  isNew?: boolean
  /** The agent no longer lists it: a chat, a default or the loadout still has it. */
  unlisted?: boolean
}

/** A ChatGPT workspace the Codex account belongs to: the personal one or an organization's. */
export interface CodexWorkspace {
  id: string
  name: string
}

/** Codex's ChatGPT workspaces (its own sign-in only) and where a switch between them stands. */
export interface CodexWorkspaces {
  /** Every one the account belongs to; empty while not known, and on an API key. */
  workspaces: CodexWorkspace[]
  /** The id of the one Codex uses, in the terminal too. */
  current?: string
  /** The installed Codex cannot tell its workspaces: the first version that can. */
  needsVersion?: string
  /** A switch under way: waiting for `turns` chats to finish, for the user's sign-in in the browser, or being made. */
  change?: { to: string; step: 'waiting' | 'sign-in' | 'switching'; turns?: number }
  /** The last switch did not work; `reason` in Codex's words. */
  failed?: { to: string; reason: string }
}
