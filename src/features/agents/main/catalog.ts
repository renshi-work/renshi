import { setTimeout as wait } from 'node:timers/promises'
import type { SessionConfigOption } from '@agentclientprotocol/sdk'
import type { ProviderId } from '../../../shared/core/agents'
import { activeConnection, AGENT_NAMES, PROVIDER_IDS, providerUsable, type AgentCatalog, type AgentCatalogs, type ProviderStatus } from '../shared'
import { acpModels, type AgentList } from './catalog/lists'
import { loadLists, markNew, noLists, saveLists, withList, type SavedList, type SavedLists } from './catalog/saved'
import { connectionFingerprint, connectionKey } from './connections'
import { agentsHost } from './host'
import { onProviderStatuses, providerStatuses } from './status'

/**
 * The agents' model lists, as the installed CLIs give them in this run: read when an agent is first seen ready, again
 * when its version, executable, connection or account changes, and when a picker opens on an old one. Until then an
 * agent's list is `loading`; a read that fails empties it and says why. The saved lists only name the models in use
 * (`remembered`) and tell which models are new, except for an agent never asked (DeepSeek): its connection's saved list,
 * not `complete`, until one of its chats tells (none saved: an empty `live` list).
 */

/** An installed agent, as its status found it. */
export interface InstalledAgent {
  path: string
  version: string
}

/** How an agent is asked for its models (./catalog/probes.ts). */
export interface CatalogProbe {
  /** False on a connection whose models the agent does not know (its answer would be about another service). */
  asks(): boolean
  /** Undefined or a throw: it could not say. Stops its process when `signal` aborts. */
  read(agent: InstalledAgent, signal: AbortSignal): Promise<AgentList | undefined>
}

/** Null: never asked, its chats tell (`noteAgentModels`). */
export type CatalogProbes = Record<ProviderId, CatalogProbe | null>

const STALE_MS = 60 * 60_000
/** A read that failed is not tried again by itself before this long. */
const RETRY_MS = 60_000
/** How long a chat about to start waits for the list. */
const FIRST_LOOK_MS = 3_000
/** Claude Code on a cloud it cannot reach answers after 16 s. */
const READ_TIMEOUT_MS = 30_000

interface AgentState {
  /** Installed and usable at the last look. */
  agent?: InstalledAgent
  /** Who it is signed in as, from its status: kept in memory only. */
  account?: string
  /** The last read: what it asked (`Target.id`) and when. */
  asked?: { target: string; at: number }
  /** The target whose last read failed. */
  failedOn?: string
  /** What the agent said when it failed, in its words: in memory and the window only, never in logs. */
  error?: string
  reading?: Promise<void>
  /** A read is under way (set before `reading` is). */
  refreshing?: boolean
  stop?: AbortController
  /** What gave each connection's list in this run, without the CLI's version: another account's is no comparison. */
  sources: Map<string, string>
}

/** What a read asks: an answer counts only while this has not changed. Kept in memory (it digests the connection's secrets). */
interface Target {
  id: string
  agent: InstalledAgent
  connection: string
  source: string
}

/** Every agent's list before anything is known. */
export function noCatalogs(): AgentCatalogs {
  return Object.fromEntries(PROVIDER_IDS.map((id) => [id, { state: 'loading', models: [], complete: false, remembered: [] }])) as unknown as AgentCatalogs
}

const noStates = () => Object.fromEntries(PROVIDER_IDS.map((id) => [id, { sources: new Map() }])) as unknown as Record<ProviderId, AgentState>

let probes: CatalogProbes | null = null
let states = noStates()
let lists: SavedLists = noLists()
/** The lists an agent gave in this run, not read from disk. */
let live = new WeakSet<SavedList>()
let catalogs: AgentCatalogs = noCatalogs()
let looked = false

/** Every agent's models as known now (in memory, never waits). */
export function agentCatalogs(): AgentCatalogs {
  return catalogs
}

