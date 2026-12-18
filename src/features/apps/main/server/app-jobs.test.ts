import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { LostJob } from '@renshi/app-sdk/server'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { SessionJobs, type JobAsk } from '../../../../main/jobs/session-jobs'
import { FolderMarks } from '../../../../main/platform/folder-marks'
import type { AppAction, AppSource, AppsSettingsPart } from '../../shared'

const paths = vi.hoisted(() => ({ root: '' }))
vi.mock('../electron', () => ({
  serverHostEntry: () => `${paths.root}/app-server-host.cjs`,
  userData: () => `${paths.root}/data`,
  includedAppsDir: () => `${paths.root}/apps`
}))

const { bundleServerHost } = await import('./host-bundle')
const { configureApps } = await import('../host')
const { allowPreview, callAppServer, previewNeeds, stopAppServer, tellAppsSessionDeleted, uninstallApp } = await import('../apps')
const { agentCall } = await import('./app-jobs')
const { appJobsEnded } = await import('./server')
const { callFromPage, pageClosed } = await import('../page-calls')
const { closeAppDb } = await import('../data/data')

/** The child runs on the test's Node, which must be 24 and the parent's own binary (process.test.ts says why). */
const NODE = Number(process.versions.node.split('.')[0]) >= 24

/** A small Testing: it runs a Node script in the session, keeps what came of it, and shows it. */
const SERVER = String.raw`
import { readFileSync, symlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { dataDir, db } from '@renshi/server'
db.exec('CREATE TABLE IF NOT EXISTS runs (id TEXT PRIMARY KEY, state TEXT)')
const jobs = new Map()
const save = (id, state) => db.run('INSERT INTO runs VALUES (?, ?) ON CONFLICT DO UPDATE SET state = excluded.state', [id, JSON.stringify(state)])
export async function start(code, more, { session }) {
  const mark = await session.mark()
  const log = join(session.filesDir, 'out.log')
  const job = await session.run({ command: 'node', args: ['-e', code], title: 'Run the probe', key: 'run', log, ...more })
  jobs.set(job.id, job)
  save(job.id, 'running')
  void job.done.then(async (end) => save(job.id, { end, out: readFileSync(log, 'utf8'), changed: await session.changedSince(mark).catch(() => undefined) }))
  return job.id
}
export const runs = () => Object.fromEntries(db.query('SELECT * FROM runs').map((r) => [r.id, JSON.parse(r.state)]))
export const stop = (id) => jobs.get(id).stop()
export const about = (filter, context) => ({ filter, caller: context.caller, session: context.session, aborted: context.signal.aborted })
export const variables = (environment, { session }) => session.variables(environment)
export const oldTestBatches = (output, { session }) => session.oldTestBatches(output)
export const inDataDir = (_, { session }) => session.run({ command: 'node', args: ['-e', ''], log: join(dataDir, 'logs', 'a.log') }).then((job) => job.done)
export const wait = (_, { signal }) => new Promise((done) => signal.addEventListener('abort', () => { save('wait', 'aborted'); done('aborted') }))
export const never = () => new Promise(() => {})
export const loop = () => { for (;;) {} }
export const die = () => process.exit(1)
export const pid = () => process.pid
export const given = (...args) => args
export const command = () => { try { process.getBuiltinModule(['child', 'process'].join('_')).execFileSync('echo', ['hi']); return 'ran' } catch (e) { return e.code } }
export const onJobsLost = (lost) => { for (const job of lost) save(job.id, { lost: job }) }
export const onSessionDeleted = (id) => save('deleted', id)
export const write = (path, { session }) => { writeFileSync(join(session.filesDir, path), 'kept'); return 'written' }
export const writeIn = (path) => { try { writeFileSync(path, 'x'); return 'written' } catch (e) { return e.code } }
export const link = (_, { session }) => { try { symlinkSync('/', join(session.filesDir, 'root')); return 'linked' } catch (e) { return e.code } }
`

const IDLE = 'setInterval(() => {}, 1000)'

