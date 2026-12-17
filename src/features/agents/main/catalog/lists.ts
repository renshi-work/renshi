import type { SessionConfigOption } from '@agentclientprotocol/sdk'
import { isRecord } from '../../../../main/platform'
import { CLAUDE_ALIASES, CLAUDE_ALIAS_MODELS, type CatalogModel, type EffortOption } from '../../shared'
import { optionOf, selectChoices } from '../acp-tools'

/**
 * What each agent answers, as a catalog's models (pure), in the agent's own words: its names and descriptions untouched.
 * Answers come from CLIs older and newer than the one Renshi was written against: a field may be missing, renamed or of
 * another type, so every one is checked and a row that cannot be read is left out. Undefined: nothing in it names a model.
 */

/** An agent's answer. */
export interface AgentList {
  models: CatalogModel[]
  /** It names every model the agent runs. */
  complete: boolean
  /** Ids the agent runs but does not offer (Codex's hidden models): a chat on one keeps it. */
  hidden?: string[]
  /** The model the agent runs when none is asked for (one of `models`). */
  defaultModel?: string
  /** What the user's organization allows (Codex's managed policy, `configRequirements/read`). */
  policy?: AgentPolicy
}

/** An organization's limits on the agent. */
export interface AgentPolicy {
  /** False: Full access is turned off. */
  fullAccess: boolean
}

const text = (value: unknown): string | undefined => (typeof value === 'string' && value.trim() ? value.trim() : undefined)
const rows = (value: unknown): Array<Record<string, unknown>> => (Array.isArray(value) ? value.filter(isRecord) : [])
const texts = (value: unknown): string[] => (Array.isArray(value) ? [...new Set(value.map(text).filter((v) => v !== undefined))] : [])

/** Levels with their names and descriptions, one per id; `options` only when one of them has a name or a description. */
function levelsOf(levels: EffortOption[]): Pick<CatalogModel, 'efforts' | 'effortOptions'> {
  const seen = new Set<string>()
  const kept = levels.filter((level) => !seen.has(level.id) && !!seen.add(level.id))
  const said = kept.some((level) => level.name || level.description)
  return { efforts: kept.map((level) => level.id), ...(said && { effortOptions: kept }) }
}

const level = (id: string | undefined, name: unknown, description: unknown): EffortOption[] =>
  id ? [{ id, ...(text(name) && { name: text(name) }), ...(text(description) && { description: text(description) }) }] : []

function catalogModel(model: Omit<CatalogModel, 'aliases' | 'defaultEffort' | 'description'> & { aliases?: string[]; defaultEffort?: string; description?: string }): CatalogModel {
  const { aliases, defaultEffort, description, ...rest } = model
  const others = [...new Set(aliases)].filter((alias) => alias !== model.id)
  return {
    ...rest,
    ...(description && { description }),
    ...(others.length && { aliases: others }),
    ...(defaultEffort && model.efforts.includes(defaultEffort) && { defaultEffort })
  }
}

/** `id` as one of `models` (by its id or another of its names), for `defaultModel`. */
const listedId = (models: CatalogModel[], id: string | undefined): string | undefined =>
  id === undefined ? undefined : (models.find((m) => m.id === id) ?? models.find((m) => m.aliases?.includes(id)))?.id

// ---- Claude Code ----------------------------------------------------------------

/** `claude-opus-4-6[1m]` is the same model with another context size. */
const withoutContext = (id: string) => id.replace(/\[[^\]]*\]$/, '')

/** Anthropic's own id inside a cloud's: `us.anthropic.claude-haiku-4-5-20251001-v1:0`, `claude-haiku-4-5@20251001`. */
const anthropicId = (id: string): string | undefined =>
  /(?:^|[./])(claude-[a-z0-9@-]+?)(?:-v\d+(?::\d+)?)?$/.exec(withoutContext(id))?.[1].replace('@', '-')

/** Claude Code says Opus 4.8 has Fast; the API refuses it. */
const NO_FAST = ['claude-opus-4-8']

interface ClaudeRow {
  value: string
  id: string
  displayName?: string
  row: Record<string, unknown>
}

