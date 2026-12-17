import type { ProviderId } from '../../../shared/core/agents'
import { fitEffort, fitOptions, modelCapabilities, modelKnown } from './capabilities'
import { agentDefaults, DEFAULT_CONNECTIONS } from './defaults'
import type { AgentCatalogs, AgentConnection, AgentConnections, AgentDefaults, AgentSettings } from './types'

/** One value a connection needs. */
export interface ConnectionField {
  key: string
  label: string
  placeholder?: string
  /** Kept in the OS keychain, never in settings.json. */
  secret?: boolean
  optional?: boolean
  /** Only shown with the advanced options (the gear next to "Authentication"). */
  advanced?: boolean
  /** Used when the field is left empty. */
  fallback?: string
}

/**
 * A way for an agent to reach its models. `cli` uses the CLI's own login (`claude /login`,
 * `codex login`); the others are set up here and passed to the agent process at launch.
 */
export interface ConnectionDef {
  id: string
  kind: 'cli' | 'api-key' | 'provider'
  label: string
  /** What it is and what it needs, shown under the choice. */
  description: string
  fields: ConnectionField[]
  /** Where to create a key. */
  keyUrl?: string
  /**
   * The models it offers: the agent's own catalog, Claude Code's model aliases (each cloud maps
   * them to its own ids), the user's list, or both the catalog and the user's list.
   */
  models: 'catalog' | 'aliases' | 'custom' | 'catalog+custom'
  /** The user's list until they edit it (`custom` connections). */
  defaultModels?: string[]
}

/** Claude Code's model aliases, which Bedrock, Vertex AI and Foundry each resolve to their own model ids. */
export const CLAUDE_ALIASES = ['fable', 'opus', 'sonnet', 'haiku']

const pinFields: ConnectionField[] = CLAUDE_ALIASES.map((alias) => ({
  key: `${alias}Model`,
  label: `${alias.charAt(0).toUpperCase()}${alias.slice(1)} model id`,
  placeholder: 'Claude Code’s default for this cloud',
  optional: true,
  advanced: true
}))

const CLAUDE: ConnectionDef[] = [
  {
    id: 'account',
    kind: 'cli',
    label: 'Claude account',
    description: 'Your Claude plan (Pro, Max, Team, Enterprise) or Console account, as signed in with claude /login.',
    fields: [],
    models: 'catalog'
  },
  {
    id: 'api-key',
    kind: 'api-key',
    label: 'API key',
    description: 'An Anthropic API key, billed to its Claude Console organization.',
    fields: [
      { key: 'apiKey', label: 'Anthropic API key', placeholder: 'sk-ant-…', secret: true },
      { key: 'baseUrl', label: 'Base URL', placeholder: 'https://api.anthropic.com', optional: true, advanced: true }
    ],
    keyUrl: 'https://platform.claude.com/settings/keys',
    models: 'catalog'
  },
  {
    id: 'gateway',
    kind: 'provider',
    label: 'LLM gateway',
    description: 'A proxy in front of the Anthropic API, such as LiteLLM, Portkey or a company gateway. The token is sent as a Bearer token.',
    fields: [
      { key: 'baseUrl', label: 'Gateway URL', placeholder: 'https://llm.example.com' },
      { key: 'token', label: 'Auth token', placeholder: 'Sent as Authorization: Bearer', secret: true, optional: true }
    ],
    models: 'catalog+custom'
  },
  {
    id: 'openrouter',
    kind: 'provider',
    label: 'OpenRouter',
    description: 'Claude and other models through OpenRouter’s Anthropic-compatible API.',
    fields: [{ key: 'apiKey', label: 'OpenRouter API key', placeholder: 'sk-or-…', secret: true }],
    keyUrl: 'https://openrouter.ai/settings/keys',
    models: 'catalog+custom'
  },
  {
    id: 'bedrock',
    kind: 'provider',
    label: 'Amazon Bedrock',
    description: 'Uses your AWS credentials (profile, SSO or environment), or a Bedrock API key when one is saved.',
    fields: [
      { key: 'region', label: 'AWS region', placeholder: 'us-east-1' },
      { key: 'profile', label: 'AWS profile', placeholder: 'default', optional: true },
      { key: 'apiKey', label: 'Bedrock API key', placeholder: 'Optional', secret: true, optional: true },
      { key: 'baseUrl', label: 'Endpoint URL', placeholder: 'https://bedrock-runtime.us-east-1.amazonaws.com', optional: true, advanced: true },
      ...pinFields
    ],
    models: 'aliases'
  },
  {
    id: 'vertex',
    kind: 'provider',
    label: 'Google Vertex AI',
    description: 'Uses your Google Cloud application-default credentials (gcloud auth application-default login).',
    fields: [
      { key: 'projectId', label: 'Project id', placeholder: 'my-gcp-project' },
      { key: 'region', label: 'Region', placeholder: 'global', optional: true, fallback: 'global' },
      { key: 'baseUrl', label: 'Endpoint URL', placeholder: 'https://aiplatform.googleapis.com', optional: true, advanced: true },
      ...pinFields
    ],
    models: 'aliases'
  },
  {
    id: 'foundry',
    kind: 'provider',
    label: 'Microsoft Foundry',
    description: 'Uses the API key when one is saved, else your Azure credentials.',
    fields: [
      { key: 'resource', label: 'Azure resource name', placeholder: 'my-foundry-resource' },
      { key: 'apiKey', label: 'Foundry API key', placeholder: 'Optional', secret: true, optional: true },
      ...pinFields
    ],
    models: 'aliases'
  }
]

