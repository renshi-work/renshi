import type { ProviderId } from '../../../shared/core/agents'
import { AGENT_NAMES, PROVIDER_IDS } from './agents'
import { agentSwitch, connectionModel, connectionModels } from './connections'
import { DEFAULT_CONNECTIONS } from './defaults'
import { MODEL_CATALOGS } from './models'
import type { AgentConnections, AgentOutdated, AgentSettings, ModelChoice, ModelValue, ProviderStatus } from './types'

/** What the model pickers offer and what a new session or chat starts on (pure: the renderer's pickers use it). */

/** Claude Code's model aliases, run on Bedrock, Vertex AI and Foundry (each maps them to its own model ids). */
const CLAUDE_ALIAS_LABELS: Record<string, string> = { fable: 'Fable', opus: 'Opus', sonnet: 'Sonnet', haiku: 'Haiku' }

/**
 * Every model the pickers offer, grouped by agent: each agent's catalog and/or the models its
 * connection lists (Settings → Agents). `extra` adds models outside the lists (a Codex model
 * typed in settings.json, a session's current model), shown as their id.
 */
export function modelChoices(
  connections: AgentConnections | undefined,
  extra: Array<{ provider: ProviderId; id: string }> = [],
  /** Only this agent's models. */
  only?: ProviderId
): ModelChoice[] {
  const choices: ModelChoice[] = []
  const add = (provider: ProviderId, id: string) => {
    if (id && !choices.some((c) => c.provider === provider && c.id === id)) choices.push({ provider, id, label: modelLabel(id) })
  }
  for (const provider of only ? [only] : PROVIDER_IDS) {
    const { catalog, models } = connectionModels(connections, provider)
    if (catalog) MODEL_CATALOGS[provider].forEach((m) => add(provider, m.id))
    models.forEach((id) => add(provider, id))
  }
  for (const { provider, id } of extra) if (!only || provider === only) add(provider, id)
  return choices
}

/** "claude-opus-5-5" -> "Opus 5.5"; unknown ids are shown as they are. */
export function modelLabel(model: string): string {
  return Object.values(MODEL_CATALOGS).flat().find((m) => m.id === model)?.label ?? CLAUDE_ALIAS_LABELS[model] ?? model
}

/** "xhigh" -> "Extra high". */
export function effortLabel(effort: string): string {
  return ({ xhigh: 'Extra high' } as Record<string, string>)[effort] ?? effort.charAt(0).toUpperCase() + effort.slice(1)
}

export function providerName(id: ProviderId): string {
  return AGENT_NAMES[id]
}

/** What an agent that cannot run until an update says, over its status's `detail`. */
export function outdatedTitle(id: ProviderId, outdated: AgentOutdated): string {
  switch (outdated) {
    case 'agent':
      return `${providerName(id)} needs an update`
    case 'node':
      return `${providerName(id)} needs a newer Node.js`
    case 'renshi':
      return 'Renshi needs an update'
  }
}

/**
 * The user set this agent up: its CLI is installed, or Renshi holds a connection or key for it. Settings → Agents shows a
 * tab for each; the others are behind its +.
 */
export function agentSetUp(providers: ProviderStatus[], connections: AgentConnections, id: ProviderId): boolean {
  const status = providers.find((p) => p.id === id)
  if (status?.installed || status?.secrets.length) return true
  const method = connections[id].method
  return !!method && method !== DEFAULT_CONNECTIONS[id].method
}

/**
 * Settings → Agents' tab order during a visit: the tabs already shown keep their place (those no longer visible drop
 * out) and newly visible ones are appended, so a tab added with the + lands at the end of the row.
 */
export function agentTabOrder(previous: ProviderId[], visible: ProviderId[]): ProviderId[] {
  const kept = previous.filter((id) => visible.includes(id))
  return [...kept, ...visible.filter((id) => !kept.includes(id))]
}

export function providerUsable(providers: ProviderStatus[], id: ProviderId): boolean {
  const p = providers.find((x) => x.id === id)
  return !!p?.installed && p.loggedIn !== false && !p.outdated
}

/**
 * What a new session or chat starts on: the first model of the loadout whose agent is ready
 * (Settings → Default models), else the defaults of the default agent (or of a ready one).
 */
export function startingModel(settings: AgentSettings, providers: ProviderStatus[]): ModelValue {
  const ready = providers.filter((p) => providerUsable(providers, p.id)).map((p) => p.id)
  const first = settings.loadout.find((m) => !providers.length || ready.includes(m.provider))
  if (first) {
    const { fast } = agentSwitch(settings, first.provider)
    return { provider: first.provider, model: connectionModel(settings.connections, first.provider, first.model), effort: first.effort, fast }
  }
  const provider = !providers.length || ready.includes(settings.defaultProvider) ? settings.defaultProvider : (ready[0] ?? settings.defaultProvider)
  return agentSwitch(settings, provider)
}

/** The agents have been checked and none of them can run. */
export function noAgentReady(providers: ProviderStatus[]): boolean {
  return providers.length > 0 && !providers.some((p) => providerUsable(providers, p.id))
}
