import type { ProviderId } from '../../../shared/core/agents'
import { PROVIDER_IDS } from './agents'
import type { AgentConnection, AgentDefaults, LoadoutModel } from './types'

/**
 * The model and effort each agent runs with unless the user picks others (Settings → New
 * sessions, or per session). Always explicit: the app never leaves the choice to the CLI.
 * Codex's is the top "list" model of the catalog bundled with the installed Codex CLI; Copilot's
 * is the first of COPILOT_MODELS (./models.ts); DeepSeek's is Flash at its default effort ("high": it has
 * no "medium").
 */
export const DEFAULT_AGENTS: Record<ProviderId, AgentDefaults> = {
  claude: { model: 'claude-opus-5-5', effort: 'medium' },
  codex: { model: 'gpt-6.2-sol', effort: 'medium' },
  copilot: { model: 'claude-opus-5.5', effort: 'medium' },
  deepseek: { model: 'deepseek-flash', effort: 'high' }
}

/** An agent's defaults from settings, an empty model or effort falling back to the app's. */
export function agentDefaults(
  agents: Partial<Record<ProviderId, Partial<AgentDefaults>>> | undefined,
  provider: ProviderId
): AgentDefaults {
  const fallback = DEFAULT_AGENTS[provider]
  const own = agents?.[provider]
  return { ...fallback, ...own, model: own?.model?.trim() || fallback.model, effort: own?.effort?.trim() || fallback.effort }
}

/** Every agent's defaults, filled in (settings saved before the defaults were explicit hold empty strings). */
export function normalizeAgents(agents: Partial<Record<ProviderId, Partial<AgentDefaults>>> | undefined): Record<ProviderId, AgentDefaults> {
  return Object.fromEntries(PROVIDER_IDS.map((id) => [id, agentDefaults(agents, id)])) as Record<ProviderId, AgentDefaults>
}

/** How many models the loadout holds. */
export const LOADOUT_SIZE = 5

/** The loadout a fresh install (or settings from before the loadout) starts with. */
export const LEGACY_LOADOUT: ProviderId[] = ['claude', 'codex']

/**
 * The loadout, cleaned up: known agents, no duplicates, at most LOADOUT_SIZE. Settings saved
 * before the loadout existed get one from their default agent, then Claude Code and Codex (the
 * agents that existed then). A slot saved before each had its own Fast takes its agent's (Claude Code's fast mode); on
 * a model without Fast it stays off (`fitOptions`).
 */
export function normalizeLoadout(
  loadout: Partial<LoadoutModel>[] | undefined,
  agents: Record<ProviderId, AgentDefaults>,
  defaultProvider: ProviderId
): LoadoutModel[] {
  const clean: LoadoutModel[] = []
  for (const m of loadout ?? []) {
    const model = m?.model?.trim()
    if (!model || !PROVIDER_IDS.includes(m.provider as ProviderId)) continue
    const provider = m.provider as ProviderId
    if (clean.some((c) => c.provider === provider && c.model === model) || clean.length === LOADOUT_SIZE) continue
    clean.push({ provider, model, effort: m.effort?.trim() || agents[provider].effort, fast: m.fast ?? !!agents[provider].fast })
  }
  if (clean.length || loadout) return clean
  const order = [defaultProvider, ...LEGACY_LOADOUT.filter((p) => p !== defaultProvider)]
  return order.map((provider) => ({ provider, model: agents[provider].model, effort: agents[provider].effort, fast: !!agents[provider].fast }))
}

/** Each agent signs in the way its CLI already is, until the user picks another connection. */
export const DEFAULT_CONNECTIONS: Record<ProviderId, AgentConnection> = {
  claude: { method: 'account', values: {}, models: {} },
  codex: { method: 'account', values: {}, models: {} },
  copilot: { method: 'account', values: {}, models: {} },
  deepseek: { method: 'account', values: {}, models: {} }
}

/** Every agent's connection, filled in (settings saved before connections existed have none). */
export function normalizeConnections(
  connections: Partial<Record<ProviderId, Partial<AgentConnection>>> | undefined
): Record<ProviderId, AgentConnection> {
  const fill = (id: ProviderId): AgentConnection => ({ ...DEFAULT_CONNECTIONS[id], ...connections?.[id] })
  return Object.fromEntries(PROVIDER_IDS.map((id) => [id, fill(id)])) as Record<ProviderId, AgentConnection>
}
