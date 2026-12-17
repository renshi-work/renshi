import type { PermissionMode, ProviderId } from '../../../shared/core/agents'
import {
  AGENT_NAMES,
  AUTO_MODE,
  SANDBOXED,
  agentDefaults,
  agentPermission,
  catalogModel,
  effortLabel,
  fitOptions,
  modelCapabilities,
  modelLabel,
  permissionLabel,
  permissionModes,
  resolvedDefaults,
  startingEffort,
  type AgentCatalogs,
  type EffortOption,
  type FastOption,
  type AgentSettings,
  type LoadoutModel,
  type ModelValue
} from '../shared'

/** What the pickers and Settings → Default models say (pure). */

const COMMANDS_AND_EDITS = 'Runs commands and edits without asking. Only for projects and sites you trust.'
const NO_SANDBOX = 'No sandbox: can write anywhere. Only for projects and sites you trust.'

/** What each mode an agent offers (`permissionModes`) means for it, as its runner applies it (main/). */
export const PERMISSION_HINTS: Record<ProviderId, Partial<Record<PermissionMode, string>>> = {
  claude: {
    ask: 'Asks before file edits, and before commands that do more than read.',
    acceptEdits: 'Edits the project’s files without asking. Still asks before most commands.',
    auto: 'Runs what Claude Code judges safe without asking, and blocks what is risky.',
    bypass: COMMANDS_AND_EDITS
  },
  codex: { ask: 'Works without asking. Can only write in the session folder and temporary folders.', bypass: NO_SANDBOX },
  copilot: {
    ask: 'Asks before each command, file edit and web address.',
    acceptEdits: 'Edits the project’s files without asking. Still asks before commands and web addresses.',
    bypass: COMMANDS_AND_EDITS
  },
  deepseek: { ask: 'Works in the session folder without asking. Asks before going outside it.', bypass: NO_SANDBOX }
}

/** Every permission mode, for the default one new sessions start with: each agent runs the closest it has. */
export const DEFAULT_PERMISSION_CHOICES: PermissionMode[] = ['ask', 'acceptEdits', 'auto', 'bypass']

/** How a chat behaves in the mode it goes back to. */
const AGAIN: Record<PermissionMode, string> = { ask: 'asks first', acceptEdits: 'accepts edits', auto: 'runs on Auto', bypass: 'has Full access' }

/**
 * The permissions menu's last line: that the organization turned Full access off, why the model has no Auto, or which choice waits for another agent (one of the
 * `connected`). A started chat keeps its agent (`fixed`), so nothing waits there. "Sandboxed" is the `ask` mode: on an
 * agent that can ask, the same chat asks first.
 */
export function permissionNote(
  catalogs: AgentCatalogs,
  chat: { provider: ProviderId; model: string; mode: PermissionMode; chosen?: PermissionMode; fixed?: boolean },
  connected: ProviderId[]
): string | undefined {
  const { provider, model } = chat
  if (catalogs[provider].policy?.fullAccess === false) return `Your organization turned off Full access for ${AGENT_NAMES[provider]}.`
  if (AUTO_MODE[provider] && !modelCapabilities(catalogs, provider, model).auto) {
    return `Auto is not available with ${modelLabel(catalogs, provider, model)}.${chat.chosen === 'auto' ? ' It comes back with a model that has it.' : ''}`
  }
  const kept = chat.chosen ?? (SANDBOXED[provider] && chat.mode === 'ask' ? 'ask' : undefined)
  if (!kept || chat.fixed) return undefined
  const back = connected.filter((id) => id !== provider && !SANDBOXED[id] && permissionModes(id, { auto: true }).includes(kept))
  if (!back.length) return undefined
  return `${AGENT_NAMES[provider]} has no ${permissionLabel(back[0], kept)}. Back on ${back.map((id) => AGENT_NAMES[id]).join(' or ')}, this chat ${AGAIN[kept]} again.`
}

/** "Claude Code: Auto · Codex: Sandboxed": what each of `agents` runs with when new sessions start on `mode`, on its default model. */
export function defaultPermissionLine(catalogs: AgentCatalogs, settings: AgentSettings, mode: PermissionMode, agents: ProviderId[]): string {
  return agents
    .map((id) => `${AGENT_NAMES[id]}: ${permissionLabel(id, agentPermission(id, mode, modelCapabilities(catalogs, id, resolvedDefaults(settings, id, catalogs).model)))}`)
    .join(' · ')
}

/** A model's effort levels as its agent names and describes them ("Extra high" where it gives no name). */
export function effortOptions(catalogs: AgentCatalogs, provider: ProviderId, model: string): EffortOption[] {
  const listed = catalogModel(catalogs, provider, model)
  return modelCapabilities(catalogs, provider, model).efforts.map((id) => {
    const own = listed?.effortOptions?.find((o) => o.id === id)
    return { id, name: own?.name ?? effortLabel(id), ...(own?.description && { description: own.description }) }
  })
}

/** An effort level's name as the model's agent gives it, else `effortLabel`. */
export const effortName = (catalogs: AgentCatalogs, provider: ProviderId, model: string, effort: string): string =>
  catalogModel(catalogs, provider, model)?.effortOptions?.find((o) => o.id === effort)?.name ?? effortLabel(effort)

/** A model's Fast as its agent names and describes it: "Fast", with nothing under it, where it says nothing. */
export function fastOption(catalogs: AgentCatalogs, provider: ProviderId, model: string): FastOption {
  return catalogModel(catalogs, provider, model)?.fastOption ?? { name: 'Fast' }
}

/** "High · Fast": the options a model runs with, only those it has ("" for a model with none). */
export function optionsLabel(catalogs: AgentCatalogs, value: ModelValue): string {
  const { effort, fast } = fitOptions(catalogs, value)
  const levels = modelCapabilities(catalogs, value.provider, value.model).efforts.length > 0
  return [levels && effortName(catalogs, value.provider, value.model, effort), fast && fastOption(catalogs, value.provider, value.model).name].filter(Boolean).join(' · ')
}

/**
 * A model added to the loadout: its agent's picked effort, else the model's default as the agent says, else Medium,
 * fitted to it, and no Fast until the user asks for it.
 */
export function newSlot(catalogs: AgentCatalogs, settings: AgentSettings, provider: ProviderId, model: string): LoadoutModel {
  const effort = agentDefaults(settings.agents, provider).effort || startingEffort(catalogs, provider, model)
  return fitOptions(catalogs, { provider, model, effort, fast: false })
}

/** Drag-and-drop type of a model dragged into (or within) the loadout. */
export const MODEL_DRAG_TYPE = 'application/x-renshi-model'

export interface ModelDrag {
  provider: ProviderId
  model: string
  /** The loadout slot it is dragged from; absent when it comes from an agent's model list. */
  from?: number
}