/** Loads the saved lists and starts following the agents (once, after `configureAgents`). */
export function startAgentCatalogs(agentProbes: CatalogProbes) {
  const host = agentsHost()
  probes = agentProbes
  states = noStates()
  live = new WeakSet()
  looked = false
  lists = loadLists(host.modelsFile)
  onProviderStatuses(noteStatuses)
  let watched = connectionsOf(host.settings())
  let looking: NodeJS.Timeout | undefined
  host.onSettingsChange((settings) => {
    const next = connectionsOf(settings)
    if (next === watched) return
    watched = next
    looked = false
    for (const id of PROVIDER_IDS) stopOutdatedRead(id)
    publish()
    // Settings looks at the agents again by itself; a change made by an agent's tool does not.
    clearTimeout(looking)
    looking = setTimeout(() => {
      if (!looked) providerStatuses().catch(() => {})
    }, 1500)
    looking.unref()
  })
  publish()
}

const connectionsOf = (settings: { executables: unknown; connections: unknown }) => JSON.stringify([settings.executables, settings.connections])

const listOf = (provider: ProviderId): SavedList | undefined => lists[provider][connectionKey(provider)]

function targetOf(provider: ProviderId): Target | undefined {
  const { agent, account } = states[provider]
  if (!agent || !probes?.[provider]?.asks()) return undefined
  const source = JSON.stringify([connectionFingerprint(provider), account])
  return { id: JSON.stringify([agent.path, agent.version, source]), agent, connection: connectionKey(provider), source }
}

function catalogOf(provider: ProviderId): AgentCatalog {
  const { refreshing: reading, failedOn, error } = states[provider]
  const probe = probes?.[provider]
  // A connection whose models the agent does not know (Codex on Ollama): the connection's own list is all there is.
  if (probe && !probe.asks()) return { state: 'live', models: [], complete: false, remembered: [] }
  const list = listOf(provider)
  const isLive = !!list && live.has(list)
  // Never asked (DeepSeek): the last list of this connection until a chat tells, else none; neither says a model is gone.
  if (probe === null && !isLive) {
    if (!list) return { state: 'live', models: [], complete: false, remembered: [] }
    return {
      state: 'live',
      models: list.models,
      complete: false,
      readAt: list.readAt,
      remembered: [],
      // Not the last chat's model as the default: a new chat stays on dsh's own until one tells.
      ...(list.policy && { policy: list.policy })
    }
  }
  const failed = failedOn !== undefined && failedOn === targetOf(provider)?.id
  const remembered = list && (!isLive || failed) ? list.models : []
  if (reading && (!isLive || failed)) return { state: 'loading', models: [], complete: false, remembered }
  if (failed) return { state: 'failed', models: [], complete: false, remembered, ...(error && { error }) }
  if (!isLive) return { state: 'loading', models: [], complete: false, remembered }
  const { agent } = states[provider]
  // Another version's list does not say what this one no longer runs.
  const current = !agent || (agent.path === list.executable && agent.version === list.version)
  return {
    state: 'live',
    models: list.models,
    complete: list.complete && current,
    readAt: list.readAt,
    remembered: [],
    ...(reading && { refreshing: true }),
    ...(list.defaultModel && { defaultModel: list.defaultModel }),
    ...(list.policy && { policy: list.policy })
  }
}

function publish() {
  const next = Object.fromEntries(PROVIDER_IDS.map((id) => [id, catalogOf(id)])) as AgentCatalogs
  if (JSON.stringify(next) === JSON.stringify(catalogs)) return
  catalogs = next
  agentsHost().catalogsChanged(catalogs)
}

/** The agents were looked at: each that is ready and not the one last read is asked for its models. */
function noteStatuses(statuses: ProviderStatus[]) {
  looked = true
  const { connections } = agentsHost().settings()
  for (const status of statuses) {
    // Looked at before the connection changed: another look follows.
    if (status.connection !== activeConnection(connections, status.id).def.id) continue
    const state = states[status.id]
    state.agent = providerUsable(statuses, status.id) && status.path ? { path: status.path, version: status.version ?? '' } : undefined
    state.account = JSON.stringify(status.facts?.filter((fact) => fact.label !== 'Version') ?? [])
    stopOutdatedRead(status.id)
    const target = targetOf(status.id)
    // Not ready: asked again once it is, if nothing else changed.
    if (!target) state.asked = undefined
    else if (target.id !== state.asked?.target) void read(status.id)
  }
  publish()
}