const CODEX: ConnectionDef[] = [
  {
    id: 'account',
    kind: 'cli',
    label: 'Codex sign-in',
    description: 'Your ChatGPT plan or the API key you signed in with, as set up by codex login.',
    fields: [],
    models: 'catalog'
  },
  {
    id: 'api-key',
    kind: 'api-key',
    label: 'API key',
    description: 'An OpenAI API key, billed to its OpenAI Platform project.',
    fields: [
      { key: 'apiKey', label: 'OpenAI API key', placeholder: 'sk-…', secret: true },
      { key: 'baseUrl', label: 'Base URL', placeholder: 'https://api.openai.com/v1', optional: true, advanced: true }
    ],
    keyUrl: 'https://platform.openai.com/api-keys',
    models: 'catalog'
  },
  {
    id: 'azure',
    kind: 'provider',
    label: 'Azure OpenAI',
    description: 'Your Azure OpenAI resource. Models are the names of your deployments.',
    fields: [
      { key: 'baseUrl', label: 'Endpoint', placeholder: 'https://my-resource.openai.azure.com/openai/v1' },
      { key: 'apiKey', label: 'Azure OpenAI API key', placeholder: 'Key 1 or 2 of the resource', secret: true }
    ],
    models: 'custom'
  },
  {
    id: 'openrouter',
    kind: 'provider',
    label: 'OpenRouter',
    description: 'Hundreds of models through OpenRouter’s Responses API.',
    fields: [{ key: 'apiKey', label: 'OpenRouter API key', placeholder: 'sk-or-…', secret: true }],
    keyUrl: 'https://openrouter.ai/settings/keys',
    models: 'custom'
  },
  {
    id: 'groq',
    kind: 'provider',
    label: 'Groq',
    description: 'Open models on Groq’s fast inference.',
    fields: [{ key: 'apiKey', label: 'Groq API key', placeholder: 'gsk_…', secret: true }],
    keyUrl: 'https://console.groq.com/keys',
    models: 'custom',
    defaultModels: ['openai/gpt-oss-120b', 'openai/gpt-oss-20b']
  },
  {
    id: 'ollama',
    kind: 'provider',
    label: 'Ollama',
    description: 'Models running on this machine (or your network) in Ollama.',
    fields: [{ key: 'baseUrl', label: 'Server URL', placeholder: 'http://localhost:11434/v1', optional: true, fallback: 'http://localhost:11434/v1' }],
    models: 'custom',
    defaultModels: ['gpt-oss:20b']
  },
  {
    id: 'gateway',
    kind: 'provider',
    label: 'Custom endpoint',
    description: 'Any gateway or server that speaks the OpenAI Responses API, such as LiteLLM, Portkey or vLLM.',
    fields: [
      { key: 'baseUrl', label: 'Base URL', placeholder: 'https://llm.example.com/v1' },
      { key: 'apiKey', label: 'API key', placeholder: 'Optional', secret: true, optional: true }
    ],
    models: 'catalog+custom'
  }
]

