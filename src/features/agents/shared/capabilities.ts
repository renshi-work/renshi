import type { PermissionMode, ProviderId } from '../../../shared/core/agents'
import { AGENT_NAMES, AUTO_MODE, SANDBOXED } from './agents'
import { CLAUDE_ALIAS_MODELS } from './models'
import type { AgentCatalogs, CatalogModel, FastOption, ModelCapabilities } from './types'

/**
 * What a model can be asked for, and how a choice is fitted to it (pure: the pickers, main's chats and the runners share
 * it). A catalog never rewrites what is saved: values are fitted when the user picks and when a chat starts.
 */

/** Effort levels from lowest to highest, every agent's. One missing here (an agent's new level) has no "closest lower". */
const EFFORT_ORDER = ['off', 'none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max', 'ultra']

/** "xhigh" -> "Extra high". A level Renshi does not know shows as the agent names it. */
export function effortLabel(effort: string): string {
  return ({ xhigh: 'Extra high' } as Record<string, string>)[effort] ?? effort.charAt(0).toUpperCase() + effort.slice(1)
}

/**
 * A model nobody describes (typed by the user, served by a gateway): no level or Fast is offered, shown or sent for it
 * (none is made up), and what was saved for it is kept as it is for the next model (`fitOptions`).
 */
const unknownModel = (provider: ProviderId): ModelCapabilities => ({ efforts: [], fast: false, auto: AUTO_MODE[provider] })

/** Found by its id, one of its other names, or either without Claude Code's context size (`opus[1m]`). */
function named(models: CatalogModel[], id: string): CatalogModel | undefined {
  const found = models.find((m) => m.id === id) ?? models.find((m) => m.aliases?.includes(id))
  const plain = id.replace(/\[[^\]]*\]$/, '')
  return found ?? (plain === id ? undefined : named(models, plain))
}

/**
 * The model as the agent lists it in this run, else as its last list did (`remembered`: names and options of a model in
 * use while the list is read), by its id or one of its other names.
 */
export const catalogModel = (catalogs: AgentCatalogs, provider: ProviderId, id: string): CatalogModel | undefined =>
  named(catalogs[provider].models, id) ?? named(catalogs[provider].remembered, id)

/** The model as listed, else a cloud's Claude alias (the connection's own list). */
const knownModel = (catalogs: AgentCatalogs, provider: ProviderId, id: string): CatalogModel | undefined =>
  catalogModel(catalogs, provider, id) ?? (provider === 'claude' ? named(CLAUDE_ALIAS_MODELS, id) : undefined)

/** Some list says what the model can do: only then are a choice's effort and Fast fitted to it. */
export const modelKnown = (catalogs: AgentCatalogs, provider: ProviderId, id: string): boolean => !!knownModel(catalogs, provider, id)

export function modelCapabilities(catalogs: AgentCatalogs, provider: ProviderId, id: string): ModelCapabilities {
  const { efforts, defaultEffort, fast, auto } = knownModel(catalogs, provider, id) ?? unknownModel(provider)
  const fullAccess = catalogs[provider].policy?.fullAccess !== false
  return { efforts, ...(defaultEffort && { defaultEffort }), fast, auto, ...(!fullAccess && { fullAccess }) }
}

/** An effort level's name as the model's agent gives it, else `effortLabel`. */
export const effortName = (catalogs: AgentCatalogs, provider: ProviderId, model: string, effort: string): string =>
  catalogModel(catalogs, provider, model)?.effortOptions?.find((o) => o.id === effort)?.name ?? effortLabel(effort)

/** A model's Fast as its agent names and describes it: "Fast", with nothing under it, where it says nothing. */
export function fastOption(catalogs: AgentCatalogs, provider: ProviderId, model: string): FastOption {
  return catalogModel(catalogs, provider, model)?.fastOption ?? { name: 'Fast' }
}

/** The model's name as its agent gives it; unknown ids are shown as they are. */
export const modelLabel = (catalogs: AgentCatalogs, provider: ProviderId, id: string): string => knownModel(catalogs, provider, id)?.label ?? id

/** The agent lists all its models and this one is not among them any more. */
export const modelUnlisted = (catalogs: AgentCatalogs, provider: ProviderId, id: string): boolean =>
  catalogs[provider].complete && !named(catalogs[provider].models, id)

/** How long a model is "New" after it appeared in its agent's list. */
export const NEW_MODEL_MS = 7 * 24 * 60 * 60 * 1000

export const modelIsNew = (model: CatalogModel | undefined, now = Date.now()): boolean => model?.newSince !== undefined && now - model.newSince < NEW_MODEL_MS

/**
 * The effort a model runs with when `effort` is asked: the same when it takes it, else the model's default as its agent
 * says, else the closest lower level, else its lowest. Kept as it is for a model without levels (nothing shows it, and
 * the next model gets it back).
 */
export function fitEffort({ efforts, defaultEffort }: Pick<ModelCapabilities, 'efforts' | 'defaultEffort'>, effort: string): string {
  if (!efforts.length || efforts.includes(effort)) return effort
  if (defaultEffort && efforts.includes(defaultEffort)) return defaultEffort
  const lower = EFFORT_ORDER.slice(0, Math.max(0, EFFORT_ORDER.indexOf(effort))).reverse()
  return lower.find((level) => efforts.includes(level)) ?? efforts[0]
}

/**
 * The model's options a chat runs with: its effort and Fast, fitted to the model. A model no list knows keeps them as
 * they are, for the next model: none is shown or sent for it (`launchOptions`).
 */