describe.skipIf(!NODE)('an app and its jobs in sessions', { timeout: 40_000 }, () => {
  const app = { kind: 'installation', installationId: 'probe-1' } as const
  const preview = { kind: 'artifact', sessionId: 's1', artifactId: 'a1' } as const
  let settings: AppsSettingsPart
  let sessions: Map<string, { folder: string; jobs: SessionJobs }>
  let changes: string[]
  const folder = (id: string) => join(paths.root, 'sessions', id)
  const files = (id: string) => join(paths.root, 'files', id)
  /** The link server.ts gets as \`filesDir\`, and the folder it leads to. */
  const linked = (id: string) => join(paths.root, 'data', 'app-data', '.sessions', 'probe-1', id)
  const appFiles = (id: string) => join(files(id), 'apps', 'probe-1')
  const appDir = () => join(paths.root, 'apps', 'vqa', 'probe')
  const manifest = (more: object) => writeFileSync(join(appDir(), 'package.json'), JSON.stringify({ name: 'probe', renshi: { name: 'Probe', ...more } }))

  const from = (session = 's1') => ({ caller: { kind: 'page' } as const, session })
  const call = (name: string, args: unknown[] = [null], session?: string, source: AppSource = app) => callAppServer(source, name, args, from(session)) as Promise<never>
  const start = (code: string, more = {}, session?: string) => call('start', [code, more], session) as Promise<string>
  type Run = { end?: object; out?: string; changed?: { path: string; status: string }[]; lost?: LostJob } | 'running'
  const runs = () => call('runs', []) as Promise<Record<string, Run>>
  const ended = async (id: string) => {
    let run: Run = 'running'
    await vi.waitFor(async () => expect((run = (await runs())[id])).not.toBe('running'), 10_000)
    return run as Exclude<Run, 'running'>
  }

  function open(id: string) {
    const cwd = folder(id)
    mkdirSync(cwd, { recursive: true })
    execFileSync('git', ['init', '-q', '-b', 'main', cwd])
    writeFileSync(join(cwd, '.gitignore'), 'out\n')
    const jobs = new SessionJobs({
      cwd: () => cwd,
      environment: () => 'local',
      environmentName: (env) => ({ local: 'Local', staging: 'Staging' })[env],
      env: (env) => ({ PATH: process.env.PATH ?? '', SITE: `secret of ${env}`, ELECTRON_RUN_AS_NODE: '1' }),
      variables: (env) => [{ name: 'SITE', set: true }, { name: 'TOKEN', set: env === 'staging' }]
    })
    const found = { folder: cwd, jobs }
    sessions.set(id, found)
    return found
  }

  beforeAll(async () => {
    paths.root = realpathSync(mkdtempSync(join(tmpdir(), 'renshi-app-jobs-')))
    writeFileSync(join(paths.root, 'app-server-host.cjs'), (await bundleServerHost(join(import.meta.dirname, 'host-entry.ts'))).code)
    mkdirSync(appDir(), { recursive: true })
    writeFileSync(join(appDir(), 'server.ts'), SERVER)
    writeFileSync(join(appDir(), 'app.tsx'), 'export default () => null\n')
  })

  beforeEach(() => {
    manifest({ session: true })
    changes = []
    sessions = new Map()
    settings = { apps: [{ id: app.installationId, app: 'vqa/probe', name: 'Probe', createdAt: 0, views: [] }], appRepositories: [], appPreviews: {} } as unknown as AppsSettingsPart
    for (const id of ['s1', 's2']) open(id)
    configureApps({
      settings: () => settings,
      apply: (action: AppAction) => {
        if (action.type === 'app.preview.save') settings = { ...settings, appPreviews: { [action.id]: action.preview } } as AppsSettingsPart
        if (action.type === 'app.remove') settings = { ...settings, apps: [] }
      },
      secrets: { get: () => undefined, set: () => {}, ids: () => [], prune: () => {} },
      sessions: () => [],
      projects: () => [],
      ownPorts: () => [],
      artifactFolder: () => appDir(),
      dataChanged: (key: string) => void changes.push(key),
      session: (id: string) => {
        if (id === 'draft') return 'draft'
        const found = sessions.get(id)
        return (
          found && {
            info: async () => ({ id, title: 'Fix the cart', project: '/shop', branch: 'main', environments: [{ id: 'local', name: 'Local', session: true }] }),
            folder: found.folder,
            jobs: found.jobs,
            marks: new FolderMarks({ cwd: () => found.folder, dir: join(paths.root, 'marks', id) }),
            oldTestBatches: async (output?: number) => [{ id: 'b1', number: 3, ...(output === 3 && { output: 'Running 1 test' }) }]
          }
        )
      },
      sessionFolders: (id: string, make?: boolean) => {
        if (!sessions.has(id)) return undefined
        if (make) mkdirSync(files(id), { recursive: true })
        return { folder: folder(id), files: files(id) }
      }
    } as unknown as Parameters<typeof configureApps>[0])
  })

  afterEach(async () => {
    for (const { jobs } of sessions.values()) jobs.dispose()
    for (const source of [app, preview]) await stopAppServer(source)
    for (const { jobs } of sessions.values()) await jobs.ended()
    for (const name of ['probe-1', 'preview-s1--a1']) closeAppDb(join(paths.root, 'data', 'app-data', name))
    for (const name of ['data', 'files', 'marks', 'sessions']) rmSync(join(paths.root, name), { recursive: true, force: true })
  })
  afterAll(() => rmSync(paths.root, { recursive: true, force: true }))

  it('gets who calls and from which session, last, after the arguments left out; runs no command itself', async () => {
    const session = { id: 's1', title: 'Fix the cart', project: '/shop', branch: 'main', environments: [{ id: 'local', name: 'Local', session: true }] }
    expect(await call('about', [])).toMatchObject({ caller: { kind: 'page' }, session: { ...session, folder: folder('s1'), filesDir: linked('s1') }, aborted: false })
    expect(realpathSync(linked('s1'))).toBe(appFiles('s1'))
    // From the sidebar, or a draft (nothing sent yet): no session.
    expect(await callAppServer(app, 'about', ['all'], { caller: { kind: 'page' } })).toEqual({ filter: 'all', caller: { kind: 'page' }, aborted: false })
    expect(await call('about', ['all'], 'draft')).toEqual({ filter: 'all', caller: { kind: 'page' }, aborted: false })
    expect(await call('command', [])).toBe('ERR_ACCESS_DENIED')
    await expect(call('about', [null], 'gone')).rejects.toThrow('That session no longer exists.')
  })

  it('runs a script in the session, reads its output and what it changed, and its pages hear of it with no call', async () => {
    const id = await start('require("fs").writeFileSync("cart.ts", "1\\n"); require("fs").writeFileSync("out", "x"); console.log(process.cwd(), process.env.SITE, process.env.MORE)', { env: { MORE: 'yes' } })
    changes = []
    await vi.waitFor(() => expect(changes).toContain('installation:probe-1'), 5_000)
    expect(await ended(id)).toEqual({ end: { code: 0 }, out: `${folder('s1')} secret of local yes\n`, changed: [{ path: 'cart.ts', status: 'added', added: 1, removed: 0 }] })
    expect(await call('inDataDir')).toEqual({ code: 0 })
    expect(existsSync(join(paths.root, 'data', 'app-data', 'probe-1', 'files', 'logs', 'a.log'))).toBe(true)
  })

  it("writes in its folder of the session's files though confined, and nowhere else of it", async () => {
    expect(await call('write', ['note.txt'])).toBe('written')
    expect(readFileSync(join(appFiles('s1'), 'note.txt'), 'utf8')).toBe('kept')
    expect(await call('write', ['note.txt'], 's2')).toBe('written')
    expect(readFileSync(join(appFiles('s2'), 'note.txt'), 'utf8')).toBe('kept')
    for (const path of [join(folder('s1'), 'planted.ts'), join(files('s1'), 'planted.txt')]) expect(await call('writeIn', [path])).toBe('ERR_ACCESS_DENIED')
    // Nor can it make a link of its own that would lead anywhere.
    expect(await call('link')).toBe('ERR_ACCESS_DENIED')
    // Its folder turned into a link out of the session's files: refused, nothing given.
    rmSync(appFiles('s2'), { recursive: true })
    symlinkSync(folder('s2'), appFiles('s2'))
    await expect(call('about', [null], 's2')).rejects.toThrow("The app's folder in this session's files leads out of them.")
  })

  it('gives the test batches Renshi kept to Testing alone', async () => {
    expect(await call('oldTestBatches', [undefined])).toEqual([])
    settings = { ...settings, apps: [{ ...settings.apps[0], app: 'vqa/testing' }] }
    expect(await call('oldTestBatches', [undefined])).toEqual([{ id: 'b1', number: 3 }])
    expect(await call('oldTestBatches', [3])).toEqual([{ id: 'b1', number: 3, output: 'Running 1 test' }])
    await expect(call('oldTestBatches', [-1])).rejects.toThrow('session: output')
  })

  it("gives the variables' names, never a value", async () => {
    expect(await call('variables', [undefined])).toEqual([{ name: 'SITE', set: true }, { name: 'TOKEN', set: false }])
    expect(await call('variables', ['staging'])).toEqual([{ name: 'SITE', set: true }, { name: 'TOKEN', set: true }])
    await expect(call('variables', ['gone'])).rejects.toThrow('That environment no longer exists.')
  })

  it("asks the user for an agent's call, with its words and its environment; a no reaches the app, and nothing ran", async () => {
    const asked: JobAsk[] = []
    let answer = false
    const agent = (more = {}) =>
      callAppServer(app, 'start', ['console.log(process.env.SITE)', more], {
        caller: { kind: 'agent', chat: 'c1', approve: async (ask) => (asked.push(ask), answer) },
        session: 's1'
      }) as Promise<string>
    await expect(agent()).rejects.toThrow('The user declined: Run the probe. Do not retry.')
    await expect(agent({ environment: 'staging', title: 'Run\n3 ‮tests' })).rejects.toThrow('The user declined')
    expect(asked).toEqual([{ title: 'Run the probe' }, { title: 'Run 3 tests', environment: { id: 'staging', name: 'Staging' } }])
    expect(await runs()).toEqual({})
    answer = true
    expect(await ended(await agent({ environment: 'staging' }))).toMatchObject({ out: 'secret of staging\n' })
    expect(await callAppServer(app, 'about', [null], { caller: { kind: 'agent', chat: 'c1', approve: async () => true } })).toMatchObject({ caller: { kind: 'agent', chat: 'c1' } })
  })

  it("an agent's tool goes through the same function, with its chat's approval named after the tool", async () => {
    const asked: [string, JobAsk][] = []
    const chat = { id: 'c2', sessionId: 's1', approveJob: async (tool: string, ask: JobAsk) => (asked.push([tool, ask]), true) }
    const turn = new AbortController()
    const tool = agentCall(chat, 'mcp__probe__start', turn.signal)
    expect(tool.timeout).toBe(900_000)
    expect(await callAppServer(app, 'about', [null], tool)).toMatchObject({ caller: { kind: 'agent', chat: 'c2' }, session: { id: 's1' } })
    expect(await ended((await callAppServer(app, 'start', ['', {}], tool)) as string)).toMatchObject({ end: { code: 0 } })
    expect(asked).toEqual([['mcp__probe__start', { title: 'Run the probe' }]])
    // The turn stopped: the call's signal fires.
    const waiting = callAppServer(app, 'wait', [null], tool)
    turn.abort()
    expect(await waiting).toBe('aborted')
  })

  it('one job of a key at a time in a session; another call stops it', async () => {
    const first = await start(IDLE)
    await expect(start(IDLE)).rejects.toThrow('“run” is already running in this session. Stop it first.')
    const other = await start('', {}, 's2')
    expect(await ended(other)).toMatchObject({ end: { code: 0 } })
    await call('stop', [first])
    expect(await ended(first)).toMatchObject({ end: { stopped: true } })
    expect(await ended(await start(''))).toMatchObject({ end: { code: 0 } })
  })

  it('refuses a command of another shape, and an output file outside the app’s folders', async () => {
    const outside = join(paths.root, 'planted.log')
    for (const log of [outside, join(paths.root, 'data', 'app-data', 'probe-1', 'data.sqlite'), join(folder('s1'), 'x.log'), 'x.log']) {
      await expect(start('', { log })).rejects.toThrow('is not in dataDir or session.filesDir')
    }
    await expect(start('', { args: 'ls' })).rejects.toThrow('command.args')
    await expect(start('', { env: { 'A=B': 'x' } })).rejects.toThrow('command.env')
    await expect(start('', { cwd: '../s2' })).rejects.toThrow('outside the session’s folder')
    expect(existsSync(outside)).toBe(false)
    expect(await runs()).toEqual({})
  })

  it('dies: its jobs stop, and it is told once when it starts again', async () => {
    const id = await start(IDLE)
    await expect(call('die')).rejects.toThrow("The app's server stopped")
    expect((await runs())[id]).toEqual({ lost: { id, session: 's1', key: 'run', title: 'Run the probe' } })
    // Its key is free: nothing of it runs.
    expect(await ended(await start(''))).toMatchObject({ end: { code: 0 } })
    expect(JSON.parse(readFileSync(join(paths.root, 'data', 'app-data', 'probe-1', 'jobs.json'), 'utf8'))).toEqual([])
  })

  it('a call over its time fails alone; the process goes only when it answers nothing and no job runs', async () => {
    const pid = await call('pid')
    const job = await start(IDLE)
    const late = (name: string) => callAppServer(app, name, [], { ...from(), timeout: 300 })
    await expect(late('never')).rejects.toThrow('took longer than 0 s (never).')
    expect(await call('pid')).toBe(pid)
    await call('stop', [job])
    await ended(job)
    await expect(late('loop')).rejects.toThrow('took longer than 0 s (loop).')
    await expect(call('pid')).rejects.toThrow("The app's server stopped")
    expect(await call('pid')).not.toBe(pid)
  })

  it('a page that closes fires the signal of its calls', async () => {
    const waiting = callFromPage(app, 'wait', [null], { page: 'p1', session: 's1' })
    const other = callFromPage(app, 'about', [null], { page: 'p2', session: 's1' })
    expect(await other).toMatchObject({ aborted: false })
    pageClosed('p1')
    expect(await waiting).toBe('aborted')
  })

  it('an update waits for its jobs; a deleted session ends its own, and the app hears of it; an uninstall ends all', async () => {
    const id = await start('setTimeout(() => {}, 700)')
    let over = false
    const waited = appJobsEnded([app]).then(() => (over = true))
    await call('runs', [])
    expect(over).toBe(false)
    await waited
    expect(await ended(id)).toMatchObject({ end: { code: 0 } })

    const inDeleted = await start(IDLE, {}, 's2')
    const gone = sessions.get('s2')!
    sessions.delete('s2')
    gone.jobs.dispose()
    await gone.jobs.ended()
    // The app records the end from its own process, reading the job's log in the session's files: once it has, the
    // session goes (its links with it). Deleting first races that read (DUC-1595).
    await vi.waitFor(async () => expect(await runs()).toMatchObject({ [inDeleted]: { end: { stopped: true } } }), 5_000)
    await tellAppsSessionDeleted('s2')
    await vi.waitFor(async () => expect(await runs()).toMatchObject({ [inDeleted]: { end: { stopped: true } }, deleted: 's2' }), 5_000)
    expect(existsSync(linked('s2'))).toBe(false)

    await start(IDLE)
    await uninstallApp(app.installationId)
    await sessions.get('s1')!.jobs.ended()
    expect(existsSync(join(paths.root, 'data', 'app-data', 'probe-1'))).toBe(false)
    expect(existsSync(linked('s1'))).toBe(false)
    // What the links led to is the session's, and stays.
    expect(existsSync(appFiles('s1'))).toBe(true)
  })

  it('a preview runs nothing and reads no variable before the user’s Allow, which check_app asks for', async () => {
    const run = () => callAppServer(preview, 'start', ['console.log(1)', {}], from()) as Promise<string>
    await expect(run()).rejects.toThrow('The user has not let this app run commands in its session yet')
    await expect(call('variables', [undefined], 's1', preview)).rejects.toThrow('has not let this app run commands')
    expect(await previewNeeds(preview)).toContain("run commands in its session, with the session's variables")
    await allowPreview(preview)
    expect(await run()).toEqual(expect.any(String))
    expect(await previewNeeds(preview)).toEqual([])
  })

  it('an app without "session" gets its arguments alone', async () => {
    manifest({})
    expect(await callFromPage(app, 'given', [1], { page: 'p1', session: 's1' })).toEqual([1])
  })
})
