import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { SessionConfigOption } from '@agentclientprotocol/sdk'
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_CONNECTIONS, type AgentCatalog, type AgentCatalogs, type AgentSettings, type CatalogModel, type ProviderStatus } from '../shared'
import type { InstalledAgent } from './catalog'
import type { AgentList } from './catalog/lists'
import { configureAgents, type AgentsHost } from './host'

// No agent is looked at: the tests say what the statuses are.
let statuses: ProviderStatus[] = []
let listener: (statuses: ProviderStatus[]) => void = () => {}
const providerStatuses = vi.fn(async () => {
  listener(statuses)
  return statuses
})
// `node:timers/promises` is out of the fake timers' reach: the same wait on the global timer, which they drive.
vi.mock('node:timers/promises', () => ({ setTimeout: (ms: number, value?: unknown) => new Promise((done) => setTimeout(() => done(value), ms)) }))
vi.mock('./status', () => ({ providerStatuses, onProviderStatuses: (l: typeof listener) => (listener = l) }))

const { agentCatalogs, awaitCatalog, completeList, noCatalogs, noteAgentModels, noteConnection, refreshCatalog, startAgentCatalogs } = await import('./catalog')

const root = mkdtempSync(join(tmpdir(), 'renshi-catalog-test-'))
afterAll(() => rmSync(root, { recursive: true, force: true }))

const model = (id: string): CatalogModel => ({ id, label: id, efforts: ['low'], fast: false, auto: false })
const answer = (...ids: string[]): AgentList => ({ models: ids.map(model), complete: true })
const status = (has: Partial<ProviderStatus> = {}): ProviderStatus => ({ id: 'codex', installed: true, loggedIn: true, path: '/bin/codex', version: '1', detail: '', connection: 'account', secrets: [], ...has })
const tick = () => new Promise((done) => setTimeout(done, 0))
const LOADING: AgentCatalog = { state: 'loading', models: [], complete: false, remembered: [] }

let modelsFile: string
let secrets: Record<string, string>
let settings: AgentSettings & { executables: object }
let settingsChanged: () => void
let changes: AgentCatalogs[]
let asks: boolean
/** One entry per read: answer it with `done` or `fail`. */
let reads: Array<{ agent: InstalledAgent; signal: AbortSignal; done(list?: AgentList): void; fail(err: Error): void }>

function launch() {
  changes = []
  startAgentCatalogs({
    claude: null,
    codex: { asks: () => asks, read: (agent, signal) => new Promise((done, fail) => reads.push({ agent, signal, done, fail })) },
    copilot: null,
    deepseek: null
  })
}

const look = (has?: Partial<ProviderStatus>) => {
  statuses = [status(has)]
  listener(statuses)
}
/** The agent is found ready, and answers. */
async function readOnce(list: AgentList) {
  look()
  reads[reads.length - 1].done(list)
  await tick()
}
const codex = () => agentCatalogs().codex
const ids = () => codex().models.map((m) => m.id)

beforeEach(() => {
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  modelsFile = join(mkdtempSync(join(root, 'case-')), 'agent-models.json')
  secrets = {}
  asks = true
  reads = []
  statuses = []
  providerStatuses.mockClear()
  settings = { defaultProvider: 'codex', agents: {} as AgentSettings['agents'], loadout: [], connections: structuredClone(DEFAULT_CONNECTIONS), executables: {} }
  configureAgents({
    settings: () => settings,
    onSettingsChange: (l: (s: typeof settings) => void) => (settingsChanged = () => l(settings)),
    secrets: { get: (id: string) => secrets[id], set: () => {}, ids: () => Object.keys(secrets), unreadable: () => [] },
    keysFolder: join(root, 'keys'),
    modelsFile,
    catalogsChanged: (catalogs: AgentCatalogs) => changes.push(catalogs)
  } as unknown as AgentsHost)
  launch()
})
afterEach(() => void vi.useRealTimers())