/** Copilot only runs on the seat `copilot login` signed in with (no API key / BYOK connection yet). */
const COPILOT: ConnectionDef[] = [
  {
    id: 'account',
    kind: 'cli',
    label: 'Copilot sign-in',
    description:
      'Your GitHub Copilot seat (Pro, Pro+, Business or Enterprise), including one you already use in VS Code, as signed in by copilot login. Your organization must leave the Copilot CLI client enabled.',
    fields: [],
    models: 'catalog'
  }
]

/**
 * DeepSeek runs on what its CLI already holds on this computer (an account sign-in, else a key saved in DeepSeek's own
 * interface or DEEPSEEK_API_KEY in the environment), or on an API key kept in Renshi's keychain. A key saved in DeepSeek
 * wins over the one Renshi passes: the status says so (`ProviderStatus.attention`).
 */
const DEEPSEEK: ConnectionDef[] = [
  {
    id: 'account',
    kind: 'cli',
    label: 'DeepSeek sign-in',
    description: 'Your DeepSeek account, or an API key saved in DeepSeek on this computer.',
    fields: [],
    models: 'catalog'
  },
  {
    id: 'api-key',
    kind: 'api-key',
    label: 'API key',
    description: 'A DeepSeek API key, billed to its DeepSeek Platform balance.',
    fields: [
      { key: 'apiKey', label: 'DeepSeek API key', placeholder: 'sk-…', secret: true },
      { key: 'baseUrl', label: 'Base URL', placeholder: 'https://api.deepseek.com/anthropic', optional: true, advanced: true }
    ],
    keyUrl: 'https://platform.deepseek.com/api_keys',
    models: 'catalog+custom'
  }
]

export const CONNECTIONS: Record<ProviderId, ConnectionDef[]> = { claude: CLAUDE, codex: CODEX, copilot: COPILOT, deepseek: DEEPSEEK }

export function connectionDef(provider: ProviderId, id: string | undefined): ConnectionDef {
  return CONNECTIONS[provider].find((c) => c.id === id) ?? CONNECTIONS[provider][0]
}

/** The agent's connection settings, with its definition. */
export function activeConnection(
  connections: AgentConnections | undefined,
  provider: ProviderId
): { def: ConnectionDef; connection: AgentConnection } {
  const connection = connections?.[provider] ?? DEFAULT_CONNECTIONS[provider]
  return { def: connectionDef(provider, connection.method), connection }
}

/** A field's saved value (non-secret fields), else its fallback. */
export function fieldValue(connection: AgentConnection, def: ConnectionDef, field: ConnectionField): string {
  return connection.values[def.id]?.[field.key]?.trim() || field.fallback || ''
}

/** The user's model list of a connection (its defaults until edited). */
export function customModels(connection: AgentConnection, def: ConnectionDef): string[] {
  return connection.models[def.id] ?? def.defaultModels ?? []
}

/**
 * The models an agent's connection offers: `catalog` says whether the agent's own model list
 * applies, `models` are the ones it adds (or, without the catalog, the only ones).
 */
export function connectionModels(
  connections: AgentConnections | undefined,
  provider: ProviderId
): { catalog: boolean; models: string[] } {
  const { def, connection } = activeConnection(connections, provider)
  if (def.models === 'catalog') return { catalog: true, models: [] }
  if (def.models === 'aliases') return { catalog: false, models: CLAUDE_ALIASES }
  return { catalog: def.models === 'catalog+custom', models: customModels(connection, def) }
}

/**
 * A model the agent's connection can run: `model` when it offers it, else the closest one
 * (the alias inside "claude-opus-5-5" on a cloud), else its first.
 */
export function connectionModel(connections: AgentConnections | undefined, provider: ProviderId, model: string): string {
  const { catalog, models } = connectionModels(connections, provider)
  if (catalog || !models.length || models.includes(model)) return model
  return models.find((m) => model.includes(m)) ?? models[0]
}

/** The model and effort new sessions of an agent start with, the model fitted to its connection. */
export function sessionDefaults(settings: Pick<AgentSettings, 'agents' | 'connections'>, provider: ProviderId): AgentDefaults {
  const defaults = agentDefaults(settings.agents, provider)
  return { ...defaults, model: connectionModel(settings.connections, provider, defaults.model) }
}

