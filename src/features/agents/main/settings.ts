import type { PermissionMode, ProviderId } from '../../../shared/core/agents'
import { CONNECTIONS, LOADOUT_SIZE, PROVIDER_IDS, normalizeLoadout, type AgentSettings as Settings, type ConnectionField, type LoadoutModel } from '../shared'

/** The agents' rules (the `loadout`, `fast-mode`, `agent-connection`, `agent-models` and `default-permissions` settings actions, dispatched by `applySettingsAction`). */

/**
 * A new loadout: its first model makes the default agent, and each agent's first model (and
 * effort) its defaults, which the rest of the app starts from.
 */
export function loadoutPatch(settings: Settings, loadout: LoadoutModel[]): Partial<Settings> {
  if (loadout.length > LOADOUT_SIZE) throw new Error(`The loadout holds at most ${LOADOUT_SIZE} models.`)
  const clean = normalizeLoadout(loadout, settings.agents, settings.defaultProvider)
  const agents = { ...settings.agents }
  for (const provider of PROVIDER_IDS) {
    const first = clean.find((m) => m.provider === provider)
    if (first) agents[provider] = { ...agents[provider], model: first.model, effort: first.effort }
  }
  return { loadout: clean, agents, defaultProvider: clean[0]?.provider ?? settings.defaultProvider }
}

/** Claude Code's fast mode for new sessions. */
export const fastModePatch = (settings: Settings, enabled: boolean): Partial<Settings> => ({
  agents: { ...settings.agents, claude: { ...settings.agents.claude, fast: enabled } }
})

/** Agent connections (Settings → Agents). */

/**
 * Fields only the user fills: secrets (keychain) and where the agent's traffic and keys go (a base
 * URL or an Azure resource could send the API key to someone else's server).
 */
export const userOnlyField = (field: ConnectionField) => !!field.secret || /url|endpoint|resource/i.test(field.key)

/**
 * Switches how an agent reaches its models, with the non-secret fields given. `byAgent`: fields
 * only the user fills are refused (they stay as they are).
 */
export function agentConnectionPatch(
  settings: Settings,
  provider: ProviderId,
  method: string,
  values: Record<string, string> = {},
  byAgent = false
): Partial<Settings> {
  const def = CONNECTIONS[provider].find((c) => c.id === method)
  if (!def) throw new Error(`Unknown connection "${method}". Choices: ${CONNECTIONS[provider].map((c) => `${c.id} (${c.label})`).join(', ')}.`)
  for (const key of Object.keys(values)) {
    const field = def.fields.find((f) => f.key === key)
    if (!field) throw new Error(`${def.label} has no field "${key}". Fields: ${def.fields.map((f) => f.key).join(', ') || 'none'}.`)
    if (field.secret) throw new Error(`${field.label} is a secret: the user enters it in Settings → Agents.`)
    if (byAgent && userOnlyField(field)) throw new Error(`${field.label} is entered by the user in Settings → Agents.`)
  }
  const connection = settings.connections[provider]
  return {
    connections: {
      ...settings.connections,
      [provider]: { ...connection, method, values: { ...connection.values, [method]: { ...connection.values[method], ...values } } }
    }
  }
}

/** The models the user lists for a connection that takes its own (`custom` / `catalog+custom`): trimmed, once each. */
export function agentModelsPatch(settings: Settings, provider: ProviderId, method: string, models: string[]): Partial<Settings> {
  const def = CONNECTIONS[provider].find((c) => c.id === method)
  if (!def) throw new Error(`Unknown connection "${method}". Choices: ${CONNECTIONS[provider].map((c) => `${c.id} (${c.label})`).join(', ')}.`)
  if (def.models !== 'custom' && def.models !== 'catalog+custom') throw new Error(`${def.label} runs the agent’s own models: it takes no list of its own models.`)
  const clean = [...new Set(models.map((m) => m.trim()).filter(Boolean))]
  const connection = settings.connections[provider]
  return { connections: { ...settings.connections, [provider]: { ...connection, models: { ...connection.models, [method]: clean } } } }
}

const PERMISSION_MODES: Record<PermissionMode, true> = { ask: true, acceptEdits: true, auto: true, bypass: true }

/** The permission mode new chats start with. */
export function defaultPermissionsPatch(mode: PermissionMode): { defaultPermissionMode: PermissionMode } {
  if (!Object.hasOwn(PERMISSION_MODES, mode)) throw new Error(`Unknown permission mode "${mode}". Modes: ${Object.keys(PERMISSION_MODES).join(', ')}.`)
  return { defaultPermissionMode: mode }
}