describe('the agents’ model lists', () => {
  it('are loading until the agent answered, and say each step once', async () => {
    expect(codex()).toEqual(noCatalogs().codex)
    await readOnce({ ...answer('a'), defaultModel: 'a' })
    expect(codex()).toMatchObject({ state: 'live', complete: true, models: [model('a')], defaultModel: 'a', remembered: [] })
    look()
    expect(changes.map((c) => c.codex.state)).toEqual(['loading', 'live'])
    expect(reads).toHaveLength(1)
  })

  it('never offer the last launch’s list: it only names the models in use while the agent is read again', async () => {
    await readOnce(answer('a'))
    launch()
    expect(codex()).toEqual({ ...LOADING, remembered: [model('a')] })
    look()
    expect(codex()).toEqual({ ...LOADING, remembered: [model('a')] })
    reads[1].done(answer('a', 'b'))
    await tick()
    expect(codex()).toMatchObject({ state: 'live', remembered: [] })
    expect(codex().models.map((m) => [m.id, m.newSince !== undefined])).toEqual([['a', false], ['b', true]])
  })

  it('keep a live list on screen while it is read again', async () => {
    await readOnce(answer('a'))
    void refreshCatalog('codex', true)
    await tick()
    expect(codex()).toMatchObject({ state: 'live', refreshing: true, models: [model('a')] })
  })

  it('only ask an agent that can run', () => {
    look({ installed: false })
    look({ loggedIn: false })
    look({ outdated: 'agent' })
    expect(codex()).toEqual(LOADING)
    asks = false
    look()
    expect(reads).toHaveLength(0)
    // On another service: the connection's own list is all there is.
    expect(codex()).toEqual({ ...LOADING, state: 'live' })
  })

  it('fail in the agent’s words, kept out of the logs, and replace a list on screen', async () => {
    look()
    reads[0].fail(new Error('secret sk-123'))
    await tick()
    expect(codex()).toEqual({ ...LOADING, state: 'failed', error: 'secret sk-123' })
    expect(vi.mocked(console.warn).mock.calls.flat().join(' ')).not.toContain('sk-123')
    for (const nothing of [undefined, { models: [], complete: true }]) {
      void refreshCatalog('codex', true)
      await tick()
      // Read again after a failure: loading.
      expect(codex().state).toBe('loading')
      reads[reads.length - 1].done(answer('a'))
      await tick()
      expect(codex()).toMatchObject({ state: 'live', models: [model('a')] })
      expect(codex().error).toBeUndefined()
      void refreshCatalog('codex', true)
      await tick()
      reads[reads.length - 1].done(nothing)
      await tick()
      // Said nothing: no words; the list it had only names the models in use.
      expect(codex()).toEqual({ ...LOADING, state: 'failed', remembered: [model('a')] })
    }
  })

  it('keep at most 300 characters of what the agent said', async () => {
    look()
    reads[0].fail(new Error('x'.repeat(1000)))
    await tick()
    expect(codex().error).toHaveLength(300)
  })

  it('give up on a read that never ends, with nothing the agent said', async () => {
    vi.useFakeTimers()
    look()
    await vi.advanceTimersByTimeAsync(31_500)
    expect(codex()).toEqual({ ...LOADING, state: 'failed' })
  })

  it('are read again when the version, the executable or the account changes, or after a sign-in', async () => {
    await readOnce(answer('a'))
    for (const has of [{ version: '2' }, { path: '/opt/codex' }, { facts: [{ label: 'Account', value: 'other' }] }]) {
      const before = reads.length
      look(has)
      // The list of another install says nothing of what this one no longer runs.
      if (!has.facts) expect(codex().complete).toBe(false)
      expect(reads).toHaveLength(before + 1)
      reads[before].done(answer('a'))
      await tick()
    }
    const before = reads.length
    look({ loggedIn: false })
    look({ facts: [{ label: 'Account', value: 'other' }] })
    expect(reads).toHaveLength(before + 1)
  })

  it('say a model is new when an update brought it, not when another account has it', async () => {
    const isNew = () => codex().models.filter((m) => m.newSince).map((m) => m.id)
    await readOnce(answer('a'))
    look({ version: '2' })
    reads[1].done(answer('a', 'b'))
    await tick()
    expect(isNew()).toEqual(['b'])
    look({ version: '2', facts: [{ label: 'Account', value: 'other' }] })
    reads[2].done(answer('a', 'b', 'c'))
    await tick()
    expect(isNew()).toEqual(['b'])
  })
})