/** The rows as models, one per model they resolve to: the other names become aliases. "default" is no row of its own. */
function claudeRows(list: unknown): Array<{ model: CatalogModel; displayName?: string }> {
  const byId = new Map<string, ClaudeRow[]>()
  for (const row of rows(list)) {
    const value = text(row.value)
    const resolved = text(row.resolvedModel)
    // "default" alone names no model.
    if (!value || (value === 'default' && !resolved)) continue
    const id = withoutContext(resolved ?? value)
    byId.set(id, [...(byId.get(id) ?? []), { value, id, displayName: value === 'default' ? undefined : text(row.displayName), row }])
  }
  return [...byId].map(([id, same]) => {
    // The plain row speaks for the model, not "default" nor a larger context's.
    const main = same.find((r) => r.value !== 'default' && withoutContext(r.value) === r.value) ?? same.find((r) => r.value !== 'default') ?? same[0]
    const own = anthropicId(id)
    const displayName = main.displayName && main.displayName !== main.value ? main.displayName : undefined
    return {
      displayName: main.displayName,
      model: catalogModel({
        id,
        label: displayName ?? id,
        description: main.value === 'default' ? undefined : text(main.row.description),
        // A dated id is also known without its date (`claude-haiku-4-5`).
        aliases: [...same.flatMap((r) => [r.value, text(r.row.resolvedModel) ?? id]), ...(own ? [own, own.replace(/-\d{8}$/, '')] : [])],
        ...levelsOf(texts(main.row.supportedEffortLevels).map((id) => ({ id }))),
        fast: main.row.supportsFastMode === true && !NO_FAST.includes(own ?? id),
        auto: main.row.supportsAutoMode === true
      })
    }
  })
}

/** The model Claude Code's "default" row runs. */
const claudeDefault = (list: unknown): string | undefined => {
  const row = rows(list).find((r) => r.value === 'default')
  const resolved = row && text(row.resolvedModel)
  return resolved && withoutContext(resolved)
}

/**
 * Claude Code's `initialize` answer. A subscription lists every model, older ones by id. An API key or a gateway lists
 * only the aliases: the list is what it answers, not `complete`. A cloud has its own model ids: the aliases, which it
 * always maps to one it has, come first, each with what the model behind it can do.
 */
export function claudeModels(answer: unknown): AgentList | undefined {
  if (!isRecord(answer)) return undefined
  const account = isRecord(answer.account) ? answer.account : {}
  const listed = claudeRows(answer.models)
  if (!listed.length) return undefined
  const models = listed.map((l) => l.model)
  const api = text(account.apiProvider) ?? 'firstParty'
  const said = claudeDefault(answer.models)
  if (api !== 'firstParty') {
    const taken = new Set<CatalogModel>()
    const aliases = CLAUDE_ALIASES.map((alias): CatalogModel => {
      const fallback = CLAUDE_ALIAS_MODELS.find((m) => m.id === alias)
      const behind = listed.find((l) => l.model.aliases?.includes(alias)) ?? listed.find((l) => l.displayName?.toLowerCase() === alias)
      const label = fallback?.label ?? alias
      if (!behind) return fallback ?? { id: alias, label, efforts: [], fast: false, auto: false }
      taken.add(behind.model)
      return catalogModel({ ...behind.model, id: alias, label, aliases: [behind.model.id, ...(behind.model.aliases ?? [])] })
    })
    const all = [...aliases, ...models.filter((m) => !taken.has(m))]
    const defaultModel = listedId(all, said)
    return { models: all, complete: false, ...(defaultModel && { defaultModel }) }
  }
  const named = rows(answer.models).some((row) => text(row.value) !== undefined && row.value === row.resolvedModel)
  const defaultModel = listedId(models, said)
  return { models, complete: !!text(account.subscriptionType) && named, ...(defaultModel && { defaultModel }) }
}

// ---- Codex ----------------------------------------------------------------------

/** Codex's Fast: its `priority` service tier, with the name and description it gives it. */
function codexFast(tiers: unknown): Pick<CatalogModel, 'fast' | 'fastOption'> {
  const tier = rows(tiers).find((t) => t.id === 'priority')
  if (!tier) return { fast: false }
  const description = text(tier.description)
  return { fast: true, fastOption: { name: text(tier.name) ?? 'Fast', ...(description && { description }) } }
}

/** The models `codex debug models` printed (a Codex without `model/list`), in Codex's order; those it does not list are `hidden`. */
export function codexModels(printed: unknown, complete: boolean): AgentList | undefined {
  const all = rows(printed).filter((row) => text(row.slug))
  const order = (row: Record<string, unknown>) => (typeof row.priority === 'number' ? row.priority : Infinity)
  const isListed = (row: Record<string, unknown>) => row.visibility === undefined || row.visibility === 'list'
  // A model without a priority goes last.
  const listed = all.filter(isListed).sort((a, b) => (order(a) === order(b) ? 0 : order(a) - order(b)))
  const ids = new Set<string>()
  const models = listed.flatMap((row) => {
    const id = text(row.slug)!
    if (ids.has(id)) return []
    ids.add(id)
    return [
      catalogModel({
        id,
        label: text(row.display_name) ?? id,
        description: text(row.description),
        ...levelsOf(rows(row.supported_reasoning_levels).flatMap((l) => level(text(l.effort), undefined, l.description))),
        defaultEffort: text(row.default_reasoning_level),
        ...codexFast(row.service_tiers),
        auto: false
      })
    ]
  })
  if (!models.length) return undefined
  const hidden = texts(all.filter((row) => !isListed(row)).map((row) => row.slug))
  return { models, complete, ...(hidden.length && { hidden }), defaultModel: models[0].id }
}

