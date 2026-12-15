import { isRecord, readJson, writeJsonAtomic } from '../../../../main/platform'
import type { ProviderId } from '../../../../shared/core/agents'
import { MODEL_CATALOGS, NEW_MODEL_MS, PROVIDER_IDS, type CatalogModel } from '../../shared'
import type { AgentList } from './lists'

/** A list an agent gave, as kept on disk: which install gave it and when. */
export interface SavedList extends AgentList {
  executable: string
  version: string
  readAt: number
}

/** Each agent's lists by connection (`connectionKey`), one per connection: the last good one. */
export type SavedLists = Record<ProviderId, Record<string, SavedList>>

/** Bumped when a saved list can no longer be read as it is: older files are then ignored. */
const FORMAT = 1

/** Connections kept per agent, the last read first. */
const KEPT = 6

const perAgent = <T>(value: (provider: ProviderId) => T) => Object.fromEntries(PROVIDER_IDS.map((id) => [id, value(id)])) as Record<ProviderId, T>

export const noLists = (): SavedLists => perAgent(() => ({}))

const isText = (value: unknown): value is string => typeof value === 'string' && value !== ''
const isTime = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value) && value > 0

function savedModel(value: unknown): CatalogModel[] {
  if (!isRecord(value) || !isText(value.id) || !isText(value.label) || !Array.isArray(value.efforts)) return []
  const { id, label, defaultEffort, newSince } = value
  const aliases = Array.isArray(value.aliases) ? value.aliases.filter(isText) : []
  return [
    {
      id,
      label,
      ...(aliases.length && { aliases }),
      efforts: value.efforts.filter(isText),
      ...(isText(defaultEffort) && { defaultEffort }),
      fast: value.fast === true,
      auto: value.auto === true,
      ...(isTime(newSince) && { newSince })
    }
  ]
}

function savedList(value: unknown): SavedList | undefined {
  if (!isRecord(value) || !isTime(value.readAt) || !Array.isArray(value.models)) return undefined
  const models = value.models.flatMap(savedModel)
  if (!models.length) return undefined
  const hidden = Array.isArray(value.hidden) ? value.hidden.filter(isText) : []
  return {
    executable: isText(value.executable) ? value.executable : '',
    version: isText(value.version) ? value.version : '',
    readAt: value.readAt,
    // A list that lost a row on the way no longer names every model.
    complete: value.complete === true && models.length === value.models.length,
    models,
    ...(hidden.length && { hidden })
  }
}

/** The file's lists, whatever is in it: what cannot be read is left out. */
export function parseSaved(file: unknown): SavedLists {
  const agents = isRecord(file) && file.format === FORMAT && isRecord(file.agents) ? file.agents : {}
  return perAgent((id) => {
    const lists = agents[id]
    if (!isRecord(lists)) return {}
    return Object.fromEntries(Object.entries(lists).flatMap(([key, value]) => {
      const list = savedList(value)
      return list ? [[key, list]] : []
    }))
  })
}

export const loadLists = (file: string): SavedLists => parseSaved(readJson<unknown>(file, { fallback: null, guard: isRecord, cache: true }))

export function saveLists(file: string, lists: SavedLists) {
  try {
    writeJsonAtomic(file, { format: FORMAT, agents: lists }, { mode: 0o600 })
  } catch (err) {
    // The lists stay in memory: the next launch asks the agents again.
    console.warn('Could not save the agents’ model lists:', (err as NodeJS.ErrnoException).code)
  }
}

/** `lists` with `list` as the connection's, the connections read longest ago dropped. */
export function withList(lists: SavedLists, provider: ProviderId, key: string, list: SavedList): SavedLists {
  const others = Object.entries(lists[provider]).filter(([k]) => k !== key).sort(([, a], [, b]) => b.readAt - a.readAt)
  return { ...lists, [provider]: Object.fromEntries([[key, list], ...others.slice(0, KEPT - 1)]) }
}

/**
 * `list`'s models with `newSince` on those that came out since `previous`, the last list of the same agent and
 * connection (an older version's too: an update may bring the model). None on a first list, nor on a model Renshi ships.
 * `sameAccount` false: another account's list says nothing of what came out.
 */
export function markNew(provider: ProviderId, list: AgentList, previous: AgentList | undefined, now: number, sameAccount = true): CatalogModel[] {
  // A partial list left models out: one that a complete list adds may be old.
  const comparable = !!previous && sameAccount && (previous.complete || !list.complete)
  const ships = (model: CatalogModel) => MODEL_CATALOGS[provider].some((m) => m.id === model.id || model.aliases?.includes(m.id) || m.aliases?.includes(model.id))
  return list.models.map(({ newSince: _, ...model }) => {
    if (ships(model)) return model
    const before = previous?.models.find((m) => m.id === model.id)
    const since = before ? before.newSince : comparable ? now : undefined
    return since !== undefined && now - since < NEW_MODEL_MS ? { ...model, newSince: since } : model
  })
}