describe('a connection that changes', () => {
  const useKey = (key: string) => {
    secrets = { 'codex:api-key:apiKey': key }
    settings.connections.codex = { method: 'api-key', values: {}, models: {} }
    settingsChanged()
  }

  it('drops the answer under way and asks again', async () => {
    look()
    useKey('k1')
    expect(reads[0].signal.aborted).toBe(true)
    await tick()
    expect(reads).toHaveLength(2)
    reads[0].done(answer('old'))
    reads[1].done(answer('new'))
    await tick()
    expect(ids()).toEqual(['new'])
  })

  it('shows each connection its own list, and tells another key from the last one', async () => {
    await readOnce(answer('a'))
    useKey('k1')
    expect(codex()).toEqual(LOADING)
    look({ connection: 'api-key' })
    reads[1].done(answer('b'))
    await tick()
    expect(ids()).toEqual(['b'])
    secrets['codex:api-key:apiKey'] = 'k2'
    look({ connection: 'api-key' })
    expect(reads).toHaveLength(3)
    settings.connections.codex = structuredClone(DEFAULT_CONNECTIONS.codex)
    settingsChanged()
    // Read in this run: shown again.
    expect(ids()).toEqual(['a'])
  })

  it('ignores a status of the connection before', () => {
    useKey('k1')
    look({ connection: 'account' })
    expect(reads).toHaveLength(0)
  })

  it('writes no key, nor a digest only the key decides', async () => {
    useKey('k1')
    look({ connection: 'api-key' })
    reads[0].done(answer('a'))
    await tick()
    const first = Object.keys((JSON.parse(readFileSync(modelsFile, 'utf8')) as { agents: { codex: object } }).agents.codex)
    secrets['codex:api-key:apiKey'] = 'k2'
    look({ connection: 'api-key' })
    reads[1].done(answer('a'))
    await tick()
    const saved = readFileSync(modelsFile, 'utf8')
    expect(Object.keys((JSON.parse(saved) as { agents: { codex: object } }).agents.codex)).toEqual(first)
    expect(saved).not.toMatch(/k1|k2/)
  })
})

describe('refreshCatalog', () => {
  it('reads a list over an hour old, or any when forced, and joins the read under way', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    await readOnce(answer('a'))
    await refreshCatalog('codex')
    expect(reads).toHaveLength(1)
    const forced = [refreshCatalog('codex', true), refreshCatalog('codex', true)]
    await tick()
    expect(reads).toHaveLength(2)
    reads[1].done(answer('a'))
    await Promise.all(forced)
    vi.setSystemTime(Date.now() + 61 * 60_000)
    const stale = refreshCatalog('codex')
    await tick()
    expect(reads).toHaveLength(3)
    reads[2].done(answer('a'))
    await stale
  })

  it('does not insist right after a failure, unless forced', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    look()
    reads[0].done(undefined)
    await tick()
    await refreshCatalog('codex')
    expect(reads).toHaveLength(1)
    vi.setSystemTime(Date.now() + 61_000)
    void refreshCatalog('codex')
    await tick()
    expect(reads).toHaveLength(2)
  })

  it('looks at the agents first when they were not', async () => {
    statuses = [status()]
    const done = refreshCatalog('codex')
    await tick()
    expect(providerStatuses).toHaveBeenCalledTimes(1)
    reads[0].done(answer('a'))
    await done
    expect(ids()).toEqual(['a'])
    await refreshCatalog('deepseek', true)
    expect(reads).toHaveLength(1)
  })
})

