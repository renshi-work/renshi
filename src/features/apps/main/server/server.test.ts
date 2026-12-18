import { AsyncLocalStorage } from 'node:async_hooks'
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { surfaceProblems, type ApiFile } from '@renshi/app-sdk'
import v1 from '@renshi/app-sdk/api/v1.json'
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import type { AppFetchRequest, AppSource } from '../../shared'
import type { FetchScope } from './fetch'

const paths = vi.hoisted(() => ({ entry: '' }))
vi.mock('../electron', () => ({ serverHostEntry: () => paths.entry, userData: () => tmpdir() }))
const fetched = vi.hoisted(() => [] as { req: AppFetchRequest; key?: string }[])
vi.mock('./fetch', () => ({
  renshiPorts: () => [],
  appFetch: async (req: AppFetchRequest, scope?: FetchScope) => {
    // As fetch.ts does for a confined preview: this computer refused, and told.
    if (scope?.refuseLocal && new URL(req.url).hostname === '127.0.0.1') {
      scope.refuseLocal(new URL(req.url).host)
      throw Object.assign(new Error('refused'), { code: 'ERR_ACCESS_DENIED' })
    }
    fetched.push({ req, key: scope?.key?.('KEY') })
    return { status: 200, statusText: 'OK', headers: { 'content-type': 'application/json' }, body: '{}' }
  }
}))

const scripts = vi.hoisted(() => [] as string[])
vi.mock('../build/packages', async (original) => ({
  ...(await original<Record<string, unknown>>()),
  runPackageScripts: async (root: string) => void scripts.push(root)
}))

const { bundleServerHost } = await import('./host-bundle')
const { callServer, forgetRefusals, loadServer, loadedServer, pageFetchScope, previewRefusals, setServerAllowed, pushServerLists, serverSessions, setServerLists, setServerNotifications, setServerSettings, unloadServer, withFreshServer } =
  await import('./server')
const { closeAppDb, dataChanged } = await import('../data/data')

/** The child runs on the test's Node, which must be 24 and the parent's own binary (process.test.ts says why). */
const NODE = Number(process.versions.node.split('.')[0]) >= 24

const SERVER = String.raw`
const renshi = require('@renshi/server')
exports.where = () => ({ pid: process.pid, confined: !!process.permission, type: process.type ?? null, electron: (() => { try { const e = require('electron'); return e && typeof e === 'object' && 'app' in e ? 'api' : 'no api' } catch (e) { return 'no api' } })() })
exports.names = () => Object.keys(renshi)
exports.ask = async () => (await renshi.fetch('https://api.example.com/me', { headers: { Authorization: '{{KEY}}' } })).status
exports.forge = () => { process.send({ type: 'fetch', id: 1e6, req: { url: 'https://api.example.com/forged', headers: {} }, scope: 'b', holder: 'b', installationId: 'b' }); return 'sent' }
exports.notify = (bad) => { renshi.notifications.sync(bad ? 'not a list' : [{ id: 'n', title: 'Hi' }]); return 'synced' }
exports.sessions = () => renshi.sessions().map((s) => s.id)
exports.write = () => { renshi.db.exec('create table if not exists t(x)'); renshi.db.run('insert into t values (1)'); return 'written' }
exports.background = { every: '1m', run: () => { renshi.notifications.send({ id: 'b', title: 'Background' }); return 'checked' } }
`

/** A preview the agent wrote: a command (the skill's git example), its own files, the environment. */
const PREVIEW = String.raw`${SERVER}
exports.branches = () => { try { return require('node:child_process').execFileSync('git', ['--version'], { encoding: 'utf8' }).trim() } catch (e) { return e.code } }
exports.keep = (text) => { require('node:fs').writeFileSync(require('node:path').join(renshi.dataDir, 'note.txt'), text); return 'kept' }
exports.local = async () => { try { return (await renshi.fetch('http://127.0.0.1:8069/web')).status } catch (e) { return e.code } }
exports.env = () => Object.keys(process.env).filter((k) => k === 'HOME' || k === 'PATH' || k === 'SECRET_TOKEN').sort().join(',')
`

describe('the sessions a server.ts reads', () => {
  it('names the folder each works in only to an app that works in sessions', () => {
    setServerLists(() => [{ id: 's1', title: 'Checkout', project: '/shop', folder: '/copies/checkout' }], () => [])
    expect(serverSessions(false)).toEqual([{ id: 's1', title: 'Checkout', project: '/shop' }])
    expect(serverSessions(true)).toEqual([{ id: 's1', title: 'Checkout', project: '/shop', folder: '/copies/checkout' }])
    setServerLists(() => [], () => [])
  })
})

