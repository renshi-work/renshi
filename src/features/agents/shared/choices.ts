import type { ProviderId } from '../../../shared/core/agents'
import { AGENT_NAMES, PROVIDER_IDS } from './agents'
import { agentSwitch, connectionModel, connectionModels } from './connections'
import { catalogModel, fitOptions, modelIsNew, modelLabel, modelUnlisted } from './capabilities'
import { DEFAULT_CONNECTIONS } from './defaults'
import type { AgentCatalogs, AgentConnections, AgentOutdated, AgentSettings, ModelChoice, ModelValue, ProviderStatus } from './types'

/** What the model pickers offer and what a new session or chat starts on (pure: the renderer's pickers use it). */

/**
 * Every model the pickers offer, grouped by agent: what each agent lists (`catalogs`) and/or the models its connection
 * lists (Settings → Agents). `extra` adds models outside the lists (a Codex model typed in settings.json, a session's
 * current model), flagged `unlisted` when the agent lists its models and not this one.
 */
export function modelChoices(
  catalogs: AgentCatalogs,
  connections: AgentConnections | undefined,
  extra: Array<{ provider: ProviderId; id: string }> = [],
  /** Only this agent's models. */
  only?: ProviderId
): ModelChoice[] {
  const choices: ModelChoice[] = []
  const add = (provider: ProviderId, id: string, unlisted = false) => {
    if (!id || choices.some((c) => c.provider === provider && c.id === id)) return
    const isNew = modelIsNew(catalogModel(catalogs, provider, id))
    choices.push({ provider, id, label: modelLabel(catalogs, provider, id), ...(isNew && { isNew }), ...(unlisted && { unlisted }) })
  }
  for (const provider of only ? [only] : PROVIDER_IDS) {
    const { catalog, models } = connectionModels(connections, provider)
    if (catalog) catalogs[provider].models.forEach((m) => add(provider, m.id))
    models.forEach((id) => add(provider, id))
  }
  for (const { provider, id } of extra) {
    if (only && provider !== only) continue
    // One of the model's other names: the model itself is listed.
    const listed = catalogModel(catalogs, provider, id)
    if (listed && choices.some((c) => c.provider === provider && c.id === listed.id)) continue
    add(provider, id, connectionModels(connections, provider).catalog && modelUnlisted(catalogs, provider, id))
  }
  return choices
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
 * (Settings → Default models), else the defaults of the default agent (or of a ready one). Effort and Fast fit the model.
 */
export function startingModel(settings: AgentSettings, providers: ProviderStatus[], catalogs: AgentCatalogs): ModelValue {
  const ready = providers.filter((p) => providerUsable(providers, p.id)).map((p) => p.id)
  const first = settings.loadout.find((m) => !providers.length || ready.includes(m.provider))
  if (first) {
    return fitOptions(catalogs, { ...first, model: connectionModel(settings.connections, first.provider, first.model) })
  }
  const provider = !providers.length || ready.includes(settings.defaultProvider) ? settings.defaultProvider : (ready[0] ?? settings.defaultProvider)
  return agentSwitch(settings, provider, catalogs)
}

/** The agents have been checked and none of them can run. */
export function noAgentReady(providers: ProviderStatus[]): boolean {
  return providers.length > 0 && !providers.some((p) => providerUsable(providers, p.id))
}