describe('awaitCatalog', () => {
  /** Whether `promise` has settled by now. */
  const settled = async (promise: Promise<unknown>) => {
    let done = false
    void promise.then(() => (done = true))
    await vi.advanceTimersByTimeAsync(0)
    return done
  }

  it('waits for the first look at the agents 3 s at most, then for nothing', async () => {
    vi.useFakeTimers()
    providerStatuses.mockImplementationOnce(() => new Promise(() => {}))
    const waiting = awaitCatalog('codex')
    await vi.advanceTimersByTimeAsync(2_999)
    expect(await settled(waiting)).toBe(false)
    await vi.advanceTimersByTimeAsync(1)
    expect(await settled(waiting)).toBe(true)
    expect(reads).toHaveLength(0)
    expect(codex().state).toBe('loading')
  })

  it('waits for the read a first look in time starts, to its end', async () => {
    vi.useFakeTimers()
    providerStatuses.mockImplementationOnce(
      () =>
        new Promise((done) =>
          setTimeout(() => {
            look()
            done(statuses)
          }, 1_000)
        )
    )
    const waiting = awaitCatalog('codex')
    await vi.advanceTimersByTimeAsync(5_000)
    expect(reads).toHaveLength(1)
    expect(await settled(waiting)).toBe(false)
    reads[0].done(answer('a'))
    expect(await settled(waiting)).toBe(true)
    expect(ids()).toEqual(['a'])
  })

  it('joins a read already under way, with no new look or read', async () => {
    vi.useFakeTimers()
    look()
    expect(reads).toHaveLength(1)
    const waiting = awaitCatalog('codex')
    expect(await settled(waiting)).toBe(false)
    expect(providerStatuses).not.toHaveBeenCalled()
    reads[0].done(answer('a'))
    expect(await settled(waiting)).toBe(true)
    expect(reads).toHaveLength(1)
    expect(ids()).toEqual(['a'])
  })
})

describe('completeList', () => {
  it('asks again before saying the agent lacks a model', async () => {
    await readOnce({ ...answer('a'), hidden: ['h'] })
    expect((await completeList('codex', 'a'))?.models).toEqual([model('a')])
    expect((await completeList('codex', 'h'))?.hidden).toEqual(['h'])
    expect(reads).toHaveLength(1)
    const list = completeList('codex', 'b')
    await tick()
    reads[1].done(answer('a', 'b'))
    expect((await list)?.models.map((m) => m.id)).toEqual(['a', 'b'])
  })

  it('says nothing when the agent could not', async () => {
    await readOnce(answer('a'))
    const list = completeList('codex', 'b')
    await tick()
    reads[1].done(undefined)
    expect(await list).toBeUndefined()
  })
})

describe('noteAgentModels', () => {
  const options = [{ id: 'm', name: 'Model', category: 'model', type: 'select', currentValue: 'a', options: [{ value: 'a', name: 'A' }, { value: 'b', name: 'B' }] }] as SessionConfigOption[]

  const EMPTY: AgentCatalog = { ...LOADING, state: 'live' }
  const deepseek = () => agentCatalogs().deepseek

  it('keeps what a chat’s agent offered, on the connection it started on', () => {
    expect(deepseek()).toEqual(EMPTY)
    noteAgentModels('deepseek', options, (v) => v, 'another connection')
    expect(deepseek()).toEqual(EMPTY)
    noteAgentModels('deepseek', options, (v) => v, noteConnection('deepseek'))
    expect(agentCatalogs().deepseek).toMatchObject({ state: 'live', complete: true, models: [{ id: 'a' }, { id: 'b' }], defaultModel: 'a' })
    expect(existsSync(modelsFile)).toBe(true)
  })

  it('offers the connection’s last list from an earlier launch, never saying a model is gone, until a chat tells', () => {
    noteAgentModels('deepseek', options, (v) => v, noteConnection('deepseek'))
    launch()
    expect(deepseek()).toMatchObject({ state: 'live', complete: false, models: [{ id: 'a' }, { id: 'b' }], remembered: [] })
    expect(deepseek().defaultModel).toBeUndefined()
    expect(deepseek().readAt).toBeTypeOf('number')
    const fewer = [{ ...options[0], currentValue: 'b', options: [{ value: 'b', name: 'B' }, { value: 'c', name: 'C' }] }] as SessionConfigOption[]
    noteAgentModels('deepseek', fewer, (v) => v, noteConnection('deepseek'))
    expect(deepseek()).toMatchObject({ state: 'live', complete: true, models: [{ id: 'b' }, { id: 'c' }], defaultModel: 'b' })
  })

  it('offers no other connection’s list, and an empty one with nothing saved', () => {
    noteAgentModels('deepseek', options, (v) => v, noteConnection('deepseek'))
    settings.connections.deepseek = { ...settings.connections.deepseek, method: 'api-key' }
    launch()
    expect(deepseek()).toEqual(EMPTY)
  })

  it('leaves an agent that is asked alone', () => {
    noteAgentModels('codex', options, (v) => v, noteConnection('codex'))
    expect(codex()).toEqual(LOADING)
  })
})
