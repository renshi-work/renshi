import type { SessionConfigOption } from '@agentclientprotocol/sdk'
import { isRecord } from '../../../../main/platform'
import type { ProviderId } from '../../../../shared/core/agents'
import { CLAUDE_ALIASES, CLAUDE_ALIAS_MODELS, HIDDEN_EFFORTS, MODEL_CATALOGS, type CatalogModel } from '../../shared'
import { optionOf, selectChoices } from '../acp-tools'

/**
 * What each agent answers, as a catalog's models (pure). Answers come from CLIs older and newer than the one Renshi was
 * written against: a field may be missing, renamed or of another type, so every one is checked and a row that cannot be
 * read is left out. Undefined: nothing in it names a model.
 */

/** An agent's answer. */
export interface AgentList {
  models: CatalogModel[]
  /** It names every model the agent runs. */
  complete: boolean
  /** Ids the agent runs but does not offer (Codex's hidden models): a chat on one keeps it. */
  hidden?: string[]
}

const text = (value: unknown): string | undefined => (typeof value === 'string' && value.trim() ? value.trim() : undefined)
const rows = (value: unknown): Array<Record<string, unknown>> => (Array.isArray(value) ? value.filter(isRecord) : [])
const texts = (value: unknown): string[] => (Array.isArray(value) ? [...new Set(value.map(text).filter((v) => v !== undefined))] : [])

/** The model as Renshi ships it, by any of its names. */
const shipped = (provider: ProviderId, ids: string[]): CatalogModel | undefined =>
  MODEL_CATALOGS[provider].find((m) => ids.includes(m.id) || m.aliases?.some((alias) => ids.includes(alias)))

const offeredEfforts = (provider: ProviderId, efforts: unknown): string[] => texts(efforts).filter((effort) => !HIDDEN_EFFORTS[provider].includes(effort))

function catalogModel(model: Omit<CatalogModel, 'aliases' | 'defaultEffort'> & { aliases?: string[]; defaultEffort?: string }): CatalogModel {
  const { aliases, defaultEffort, ...rest } = model
  const others = [...new Set(aliases)].filter((alias) => alias !== model.id)
  return {
    ...rest,
    ...(others.length && { aliases: others }),
    ...(defaultEffort && model.efforts.includes(defaultEffort) && { defaultEffort })
  }
}

// ---- Claude Code ----------------------------------------------------------------

/** `claude-opus-4-6[1m]` is the same model with another context size. */
const withoutContext = (id: string) => id.replace(/\[[^\]]*\]$/, '')

/** Anthropic's own id inside a cloud's: `us.anthropic.claude-haiku-4-5-20251001-v1:0`, `claude-haiku-4-5@20251001`. */
const anthropicId = (id: string): string | undefined =>
  /(?:^|[./])(claude-[a-z0-9@-]+?)(?:-v\d+(?::\d+)?)?$/.exec(withoutContext(id))?.[1].replace('@', '-')

/** Claude Code says Opus 4.8 has Fast; the API refuses it. */
const NO_FAST = ['claude-opus-4-8']

/** "Opus 5.5": as shipped, else as Claude Code names it, else (an alias row reads "Opus") from the id. */
function claudeLabel(id: string, displayName: string | undefined): string {
  const own = anthropicId(id)
  const known = own && shipped('claude', [own])
  if (known) return known.label
  const name = displayName && displayName !== id ? displayName.replace(/\s*\([^)]*\)$/, '').replace(/^Claude\s+/i, '') : undefined
  if (name && /\d/.test(name)) return name
  const [, family, major, minor] = /^claude-([a-z]+)-(\d+)(?:-(\d{1,2}))?(?:-\d{8})?$/.exec(own ?? '') ?? []
  if (family) return `${family.charAt(0).toUpperCase()}${family.slice(1)} ${major}${minor ? `.${minor}` : ''}`
  return name || id
}

interface ClaudeRow {
  value: string
  id: string
  displayName?: string
  row: Record<string, unknown>
}

/** The rows as models, one per model they resolve to: the other names become aliases. */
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
    const main = same.find((r) => r.value !== 'default' && withoutContext(r.value) === r.value) ?? same[0]
    const own = anthropicId(id)
    const known = own ? shipped('claude', [own]) : undefined
    return {
      displayName: main.displayName,
      model: catalogModel({
        id,
        label: claudeLabel(id, main.displayName),
        aliases: [...same.flatMap((r) => [r.value, text(r.row.resolvedModel) ?? id]), ...(own ? [own] : []), ...(known ? [known.id, ...(known.aliases ?? [])] : [])],
        efforts: offeredEfforts('claude', main.row.supportedEffortLevels),
        defaultEffort: known?.defaultEffort,
        fast: main.row.supportsFastMode === true && !NO_FAST.includes(own ?? id),
        auto: main.row.supportsAutoMode === true
      })
    }
  })
}