export function fitOptions<T extends { provider: ProviderId; model: string; effort: string; fast: boolean }>(catalogs: AgentCatalogs, value: T): T {
  if (!modelKnown(catalogs, value.provider, value.model)) return value
  const can = modelCapabilities(catalogs, value.provider, value.model)
  return { ...value, effort: fitEffort(can, value.effort), fast: value.fast && can.fast }
}

type PermissionCaps = Pick<ModelCapabilities, 'auto' | 'fullAccess'>

/**
 * The permission modes an agent offers, `auto` only when the model has it, `bypass` unless the organization turned it
 * off. `ask` is "Sandboxed" for an agent of `SANDBOXED`.
 */
export function permissionModes(provider: ProviderId, can: PermissionCaps): PermissionMode[] {
  const modes: PermissionMode[] = SANDBOXED[provider] ? ['ask', 'bypass'] : AUTO_MODE[provider] && can.auto ? ['ask', 'acceptEdits', 'auto', 'bypass'] : ['ask', 'acceptEdits', 'bypass']
  return can.fullAccess === false ? modes.filter((mode) => mode !== 'bypass') : modes
}

/**
 * The permission mode an agent runs with when `mode` was chosen: the same when it offers it, else the closest one that
 * lets it do no more. Auto becomes Auto-accept edits; an agent of `SANDBOXED` runs all but Full access in its sandbox, and
 * Full access too when its organization turned it off.
 */
export function agentPermission(provider: ProviderId, mode: PermissionMode, can: PermissionCaps = { auto: AUTO_MODE[provider] }): PermissionMode {
  const offered = permissionModes(provider, can)
  if (offered.includes(mode)) return mode
  return mode === 'auto' && offered.includes('acceptEdits') ? 'acceptEdits' : 'ask'
}

/** A chat's permission fields for the mode the user `chose`: the one its agent runs with, and the choice kept when that is another. */
export function chatPermission(catalogs: AgentCatalogs, provider: ProviderId, model: string, chose: PermissionMode): { permissionMode: PermissionMode; chosenPermission: PermissionMode | undefined } {
  const permissionMode = agentPermission(provider, chose, modelCapabilities(catalogs, provider, model))
  return { permissionMode, chosenPermission: permissionMode === chose ? undefined : chose }
}

const PERMISSION_LABELS: Record<PermissionMode, string> = { ask: 'Ask first', acceptEdits: 'Auto-accept edits', auto: 'Auto', bypass: 'Full access' }

/** The mode's name for this agent: "Ask first" is "Sandboxed" for one that cannot ask. */
export const permissionLabel = (provider: ProviderId, mode: PermissionMode): string => (mode === 'ask' && SANDBOXED[provider] ? 'Sandboxed' : PERMISSION_LABELS[mode])

/** "no A, no B and no C". */
function without(lacks: string[]): string {
  const parts = lacks.map((what) => `no ${what}`)
  return parts.length < 2 ? parts.join('') : `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}`
}

/** A chat's choices as the user sees them change: what it ran with, and the permission mode chosen (not the fitted one). */
export interface ChosenOptions {
  provider: ProviderId
  model: string
  effort: string
  fast: boolean
  permission: PermissionMode
}

/**
 * What to tell the user when the model (or agent) they picked cannot keep the rest of their choices, in one or two short
 * sentences; undefined when everything stays. `before`: the options in use, `model` and `provider`: the ones picked.
 */
export function droppedOptions(catalogs: AgentCatalogs, before: ChosenOptions, picked: { provider: ProviderId; model: string }): string | undefined {
  const { provider } = picked
  const had = modelCapabilities(catalogs, before.provider, before.model)
  const has = modelCapabilities(catalogs, provider, picked.model)
  // Another agent: its own defaults come with it, so only the permission mode can surprise.
  if (provider !== before.provider) {
    const was = agentPermission(before.provider, before.permission, had)
    const runs = agentPermission(provider, before.permission, has)
    if (permissionLabel(before.provider, was) === permissionLabel(provider, runs)) return undefined
    const name = AGENT_NAMES[provider]
    if (permissionModes(provider, has).includes(before.permission) && !SANDBOXED[provider]) return undefined
    // What the user saw: the mode it ran with, or behind a sandbox the one chosen.
    const saw = SANDBOXED[before.provider] ? before.permission : was
    const lacks = saw === 'ask' ? `${name} cannot ask first.` : `${name} has no ${PERMISSION_LABELS[saw]}.`
    return `${lacks} It runs ${SANDBOXED[provider] ? '' : 'as '}${permissionLabel(provider, runs)}.`
  }
  const label = modelLabel(catalogs, provider, picked.model)
  const effort = fitEffort(has, before.effort)
  const fastName = fastOption(catalogs, before.provider, before.model).name
  const levels = had.efforts.length > 0
  const effortGone = levels && !has.efforts.length
  const effortMoved = levels && has.efforts.length > 0 && effort !== before.effort
  const fastGone = before.fast && had.fast && !has.fast
  const autoGone = agentPermission(provider, before.permission, had) === 'auto' && agentPermission(provider, before.permission, has) !== 'auto'
  const lacks = [effortGone && 'effort levels', effortMoved && effortName(catalogs, before.provider, before.model, before.effort), fastGone && fastName, autoGone && 'Auto'].filter((what): what is string => !!what)
  if (!lacks.length) return undefined
  if (fastGone && lacks.length === 1) return `${fastName} is off. ${label} does not have it.`
  return `${effortMoved ? `Effort is now ${effortName(catalogs, provider, picked.model, effort)}. ` : ''}${label} has ${without(lacks)}.`
}