function stopOutdatedRead(provider: ProviderId) {
  const { reading, stop, asked } = states[provider]
  if (reading && asked?.target !== targetOf(provider)?.id) stop?.abort()
}

/** Asks the agent for its models, or joins the read under way. Never rejects. */
function read(provider: ProviderId): Promise<void> {
  const state = states[provider]
  state.reading ??= ask(provider, state)
    .catch((err: unknown) => console.warn(`Could not read ${AGENT_NAMES[provider]}'s models:`, errorKind(err)))
    .finally(() => {
      state.reading = undefined
      state.refreshing = false
      publish()
    })
  return state.reading
}

/** At most this much of what an agent says when it fails: a stack trace must not fill the picker. */
const ERROR_LENGTH = 300

/** What the agent said, for the window: none for a read given up on or stopped, which it did not say. */
function agentWords(err: unknown): string | undefined {
  if (!(err instanceof Error) || err.name === 'AbortError' || err.name === 'TimeoutError') return undefined
  const words = err.message.trim()
  if (!words) return undefined
  return words.length > ERROR_LENGTH ? `${words.slice(0, ERROR_LENGTH - 1)}…` : words
}

/** An error's kind only: an agent's own message may hold an account or a key. */
const errorKind = (err: unknown) => (err instanceof Error ? ((err as NodeJS.ErrnoException).code ?? err.name) : 'unknown error')

async function ask(provider: ProviderId, state: AgentState) {
  for (;;) {
    const target = targetOf(provider)
    const probe = probes?.[provider]
    if (!target || !probe) return
    const at = Date.now()
    state.asked = { target: target.id, at }
    state.refreshing = true
    state.stop = new AbortController()
    publish()
    let answer: AgentList | undefined
    let problem: unknown
    try {
      answer = await untilAborted(probe.read(target.agent, AbortSignal.any([state.stop.signal, AbortSignal.timeout(READ_TIMEOUT_MS)])), state.stop.signal, READ_TIMEOUT_MS)
    } catch (err) {
      problem = err
    }
    // Its connection, executable or account changed meanwhile: the answer is about the old one, ask again.
    if (targetOf(provider)?.id !== target.id) continue
    if (answer?.models.length) return keep(provider, target, answer)
    state.failedOn = target.id
    // An empty answer said nothing.
    state.error = agentWords(problem)
    console.warn(`${AGENT_NAMES[provider]} did not list its models${problem ? `: ${errorKind(problem)}` : ''}`)
    return
  }
}

/** `work`, given up on when `signal` aborts or after `ms`: a probe that does not stop must not hold the next one. */
async function untilAborted<T>(work: Promise<T>, signal: AbortSignal, ms: number): Promise<T> {
  work.catch(() => {})
  let timer: NodeJS.Timeout | undefined
  let stop = () => {}
  try {
    return await Promise.race([
      work,
      new Promise<never>((_, reject) => {
        const give = (name: string) => reject(Object.assign(new Error(name), { name }))
        stop = () => give('AbortError')
        // A moment after the probe's own, which says more.
        timer = setTimeout(() => give('TimeoutError'), ms + 1000)
        signal.addEventListener('abort', stop, { once: true })
      })
    ])
  } finally {
    clearTimeout(timer)
    signal.removeEventListener('abort', stop)
  }
}