/**
 * The models Codex's app-server lists (`model/list`, every page, hidden ones included): its own model picker's list,
 * as the account gets it. `isDefault` is the model it runs by default; `hidden` ones are not offered.
 */
export function codexAppModels(pages: unknown[], complete: boolean): AgentList | undefined {
  const all = pages.flatMap((page) => (isRecord(page) ? rows(page.data) : [])).filter((row) => text(row.id) ?? text(row.model))
  const ids = new Set<string>()
  const hidden = new Set<string>()
  let defaultModel: string | undefined
  const models = all.flatMap((row) => {
    const id = text(row.model) ?? text(row.id)!
    if (row.hidden === true) {
      hidden.add(id)
      return []
    }
    if (ids.has(id)) return []
    ids.add(id)
    if (row.isDefault === true) defaultModel ??= id
    return [
      catalogModel({
        id,
        label: text(row.displayName) ?? id,
        description: text(row.description),
        ...levelsOf(rows(row.supportedReasoningEfforts).flatMap((l) => level(text(l.reasoningEffort), undefined, l.description))),
        defaultEffort: text(row.defaultReasoningEffort),
        ...codexFast(row.serviceTiers),
        auto: false
      })
    ]
  })
  if (!models.length) return undefined
  const unlisted = [...hidden].filter((id) => !ids.has(id))
  return { models, complete, ...(unlisted.length && { hidden: unlisted }), defaultModel: defaultModel ?? models[0].id }
}

/** Codex's managed policy (`configRequirements/read`): Full access is off when its sandbox modes leave it out. */
export function codexPolicy(answer: unknown): AgentPolicy | undefined {
  const requirements = isRecord(answer) && isRecord(answer.requirements) ? answer.requirements : undefined
  const modes = requirements?.allowedSandboxModes
  return Array.isArray(modes) && !modes.includes('danger-full-access') ? { fullAccess: false } : undefined
}

// ---- Copilot --------------------------------------------------------------------

/**
 * The models `listModels()` gives the seat, without `auto` (a chat always runs a named model) and those a policy turns
 * off. Copilot marks no default: its first model is the closest. A model that takes effort without listing its levels
 * gets none.
 */
export function copilotModels(list: unknown): AgentList | undefined {
  const ids = new Set<string>()
  const models = rows(list).flatMap((row) => {
    const id = text(row.id)
    if (!id || id === 'auto' || ids.has(id) || (isRecord(row.policy) && row.policy.state === 'disabled')) return []
    ids.add(id)
    const supports = isRecord(row.capabilities) && isRecord(row.capabilities.supports) ? row.capabilities.supports : {}
    return [
      catalogModel({
        id,
        label: text(row.name) ?? id,
        efforts: supports.reasoningEffort === false ? [] : texts(row.supportedReasoningEfforts),
        defaultEffort: text(row.defaultReasoningEffort),
        fast: false,
        auto: false
      })
    ]
  })
  return models.length ? { models, complete: true, defaultModel: models[0].id } : undefined
}

// ---- Agents over ACP ------------------------------------------------------------

/**
 * The models in a chat's config options, with the agent's names and descriptions. Effort levels come for the selected
 * model only: the others keep what `previous` chats told, else the selected one's. The current value alone (the agent's
 * list did not load), or echoed back among others (`matchModel`), is not one the agent offers.
 */
export function acpModels(options: SessionConfigOption[], modelId: (value: string) => string | undefined, previous: CatalogModel[] = []): AgentList | undefined {
  const option = optionOf(options, 'model')
  if (option?.type !== 'select') return undefined
  const choices = selectChoices(option)
  if (choices.length < 2) return undefined
  const effort = optionOf(options, 'thought_level')
  const levels = effort?.type === 'select' ? levelsOf(selectChoices(effort).flatMap((c) => level(text(c.value), c.name !== c.value ? c.name : undefined, c.description))) : { efforts: [] }
  const ids = new Set<string>()
  const models = choices.flatMap((choice) => {
    const id = modelId(choice.value)
    const selected = choice.value === option.currentValue
    if (!id || ids.has(id) || (selected && choice.name === id)) return []
    ids.add(id)
    const known = previous.find((m) => m.id === id)
    const own = selected && levels.efforts.length ? levels : known ? { efforts: known.efforts, ...(known.effortOptions && { effortOptions: known.effortOptions }) } : levels
    return [
      catalogModel({
        id,
        label: text(choice.name) ?? id,
        description: text(choice.description),
        ...own,
        defaultEffort: known?.defaultEffort,
        fast: false,
        auto: false
      })
    ]
  })
  if (!models.length) return undefined
  const current = typeof option.currentValue === 'string' ? modelId(option.currentValue) : undefined
  const defaultModel = models.some((m) => m.id === current) ? current : undefined
  return { models, complete: true, ...(defaultModel && { defaultModel }) }
}
