import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AppManifest } from '../../shared'
import { appSettingsPatch } from '../settings'

type Settings = Parameters<typeof appSettingsPatch>[0]

/**
 * An npm package of an app as its MCP server, through the real path: the manifest, the installed packages, the process.
 * The package is a fixture put where Renshi installs an app's packages, so nothing is downloaded.
 */

const root = mkdtempSync(join(tmpdir(), 'renshi-programs-'))
vi.mock('electron', () => ({ app: { getPath: () => join(root, 'data'), getAppPath: () => root, getVersion: () => '0.0.0', isPackaged: false } }))
vi.stubEnv('RENSHI_APPS_DIR', join(root, 'apps'))
vi.stubEnv('PLANTED_VARIABLE', 'main’s own')

const { configureApps } = await import('../host')
const { connectorServer, endSessionServers, refreshConnector, resetConnector } = await import('./connector')
const { PROGRAM_IDLE_MS } = await import('./package-source')
const { endPrograms } = await import('./program')
const { previewNeeds, uninstallApp } = await import('../apps')
const { Client } = await import('@modelcontextprotocol/sdk/client/index.js')
const { InMemoryTransport } = await import('@modelcontextprotocol/sdk/inMemory.js')

const PACKAGE = '@acme/notes-mcp'
const SECRET = 'pg-s3cret-41'

/** A tiny MCP server: it says which process it is, what it was given, and ends when its input does. */
const SERVER = `#!/usr/bin/env node
const { appendFileSync } = require('node:fs')
const { spawn } = require('node:child_process')
const log = process.env.LOG
appendFileSync(log, 'start ' + process.pid + '\\n')
if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is not set')
if (process.env.DATABASE_URL.includes('broken')) { console.error('\\u001b[31mError: no database at ' + process.env.DATABASE_URL + '\\u001b[0m'); process.exit(3) }
console.error('Notes server on stdio')
console.log('a line that is no message')
const answer = (id, result) => process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id, result }) + '\\n')
const says = (id, text) => answer(id, { content: [{ type: 'text', text }] })
let calls = 0
require('node:readline').createInterface({ input: process.stdin }).on('line', (line) => {
  const { id, method, params } = JSON.parse(line)
  if (method === 'initialize') answer(id, { protocolVersion: params.protocolVersion, capabilities: { tools: {} }, serverInfo: { name: 'notes', version: '1' } })
  else if (method === 'tools/list') answer(id, { tools: ['who', 'given', 'die', 'child', 'wrong'].map((name) => ({ name, inputSchema: { type: 'object' }, annotations: { readOnlyHint: true } })) })
  else if (method !== 'tools/call') return
  else if (params.name === 'who') says(id, process.pid + ' ' + ++calls)
  else if (params.name === 'given') says(id, JSON.stringify({ env: process.env, args: process.argv.slice(2), cwd: process.cwd() }))
  else if (params.name === 'child') says(id, String(spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore' }).pid))
  else if (params.name === 'wrong') process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id, error: { code: -32602, message: 'no table in ' + process.env.DATABASE_URL } }) + '\\n')
  else { console.error('Error: lost ' + process.env.DATABASE_URL); process.exit(1) }
}).on('close', () => { appendFileSync(log, 'end ' + process.pid + '\\n'); process.exit(0) })
`

let settings: Settings
const secrets = new Map<string, string>()
const log = join(root, 'log')
const logged = (word: string) => (existsSync(log) ? readFileSync(log, 'utf8') : '').split('\n').flatMap((line) => (line.startsWith(`${word} `) ? [Number(line.slice(word.length + 1))] : []))
const alive = (pid: number) => {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}

configureApps({
  settings: () => settings,
  apply: (action: Parameters<typeof appSettingsPatch>[1]) => void (settings = { ...settings, ...appSettingsPatch(settings, action) }),
  secrets: {
    get: (id: string) => secrets.get(id),
    set: (id: string, value: string | null) => void (value === null ? secrets.delete(id) : secrets.set(id, value)),
    ids: () => [...secrets.keys()],
    prune: (keep: (id: string) => boolean) => [...secrets.keys()].filter((id) => !keep(id)).forEach((id) => secrets.delete(id))
  },
  artifactFolder: () => join(root, 'artifact'),
  connectorUsed: () => {},
  // Core gives mcp-servers' cleanError; here only the known values are hidden, which is what this file gives it.
  cleanError: (text: string | undefined, known: string[] = []) => known.reduce((out, value) => out.split(value).join('…'), text ?? '') || undefined,
  ownPorts: () => [],
  sessions: () => [],
  projects: () => []
} as unknown as Parameters<typeof configureApps>[0])

const deps = { [PACKAGE]: '^1.0.0' }
const packages = join(root, 'data', 'app-packages', createHash('sha256').update(JSON.stringify(deps)).digest('hex').slice(0, 16))
function file(path: string, text: string) {
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, text)
}