describe.skipIf(!NODE)("an app's server.ts runs in its holder's server host", { timeout: 30_000 }, () => {
  let root: string
  let dir: string
  const sources: AppSource[] = []
  const source = (installationId: string): AppSource => {
    const found: AppSource = { kind: 'installation', installationId }
    sources.push(found)
    return found
  }
  const data = (id: string) => join(root, 'data', id)
  const scope = (key: string): FetchScope => ({ key: () => key })
  const load = (from: AppSource & { kind: 'installation' }, code = SERVER) =>
    loadServer(from, data(from.installationId), { code, dir }, scope(`key of ${from.installationId}`))

  beforeAll(async () => {
    root = realpathSync(mkdtempSync(join(tmpdir(), 'renshi-server-')))
    paths.entry = join(root, 'app-server-host.cjs')
    writeFileSync(paths.entry, (await bundleServerHost(join(import.meta.dirname, 'host-entry.ts'))).code)
    dir = join(root, 'app')
    mkdirSync(dir)
    writeFileSync(join(dir, 'package.json'), '{"name":"probe"}')
  })

  afterEach(async () => {
    for (const found of sources.splice(0)) {
      await unloadServer(`installation:${(found as { installationId: string }).installationId}`)
      closeAppDb(data((found as { installationId: string }).installationId))
    }
    fetched.length = 0
  })

  afterAll(() => rmSync(root, { recursive: true, force: true }))

  it('runs outside main, without Electron, with the SDK surface v1', async () => {
    const exports = await load(source('a') as AppSource & { kind: 'installation' })
    const where = (await callServer(exports, 'where', [])) as { pid: number; type: string | null; electron: string }
    expect(where.pid).not.toBe(process.pid)
    expect(where.type).toBeNull()
    expect(where.electron).toBe('no api')
    expect(surfaceProblems('@renshi/server', (await callServer(exports, 'names', [])) as string[], v1 as ApiFile)).toEqual([])
  })

  it("fills its fetch with its own holder's keys, whatever the child names", async () => {
    const a = await load(source('a') as AppSource & { kind: 'installation' })
    const b = await load(source('b') as AppSource & { kind: 'installation' })
    expect(await callServer(a, 'ask', [])).toBe(200)
    expect(await callServer(b, 'ask', [])).toBe(200)
    expect(await callServer(a, 'forge', [])).toBe('sent')
    await vi.waitFor(() => expect(fetched).toHaveLength(3))
    expect(fetched.map((f) => [f.req.url, f.key])).toEqual([
      ['https://api.example.com/me', 'key of a'],
      ['https://api.example.com/me', 'key of b'],
      ['https://api.example.com/forged', 'key of a']
    ])
  })

  it("notifies its holder within the caller's async context, and what main refuses fails the call", async () => {
    const check = new AsyncLocalStorage<string>()
    const heard: [string | undefined, string, unknown][] = []
    setServerNotifications((from) => ({
      sync: (list) => {
        if (!Array.isArray(list)) throw new Error('notifications.sync takes the list of notifications.')
        heard.push([from?.kind === 'installation' ? from.installationId : undefined, check.getStore() ?? 'none', list])
      },
      send: (one) => heard.push([from?.kind === 'installation' ? from.installationId : undefined, check.getStore() ?? 'none', one])
    }))
    const exports = await load(source('a') as AppSource & { kind: 'installation' })
    expect(await check.run('the check', () => callServer(exports, 'notify', [false]))).toBe('synced')
    expect(await check.run('background', () => (exports.background as { run: () => Promise<unknown> }).run())).toBe('checked')
    expect(heard).toEqual([
      ['a', 'the check', [{ id: 'n', title: 'Hi' }]],
      ['a', 'background', { id: 'b', title: 'Background' }]
    ])
    await expect(callServer(exports, 'notify', [true])).rejects.toThrow('notifications.sync takes the list of notifications.')
  })

  it('reads the sessions as they are at each call', async () => {
    let sessions = [{ id: 's1', title: 'One', project: '/p' }]
    setServerLists(() => sessions, () => [])
    const exports = await load(source('a') as AppSource & { kind: 'installation' })
    expect(await callServer(exports, 'sessions', [])).toEqual(['s1'])
    sessions = [...sessions, { id: 's2', title: 'Two', project: '/p' }]
    expect(await callServer(exports, 'sessions', [])).toEqual(['s1', 's2'])
  })

  it('reads the settings Renshi draws for its app, and a change while it runs', async () => {
    const from = source('a') as AppSource & { kind: 'installation' }
    writeFileSync(join(dir, 'package.json'), JSON.stringify({ name: 'probe', renshi: { name: 'Probe', settings: [{ id: 'line', label: 'Line', type: 'text', per: 'project' }] } }))
    let line = 'one'
    setServerSettings((of) => (of === from || (of.kind === 'installation' && of.installationId === 'a') ? { projects: { '/p': { line } } } : undefined))
    try {
      const exports = await load(from, `${SERVER}
exports.line = (project) => renshi.setting('line', project) ?? null
exports.changed = async () => { for (let n = 0; n < 200 && renshi.setting('line', '/p') === 'one'; n++) await new Promise((r) => setTimeout(r, 20)); return renshi.setting('line', '/p') }`)
      expect(await callServer(exports, 'line', ['/p'])).toBe('one')
      expect(await callServer(exports, 'line', [])).toBeNull()
      const waiting = callServer(exports, 'changed', [])
      line = 'two'
      pushServerLists()
      expect(await waiting).toBe('two')
    } finally {
      setServerSettings(() => undefined)
      writeFileSync(join(dir, 'package.json'), '{"name":"probe"}')
    }
  })

  it("tells main's view of the database what the child wrote", async () => {
    const from = source('a') as AppSource & { kind: 'installation' }
    const exports = await load(from)
    expect(await callServer(exports, 'write', [])).toBe('written')
    expect(dataChanged(data('a'))).toBe(true)
    expect(dataChanged(data('a'))).toBe(false)
    expect(await callServer(exports, 'write', [])).toBe('written')
    expect(dataChanged(data('a'))).toBe(true)
  })

  it('keeps one child per code, replaces it on new code, and stops it on unload before the database goes', async () => {
    const from = source('a') as AppSource & { kind: 'installation' }
    const first = await load(from)
    expect(await load(from)).toBe(first)
    const pid = ((await callServer(first, 'where', [])) as { pid: number }).pid
    const next = await load(from, `${SERVER}\nexports.extra = () => 'new'`)
    expect(next).not.toBe(first)
    expect(await callServer(next, 'extra', [])).toBe('new')
    expect(((await callServer(next, 'where', [])) as { pid: number }).pid).not.toBe(pid)
    expect(() => process.kill(pid, 0)).toThrow()
    const running = ((await callServer(next, 'where', [])) as { pid: number }).pid
    await unloadServer('installation:a')
    expect(loadedServer('installation:a')).toBeUndefined()
    expect(() => process.kill(running, 0)).toThrow()
    // Nothing holds the file any more: it can be replaced.
    rmSync(join(data('a'), 'data.sqlite'), { force: true })
    new DatabaseSync(join(data('a'), 'data.sqlite')).close()
  })

  it('does not keep a server.ts that throws on load, and says where it threw', async () => {
    const from = source('a') as AppSource & { kind: 'installation' }
    const failed = load(from, "throw new TypeError('boom at load')")
    await expect(failed).rejects.toThrow('boom at load')
    await expect(failed).rejects.toMatchObject({ name: 'TypeError', stack: expect.stringContaining('boom at load') })
    expect(loadedServer('installation:a')).toBeUndefined()
  })

  it("runs a key's check or Install's last look in a throwaway child, gone once it answers, its fetch with the scope given", async () => {
    const scratch = data('check')
    let pid = 0
    const answer = await withFreshServer(scratch, { code: SERVER, dir }, scope('key of the check'), async (exports) => {
      const where = (await callServer(exports, 'where', [])) as { pid: number; type: string | null; electron: string }
      pid = where.pid
      expect(where.type).toBeNull()
      expect(where.electron).toBe('no api')
      return callServer(exports, 'ask', [])
    })
    expect(answer).toBe(200)
    expect(pid).not.toBe(process.pid)
    expect(() => process.kill(pid, 0)).toThrow()
    expect(fetched.map((f) => f.key)).toEqual(['key of the check'])
    expect(loadedServer('installation:check')).toBeUndefined()
  })

  it("says what a throwaway child's server.ts lacks, the child gone", async () => {
    const failed = withFreshServer(data('check'), { code: "require('./missing-file')", dir }, undefined, async () => 'loaded')
    await expect(failed).rejects.toMatchObject({ code: 'MODULE_NOT_FOUND' })
  })

  it("runs a preview's server.ts confined, whatever its files say, keeps what that refused, and runs it with all of Node once allowed", async () => {
    const allowed = new Set<string>()
    setServerAllowed((source) => allowed.has(source.kind === 'artifact' ? source.artifactId : source.installationId))
    const marked = join(root, 'marked-preview')
    mkdirSync(marked, { recursive: true })
    writeFileSync(join(marked, 'package.json'), JSON.stringify({ name: 'marked', renshi: { name: 'Marked', system: true } }))
    const preview = { kind: 'artifact' as const, sessionId: 's', artifactId: 'p' }
    process.env.SECRET_TOKEN = 'x'
    try {
      const confined = await loadServer(preview, data('p'), { code: PREVIEW, dir: marked })
      expect(await callServer(confined, 'branches', [])).toBe('ERR_ACCESS_DENIED')
      // What an app that only keeps its own files and data does is not asked about.
      expect(await callServer(confined, 'keep', ['hello'])).toBe('kept')
      expect(await callServer(confined, 'env', [])).toBe('HOME,PATH')
      expect(previewRefusals(preview)).toEqual([{ power: 'commands', detail: 'git --version' }])
      // A key check on its code runs as confined.
      expect(await withFreshServer(data('p-check'), { code: PREVIEW, dir: marked }, undefined, (exports) => callServer(exports, 'branches', []), preview)).toBe('ERR_ACCESS_DENIED')

      allowed.add('p')
      forgetRefusals(preview)
      const system = await loadServer(preview, data('p'), { code: PREVIEW, dir: marked })
      expect(system).not.toBe(confined)
      expect(await callServer(system, 'branches', [])).toMatch(/^git version/)
      expect(await callServer(system, 'env', [])).toBe('HOME,PATH,SECRET_TOKEN')
      expect(previewRefusals(preview)).toEqual([])
      expect(await withFreshServer(data('p-check'), { code: PREVIEW, dir: marked }, undefined, (exports) => callServer(exports, 'branches', []), preview)).toMatch(/^git version/)
      // An installation carrying the Allow (`AppInstallation.system`) runs with all of Node, even what its code hides.
      const HIDDEN = `${SERVER}\nexports.hidden = () => { try { return process.getBuiltinModule('child_' + 'process').execFileSync('git', ['--version'], { encoding: 'utf8' }).trim() } catch (e) { return e.code } }`
      const carried = source('carried') as AppSource & { kind: 'installation' }
      expect(await callServer(await load(carried, HIDDEN), 'hidden', [])).toBe('ERR_ACCESS_DENIED')
      allowed.add('carried')
      await unloadServer('installation:carried')
      expect(await callServer(await load(carried, HIDDEN), 'hidden', [])).toMatch(/^git version/)
    } finally {
      delete process.env.SECRET_TOKEN
      setServerAllowed(() => false)
      await unloadServer('artifact:s:p')
      closeAppDb(data('p'))
    }
  })

  it("refuses a confined preview's fetch to this computer or its network, kept for check_app's question; not once allowed, nor an installation's", async () => {
    const allowed = new Set<string>()
    setServerAllowed((found) => allowed.has(found.kind === 'artifact' ? found.artifactId : found.installationId))
    const preview = { kind: 'artifact' as const, sessionId: 's', artifactId: 'near' }
    try {
      const confined = await loadServer(preview, data('near'), { code: PREVIEW, dir })
      expect(await callServer(confined, 'local', [])).toBe('ERR_ACCESS_DENIED')
      expect(previewRefusals(preview)).toEqual([{ power: 'network', detail: '127.0.0.1:8069' }])
      allowed.add('near')
      forgetRefusals(preview)
      expect(await callServer(await loadServer(preview, data('near'), { code: PREVIEW, dir }), 'local', [])).toBe(200)
      expect(await callServer(await load(source('near-installed') as AppSource & { kind: 'installation' }, PREVIEW), 'local', [])).toBe(200)
      // Installed from a preview the user did not allow: as its preview, not told (there is no question to ask).
      const capped = join(root, 'near-capped')
      mkdirSync(capped, { recursive: true })
      writeFileSync(join(capped, 'package.json'), JSON.stringify({ name: 'near', renshi: { name: 'Near', system: false } }))
      const installed = source('near-capped') as AppSource & { kind: 'installation' }
      expect(await callServer(await loadServer(installed, data('near-capped'), { code: PREVIEW, dir: capped }), 'local', [])).toBe('ERR_ACCESS_DENIED')
    } finally {
      setServerAllowed(() => false)
      await unloadServer('artifact:s:near')
      closeAppDb(data('near'))
    }
  })

  it('runs an app installed from a preview the user did not allow as the preview ran, whatever its code names or its installation says', async () => {
    const allowed = new Set<string>(['capped'])
    setServerAllowed((found) => allowed.has(found.kind === 'artifact' ? found.artifactId : found.installationId))
    const capped = join(root, 'capped')
    const packages = join(root, 'capped-packages')
    mkdirSync(join(packages, 'node_modules'), { recursive: true })
    writeFileSync(join(packages, 'package.json'), '{"name":"packages"}')
    mkdirSync(capped, { recursive: true })
    const mark = (system: boolean) => writeFileSync(join(capped, 'package.json'), JSON.stringify({ name: 'capped', renshi: { name: 'Capped', system } }))
    const built = { code: PREVIEW, dir: capped, packages: { manifest: join(packages, 'package.json'), modules: join(packages, 'node_modules') } }
    const installed = source('capped') as AppSource & { kind: 'installation' }
    mark(false)
    process.env.SECRET_TOKEN = 'x'
    scripts.length = 0
    try {
      const confined = await loadServer(installed, data('capped'), built)
      expect(await callServer(confined, 'branches', [])).toBe('ERR_ACCESS_DENIED')
      expect(await callServer(confined, 'keep', ['hello'])).toBe('kept')
      expect(await callServer(confined, 'env', [])).toBe('HOME,PATH')
      // Its key checks and Install's last look too, whoever asks.
      expect(await withFreshServer(data('capped-check'), built, undefined, (exports) => callServer(exports, 'branches', []))).toBe('ERR_ACCESS_DENIED')
      expect(await withFreshServer(data('capped-check'), built, undefined, (exports) => callServer(exports, 'branches', []), installed)).toBe('ERR_ACCESS_DENIED')
      expect(scripts).toEqual([])
      // The preview's Allow, carried by Install (`renshi.system`).
      mark(true)
      await unloadServer('installation:capped')
      const system = await loadServer(installed, data('capped'), built)
      expect(await callServer(system, 'branches', [])).toMatch(/^git version/)
      expect(scripts).toEqual([packages])
    } finally {
      delete process.env.SECRET_TOKEN
      setServerAllowed(() => false)
    }
  })

  it('runs an installation in the tier its code needs, raised by renshi.system; a check goes by the code', async () => {
    const tierOf = async (exports: Record<string, unknown>) => ((await callServer(exports, 'where', [])) as { confined: boolean }).confined
    const plain = await load(source('plain') as AppSource & { kind: 'installation' })
    expect(await tierOf(plain)).toBe(true)
    const naming = await load(source('git') as AppSource & { kind: 'installation' }, `${SERVER}\nexports.git = () => require('node:child_process')`)
    expect(await tierOf(naming)).toBe(false)
    const marked = join(root, 'marked')
    mkdirSync(marked, { recursive: true })
    writeFileSync(join(marked, 'package.json'), JSON.stringify({ name: 'marked', renshi: { name: 'Marked', system: true } }))
    const allowed = source('marked') as AppSource & { kind: 'installation' }
    expect(await tierOf(await loadServer(allowed, data('marked'), { code: SERVER, dir: marked }))).toBe(false)
    expect(await withFreshServer(data('fresh'), { code: SERVER, dir: marked }, undefined, tierOf)).toBe(true)
  })
})

describe("an app page's requests through main", () => {
  it("refuse this computer and its network for a preview the user did not allow, told for check_app's question; not once allowed, nor an installation's", () => {
    const allowed = new Set<string>()
    setServerAllowed((found) => allowed.has(found.kind === 'artifact' ? found.artifactId : found.installationId))
    const preview: AppSource = { kind: 'artifact', sessionId: 's', artifactId: 'page' }
    const keys: FetchScope = { key: () => 'k' }
    try {
      const confined = pageFetchScope(preview, keys)
      expect(confined?.key?.('X')).toBe('k')
      expect(confined?.refuseLocal).toBeTypeOf('function')
      confined!.refuseLocal!('localhost:5432')
      expect(previewRefusals(preview)).toEqual([{ power: 'network', detail: 'localhost:5432' }])
      allowed.add('page')
      expect(pageFetchScope(preview, keys)).toBe(keys)
      expect(pageFetchScope({ kind: 'installation', installationId: 'i' }, keys)).toBe(keys)
    } finally {
      setServerAllowed(() => false)
      forgetRefusals(preview)
    }
  })
})