/**
 * Claude Code's `initialize` answer. A subscription lists every model, older ones by id. An API key or a gateway lists
 * only the aliases, so the shipped models follow. A cloud has its own model ids: the aliases, which it always maps to one
 * it has, come first, each with what the model behind it can do.
 */
export function claudeModels(answer: unknown): AgentList | undefined {
  if (!isRecord(answer)) return undefined
  const account = isRecord(answer.account) ? answer.account : {}
  const listed = claudeRows(answer.models)
  if (!listed.length) return undefined
  const models = listed.map((l) => l.model)
  const api = text(account.apiProvider) ?? 'firstParty'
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
    return { models: [...aliases, ...models.filter((m) => !taken.has(m))], complete: false }
  }
  const named = rows(answer.models).some((row) => text(row.value) !== undefined && row.value === row.resolvedModel)
  if (text(account.subscriptionType) && named) return { models, complete: true }
  const names = new Set(models.flatMap((m) => [m.id, ...(m.aliases ?? [])]))
  return { models: [...models, ...MODEL_CATALOGS.claude.filter((m) => !names.has(m.id))], complete: false }
}

// ---- Codex ----------------------------------------------------------------------

/** The models `codex debug models` printed, in Codex's order; those it does not list are `hidden`. */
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
        label: shipped('codex', [id])?.label ?? text(row.display_name) ?? id,
        efforts: offeredEfforts('codex', rows(row.supported_reasoning_levels).map((level) => level.effort)),
        defaultEffort: text(row.default_reasoning_level),
        fast: rows(row.service_tiers).some((tier) => tier.id === 'priority'),
        auto: false
      })
    ]
  })
  if (!models.length) return undefined
  const hidden = texts(all.filter((row) => !isListed(row)).map((row) => row.slug))
  return { models, complete, ...(hidden.length && { hidden }) }
}

// ---- Copilot --------------------------------------------------------------------

/** What most models take, for one that has levels without saying which. */
const USUAL_EFFORTS = ['low', 'medium', 'high']

/** The models `listModels()` gives the seat, without `auto` (a chat always runs a named model) and those a policy turns off. */
export function copilotModels(list: unknown): AgentList | undefined {
  const ids = new Set<string>()
  const models = rows(list).flatMap((row) => {
    const id = text(row.id)
    if (!id || id === 'auto' || ids.has(id) || (isRecord(row.policy) && row.policy.state === 'disabled')) return []
    ids.add(id)
    const known = shipped('copilot', [id])
    const supports = isRecord(row.capabilities) && isRecord(row.capabilities.supports) ? row.capabilities.supports : {}
    const efforts = offeredEfforts('copilot', row.supportedReasoningEfforts)
    return [
      catalogModel({
        id,
        label: known?.label ?? text(row.name) ?? id,
        efforts: supports.reasoningEffort === false ? [] : efforts.length || supports.reasoningEffort !== true ? efforts : (known?.efforts ?? USUAL_EFFORTS),
        defaultEffort: text(row.defaultReasoningEffort),
        fast: false,
        auto: false
      })
    ]
  })
  return models.length ? { models, complete: true } : undefined
}

// ---- Agents over ACP ------------------------------------------------------------

/**
 * The models in a chat's config options. Effort levels come for the selected model only: the others keep what `previous`
 * chats told, else what Renshi ships, else the selected one's. The current value alone (the agent's list did not load),
 * or echoed back among others (`matchModel`), is not one the agent offers.
 */
export function acpModels(provider: ProviderId, options: SessionConfigOption[], modelId: (value: string) => string | undefined, previous: CatalogModel[] = []): AgentList | undefined {
  const option = optionOf(options, 'model')
  if (option?.type !== 'select') return undefined
  const choices = selectChoices(option)
  if (choices.length < 2) return undefined
  const effort = optionOf(options, 'thought_level')
  const levels = effort?.type === 'select' ? offeredEfforts(provider, selectChoices(effort).map((c) => c.value)) : []
  const ids = new Set<string>()
  const models = choices.flatMap((choice) => {
    const id = modelId(choice.value)
    const selected = choice.value === option.currentValue
    if (!id || ids.has(id) || (selected && choice.name === id)) return []
    ids.add(id)
    const known = previous.find((m) => m.id === id) ?? shipped(provider, [id])
    return [
      catalogModel({
        id,
        label: shipped(provider, [id])?.label ?? text(choice.name) ?? id,
        efforts: selected && levels.length ? levels : (known?.efforts ?? levels),
        defaultEffort: known?.defaultEffort,
        fast: false,
        auto: false
      })
    ]
  })
  return models.length ? { models, complete: true } : undefined
}