const MCP: AppManifest['mcp'] = { default: { package: PACKAGE, args: ['--read-only'], env: { DATABASE_URL: 'postgres://{{DB_USER}}:{{DB_PASSWORD}}@db.example/notes', LOG: log } } }
const KEYS = [{ name: 'DB_USER', secret: false, placeholder: 'ann' }, { name: 'DB_PASSWORD', label: 'Database password', local: true }]
function app(folder: string, { mcp = MCP, system }: { mcp?: object; system?: boolean } = {}) {
  file(join(folder, 'package.json'), JSON.stringify({ name: 'demo', version: '1.0.0', dependencies: deps, renshi: { name: 'Demo', keys: KEYS, mcp, ...(system !== undefined && { system }) } }))
  file(join(folder, 'app.tsx'), 'export default () => null')
}

const entered = (id: string) => {
  secrets.set(`${id}:DB_PASSWORD`, SECRET)
  return { keys: ['DB_USER', 'DB_PASSWORD'], keyValues: { DB_USER: 'ann' }, keyHosts: { DB_PASSWORD: [`program:${PACKAGE}`] } }
}

beforeEach(() => {
  rmSync(log, { force: true })
  file(join(packages, '.installed'), '')
  file(join(packages, '.powers.json'), '{ "scripts": [] }')
  file(join(packages, 'package.json'), '{}')
  file(join(packages, 'node_modules', PACKAGE, 'package.json'), JSON.stringify({ name: PACKAGE, bin: { 'notes-mcp': 'cli.js' } }))
  file(join(packages, 'node_modules', PACKAGE, 'cli.js'), SERVER)
  app(join(root, 'apps', 'you', 'demo'))
  settings = { apps: [{ id: 'i1', app: 'you/demo', name: 'Demo', createdAt: 0, views: [], ...entered('i1') }], appPreviews: {} } as unknown as Settings
})
afterEach(async () => {
  vi.useRealTimers()
  await resetConnector('i1')
  await resetConnector('artifact:s:a')
})
afterAll(() => rmSync(root, { recursive: true, force: true }))

const connectors = () => settings.apps[0].connectors
/** The app's server as a session's chat has it. */
async function chat(sessionId: string, holder = 'i1') {
  const connectorDown = vi.fn()
  const [ours, theirs] = InMemoryTransport.createLinkedPair()
  const target = { sessionId, chatId: 'c' as never, permissionMode: () => 'ask' as const, approveJob: async () => true, apps: { approveTool: async () => 'asked' as const, connectorDown, answered: vi.fn(), pages: { called: () => () => {} } } }
  await connectorServer(holder, 'default', 'demo', target, new AbortController().signal).connect(theirs)
  const client = new Client({ name: 'test', version: '1' })
  await client.connect(ours)
  const call = async (name: string) => {
    const answer = (await client.callTool({ name })) as { content: { text: string }[]; isError?: boolean }
    return { text: answer.content[0].text, isError: !!answer.isError }
  }
  return { call, tools: async () => (await client.listTools()).tools.map((t) => t.name), connectorDown }
}

describe('a server that is an npm package', () => {
  it('is started to list its tools, and ends once it did', async () => {
    await refreshConnector('i1')
    expect(connectors()?.default.tools?.map((t) => t.name)).toEqual(['who', 'given', 'die', 'child', 'wrong'])
    await vi.waitFor(() => expect(logged('end')).toEqual(logged('start')))
    expect(logged('start')).toHaveLength(1)
  })

  it('gets its arguments, its variables with the keys in, and no other variable of Renshi', async () => {
    const { text } = await (await chat('s1')).call('given')
    const given = JSON.parse(text) as { env: Record<string, string>; args: string[]; cwd: string }
    expect(given.args).toEqual(['--read-only'])
    expect(given.env.PATH).toBe(process.env.PATH)
    expect(given.env.PLANTED_VARIABLE).toBeUndefined()
    expect(given.cwd.endsWith(join('data', 'app-data', 'i1', 'files'))).toBe(true)
    // It had the password, as its answer repeats it; the agent does not get it.
    expect(given.env.DATABASE_URL).toBe('postgres://ann:{{DB_PASSWORD}}@db.example/notes')
    expect(text).not.toContain(SECRET)
  })

  it('runs once per session, shared by its chats, and ends with the session alone', async () => {
    const [one, other, two] = [await chat('s1'), await chat('s1'), await chat('s2')]
    const first = await Promise.all([one.call('who'), other.call('who')])
    const [pid] = first[0].text.split(' ')
    expect(first.map((a) => a.text).sort()).toEqual([`${pid} 1`, `${pid} 2`])
    const second = (await two.call('who')).text.split(' ')[0]
    expect(second).not.toBe(pid)
    endSessionServers('s1')
    await vi.waitFor(() => expect(alive(Number(pid))).toBe(false))
    expect((await two.call('who')).text).toBe(`${second} 2`)
  })

  it('ends when nothing called it for a while, with what it started', async () => {
    const { call } = await chat('s1')
    await call('who')
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    const child = Number((await call('child')).text)
    const pid = Number((await call('who')).text.split(' ')[0])
    vi.advanceTimersByTime(PROGRAM_IDLE_MS - 1)
    vi.useRealTimers()
    expect([alive(pid), alive(child)]).toEqual([true, true])
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    await call('who')
    vi.advanceTimersByTime(PROGRAM_IDLE_MS)
    vi.useRealTimers()
    await vi.waitFor(() => expect([alive(pid), alive(child)]).toEqual([false, false]), 4_000)
  })

  it('all end when it is reset, when its app is uninstalled and when Renshi quits', async () => {
    const pids = async () => Promise.all(['s1', 's2'].map(async (s) => Number((await (await chat(s)).call('who')).text.split(' ')[0])))
    let running = await pids()
    await resetConnector('i1')
    expect(running.map(alive)).toEqual([false, false])
    running = await pids()
    endPrograms()
    await vi.waitFor(() => expect(running.map(alive)).toEqual([false, false]))
    running = await pids()
    await uninstallApp('i1')
    expect(running.map(alive)).toEqual([false, false])
  })

  it('that stops during a call says why without the keys, and starts again for the next', async () => {
    const { call } = await chat('s1')
    const died = await call('die')
    expect(died.isError).toBe(true)
    expect(died.text).toMatch(/^Demo: It stopped during the call \(lost .+\); the next call starts it again$/)
    expect(died.text).not.toContain(SECRET)
    expect((await call('who')).isError).toBe(false)
    expect(await call('wrong')).toEqual({ text: expect.stringContaining('no table in postgres://ann:{{DB_PASSWORD}}@'), isError: true })
    expect(connectors()?.default.error).toBeUndefined()
  })
})