/** The effort a model starts on when none was picked: the one it runs by default as its agent says, else Medium fitted to it. */
export function startingEffort(catalogs: AgentCatalogs, provider: ProviderId, model: string): string {
  const can = modelCapabilities(catalogs, provider, model)
  return can.defaultEffort ?? fitEffort(can, 'medium')
}

/**
 * The model and effort new sessions of an agent start with: those picked, else the CLI's default model once its list is
 * read (`''` until then), at its default effort, else Medium. The CLI's default is never written to settings.
 */
export function resolvedDefaults(settings: Pick<AgentSettings, 'agents' | 'connections'>, provider: ProviderId, catalogs: AgentCatalogs): AgentDefaults {
  const own = agentDefaults(settings.agents, provider)
  const catalog = catalogs[provider]
  const picked = own.model || (catalog.state === 'live' ? (catalog.defaultModel ?? '') : '')
  // A connection with its own list runs its first model when nothing was picked.
  const model = picked || !connectionModels(settings.connections, provider).catalog ? connectionModel(settings.connections, provider, picked) : ''
  return { ...own, model, effort: own.effort || (model ? startingEffort(catalogs, provider, model) : '') }
}

/** The model a chat runs: its own, else its agent's default, as the agent's connection serves it. `''`: the CLI's default, not read yet. */
export function chatModel(settings: Pick<AgentSettings, 'agents' | 'connections'>, chat: { provider: ProviderId; model?: string }): string {
  return connectionModel(settings.connections, chat.provider, chat.model || sessionDefaults(settings, chat.provider).model)
}

/**
 * What a chat's agent starts with: its model, and its effort and Fast fitted to that model, whatever was saved (by an
 * older Renshi, or before the model's options changed). `effort` is undefined for a model without levels: send none.
 * A model no list describes gets what was saved while the agent's list is not read; once the agent answered without
 * it (a gateway's, a typed id), neither effort nor Fast is sent: it runs on its own default, never on a level it may
 * refuse, and the chat keeps its choices for the next model.
 */
export function launchOptions(
  settings: Pick<AgentSettings, 'agents' | 'connections'>,
  catalogs: AgentCatalogs,
  chat: { provider: ProviderId; model?: string; effort?: string; fast?: boolean }
): { model: string; effort?: string; fast: boolean } {
  const { provider } = chat
  const defaults = resolvedDefaults(settings, provider, catalogs)
  const model = chatModel(settings, { provider, model: chat.model || defaults.model })
  const { effort, fast } = fitOptions(catalogs, { provider, model, effort: chat.effort || defaults.effort || startingEffort(catalogs, provider, model), fast: !!chat.fast })
  if (!modelKnown(catalogs, provider, model)) return catalogs[provider].state === 'live' ? { model, fast: false } : { model, effort, fast }
  return { model, effort: modelCapabilities(catalogs, provider, model).efforts.length ? effort : undefined, fast }
}

/**
 * What a chat runs on after switching to `provider`: its defaults (its first loadout model,
 * which `loadoutPatch` writes into `agents`), effort and Fast fitted to the model. Main's `Chat.configure` and the renderer's pickers
 * both use it, so a switch shows what the agent will launch with.
 */
export function agentSwitch(
  settings: Pick<AgentSettings, 'agents' | 'connections'>,
  provider: ProviderId,
  catalogs: AgentCatalogs
): { provider: ProviderId; model: string; effort: string; fast: boolean } {
  const defaults = resolvedDefaults(settings, provider, catalogs)
  return fitOptions(catalogs, { provider, model: defaults.model, effort: defaults.effort, fast: !!defaults.fast })
}

/** Required fields of the agent's connection that are still empty ("" when it is set up). */
export function missingFields(
  connections: AgentConnections | undefined,
  provider: ProviderId,
  hasSecret: (field: string) => boolean
): string[] {
  const { def, connection } = activeConnection(connections, provider)
  const missing = def.fields
    .filter((f) => !f.optional && !(f.secret ? hasSecret(f.key) : fieldValue(connection, def, f)))
    .map((f) => f.label)
  if (def.models === 'custom' && !customModels(connection, def).length) missing.push('a model')
  return missing
}