function keep(provider: ProviderId, target: Pick<Target, 'agent' | 'connection' | 'source'>, answer: AgentList) {
  const state = states[provider]
  const now = Date.now()
  const source = state.sources.get(target.connection)
  const models = markNew(answer, lists[provider][target.connection], now, source === undefined || source === target.source)
  const list: SavedList = {
    executable: target.agent.path,
    version: target.agent.version,
    readAt: now,
    complete: answer.complete,
    models,
    ...(answer.hidden && { hidden: answer.hidden }),
    ...(answer.defaultModel && { defaultModel: answer.defaultModel }),
    ...(answer.policy && { policy: answer.policy })
  }
  state.sources.set(target.connection, target.source)
  state.failedOn = undefined
  state.error = undefined
  live.add(list)
  lists = withList(lists, provider, target.connection, list)
  saveLists(agentsHost().modelsFile, lists)
}

/** Reads an agent's list again when it is stale, or whatever its age (`force`). Never rejects. */
export async function refreshCatalog(provider: ProviderId, force = false): Promise<void> {
  const state = states[provider]
  if (!probes?.[provider]) return
  // Never held up by a look when the agent is already known: the other agents' statuses can take seconds.
  if (!state.agent && (force || !looked)) await providerStatuses(force).catch(() => {})
  if (state.reading) return state.reading
  const target = targetOf(provider)
  if (!target) return
  if (!force) {
    if (state.failedOn === target.id && state.asked && Date.now() - state.asked.at < RETRY_MS) return
    const list = listOf(provider)
    if (list && live.has(list) && state.failedOn !== target.id && state.asked?.target === target.id && Date.now() - list.readAt < STALE_MS) return
  }
  return read(provider)
}

/**
 * For a chat about to start on a model no list describes while its agent's list is loading: that read, which keeps its
 * own limit (`READ_TIMEOUT_MS`). The first look at the agents (Copilot's takes seconds) holds it up `FIRST_LOOK_MS` at
 * most: an agent still not looked at then is not waited for.
 */
export async function awaitCatalog(provider: ProviderId): Promise<void> {
  if (!probes?.[provider]) return
  const state = states[provider]
  if (!state.agent && !looked) await Promise.race([providerStatuses().catch(() => {}), wait(FIRST_LOOK_MS, undefined, { ref: false })])
  if (!state.agent) return
  await refreshCatalog(provider)
}

/**
 * The agent's list when it names every model the agent runs, for a chat about to start on `model`: read again when it is
 * old, and before saying it lacks `model`. Undefined when the agent cannot say.
 */
export async function completeList(provider: ProviderId, model: string): Promise<AgentList | undefined> {
  const now = () => {
    const { state, complete } = agentCatalogs()[provider]
    return state === 'live' && complete ? listOf(provider) : undefined
  }
  // The first look at the agents can take seconds (Copilot's): a message does not wait for it.
  await Promise.race([refreshCatalog(provider), wait(FIRST_LOOK_MS, undefined, { ref: false })])
  const list = now()
  if (!list || list.hidden?.includes(model) || list.models.some((m) => m.id === model)) return list
  await refreshCatalog(provider, true)
  return now()
}

/** The connection a chat's process starts on, for `noteAgentModels`. */
export const noteConnection = (provider: ProviderId): string | undefined => (probes ? connectionFingerprint(provider) : undefined)

/**
 * Keeps the models a chat's agent offered in its config options, for an agent that cannot be asked (DeepSeek: asking
 * leaves a session in the user's history). `startedOn`: `noteConnection` when the process started.
 */
export function noteAgentModels(provider: ProviderId, options: SessionConfigOption[], modelId: (value: string) => string | undefined, startedOn: string | undefined) {
  if (!probes || probes[provider]) return
  try {
    const fingerprint = connectionFingerprint(provider)
    if (startedOn !== fingerprint) return
    const { agent, account } = states[provider]
    const answer = acpModels(options, modelId, listOf(provider)?.models)
    if (!answer) return
    keep(provider, { agent: agent ?? { path: '', version: '' }, connection: connectionKey(provider), source: JSON.stringify([fingerprint, account]) }, answer)
    publish()
  } catch (err) {
    console.warn(`Could not keep ${AGENT_NAMES[provider]}'s models:`, errorKind(err))
  }
}