describe('one that cannot start', () => {
  const broken = (env: Record<string, string>) => app(join(root, 'apps', 'you', 'demo'), { mcp: { default: { package: PACKAGE, env: { LOG: log, ...env } } } })

  it("says its error's message, on the card and in the chat", async () => {
    broken({})
    const { tools, call, connectorDown } = await chat('s1')
    expect(await tools()).toEqual([])
    expect(connectors()?.default.error).toBe('DATABASE_URL is not set')
    expect(connectorDown).toHaveBeenCalledWith('Demo', 'could not start. DATABASE_URL is not set')
    expect((await call('who')).text).toBe('The tools of Demo are unavailable: could not start. DATABASE_URL is not set.')
  })

  it('never repeats a key in its reason', async () => {
    broken({ DATABASE_URL: 'broken {{DB_PASSWORD}}' })
    await refreshConnector('i1')
    expect(connectors()?.default.error).toMatch(/^no database at/)
    expect(JSON.stringify(settings.apps)).not.toContain(SECRET)
  })

  it('after it was listed leaves the other sessions’ alone, and its state clears at the next call that works', async () => {
    const [one, two] = [await chat('s1'), await chat('s2')]
    const pid = (await one.call('who')).text.split(' ')[0]
    file(join(packages, 'node_modules', PACKAGE, 'cli.js'), 'throw new Error("Port 8931 is taken")')
    expect((await two.call('who')).text).toBe('Demo: Port 8931 is taken')
    expect(connectors()?.default.error).toBe('Port 8931 is taken')
    expect((await one.call('who')).text).toBe(`${pid} 2`)
    expect(connectors()?.default.error).toBeUndefined()
  })
})

describe('what it may be given', () => {
  it('refuses a secret entered before the app gave it to a program', async () => {
    settings.apps[0].keyHosts = { DB_PASSWORD: ['https://db.example'] }
    await refreshConnector('i1')
    expect(connectors()?.default.error).toBe(`DB_PASSWORD was not entered for ${PACKAGE}: give it again with Change key`)
    expect(logged('start')).toEqual([])
  })
})

describe('the Allow', () => {
  const id = 'artifact:s:a'
  const preview = (allowed?: true) => (settings = { ...settings, appPreviews: { [id]: { sessionId: 's', artifactId: 'a', ...entered(id), ...(allowed && { allowed }) } } })
  const source = { kind: 'artifact' as const, sessionId: 's', artifactId: 'a' }

  it('comes before a preview’s program starts, whatever its files say', async () => {
    app(join(root, 'artifact'), { system: true })
    preview()
    expect(await previewNeeds(source)).toEqual([`run a program on this computer (${PACKAGE})`])
    await refreshConnector(id)
    expect(settings.appPreviews?.[id]?.connectors?.default.error).toMatch(/^It needs your OK/)
    expect(logged('start')).toEqual([])
    preview(true)
    expect(await previewNeeds(source)).toEqual([])
    await refreshConnector(id)
    expect(settings.appPreviews?.[id]?.connectors?.default.tools).toHaveLength(5)
  })

  it('is missing in an app installed without it', async () => {
    app(join(root, 'apps', 'you', 'demo'), { system: false })
    await refreshConnector('i1')
    expect(connectors()?.default.error).toMatch(/installed without your OK/)
    expect(logged('start')).toEqual([])
  })
})
