import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { appKey, type AppsSettingsPart, type ForPerson } from '../../shared'

const paths = vi.hoisted(() => ({ root: '' }))
vi.mock('../electron', () => ({
  serverHostEntry: () => `${paths.root}/app-server-host.cjs`,
  userData: () => `${paths.root}/data`,
  includedAppsDir: () => `${paths.root}/apps`
}))

const { bundleServerHost } = await import('./host-bundle')
const { configureApps } = await import('../host')
const { appToolListing, callAppServer, callAppTool, stopAppServer } = await import('../apps')
const { ownSource } = await import('../connector/own-source')
const { closeAppDb } = await import('../data/data')
const { loadedServer } = await import('./server')

/** The child runs on the test's Node, which must be 24 and the parent's own binary (process.test.ts says why). */
const NODE = Number(process.versions.node.split('.')[0]) >= 24

/** A count its tool adds to and its server.ts reads: one program, one state. */
const STATE = 'export const state = { count: 0, callers: [] as string[] }\n'
const TOOLS = String.raw`
import { tool } from '@renshi/server'
import { z } from 'zod'
import { state } from '../state'

export const add = tool({
  title: 'Add to the count',
  description: 'Adds to the count and says what it is now.',
  input: z.object({ by: z.number().int().describe('How much to add') }),
  run: ({ by }, { caller }) => {
    state.count += by
    state.callers.push(caller.kind)
    return { count: state.count }
  },
  forAgent: ({ count }) => ({ text: 'The count is ' + count + '.', open: { label: 'Show the count', path: '/count' } })
})

export const LIMIT = 10
`
const SERVER = `import { state } from './state'\nexport const count = () => state\n`

describe.skipIf(!NODE)("an app's own tools in its program", { timeout: 40_000 }, () => {
  const app = { kind: 'installation', installationId: 'counter-1' } as const
  const appDir = () => join(paths.root, 'apps', 'vqa', 'counter')
  const signal = new AbortController().signal

  beforeAll(async () => {
    paths.root = realpathSync(mkdtempSync(join(tmpdir(), 'renshi-own-tools-')))
    writeFileSync(join(paths.root, 'app-server-host.cjs'), (await bundleServerHost(join(import.meta.dirname, 'host-entry.ts'))).code)
    mkdirSync(join(appDir(), 'mcp'), { recursive: true })
    writeFileSync(join(appDir(), 'package.json'), JSON.stringify({ name: 'counter', renshi: { name: 'Counter', mcp: { counter: { tools: 'mcp/counter.ts', always: true } } } }))
    writeFileSync(join(appDir(), 'state.ts'), STATE)
    writeFileSync(join(appDir(), 'mcp', 'counter.ts'), TOOLS)
    writeFileSync(join(appDir(), 'server.ts'), SERVER)
    writeFileSync(join(appDir(), 'app.tsx'), 'export default () => null\n')
    mkdirSync(join(paths.root, 'sessions', 's1'), { recursive: true })
    const settings = { apps: [{ id: app.installationId, app: 'vqa/counter', name: 'Counter', createdAt: 0, views: [] }], appRepositories: [], appPreviews: {} } as unknown as AppsSettingsPart
    configureApps({
      settings: () => settings,
      apply: () => {},
      secrets: { get: () => undefined, set: () => {}, ids: () => [], prune: () => {} },
      sessions: () => [],
      projects: () => [],
      ownPorts: () => [],
      dataChanged: () => {},
      session: () => undefined,
      sessionFolders: (id: string) => (id === 's1' ? { folder: join(paths.root, 'sessions', 's1'), files: join(paths.root, 'files', 's1') } : undefined)
    } as unknown as Parameters<typeof configureApps>[0])
  })

  afterAll(async () => {
    await stopAppServer(app)
    closeAppDb(join(paths.root, 'data', 'app-data', 'counter-1'))
    rmSync(paths.root, { recursive: true, force: true })
  })

  it('lists its tools without starting the program, then shares one state between the agent, the page and server.ts', async () => {
    const listing = await appToolListing(app)
    expect(listing.counter).toEqual({
      tools: [
        {
          name: 'add',
          title: 'Add to the count',
          description: 'Adds to the count and says what it is now.',
          asks: 'each',
          inputSchema: { type: 'object', properties: { by: { type: 'integer', minimum: expect.any(Number), maximum: expect.any(Number), description: 'How much to add' } }, required: ['by'] }
        }
      ],
      problems: []
    })
    // Listed by a throwaway child, kept with the build: a chat that starts starts nothing.
    expect(loadedServer(appKey(app))).toBeFalsy()

    // A page's call gets the data; an agent's the answer, and the person the page to show.
    expect(await callAppTool(app, 'counter', 'add', { by: 2 }, { caller: { kind: 'page' } })).toEqual({ data: { count: 2 } })
    const shown: ForPerson[] = []
    const approveJob = vi.fn(async () => true)
    const answer = await ownSource(app.installationId, 'counter').call('add', { by: 3 }, { sessionId: 's1', chatId: 'c1' as never, signal, approveJob, person: (p) => shown.push(p) })
    expect(answer).toEqual({ text: 'The count is 5.' })
    expect(shown).toEqual([{ open: { label: 'Show the count', path: '/count' } }])
    expect(await callAppServer(app, 'count', [])).toEqual({ count: 5, callers: ['page', 'agent'] })
    // The program's listing is the build's: what the child loaded.
    expect((await appToolListing(app)).counter.tools.map((t) => t.name)).toEqual(['add'])
  })

  it('refuses an argument that does not fit before run, for the page as for the agent', async () => {
    const before = ((await callAppServer(app, 'count', [])) as { count: number }).count
    await expect(callAppTool(app, 'counter', 'add', { by: 'two' }, { caller: { kind: 'page' } })).rejects.toThrow('The input does not fit: by: Invalid input: expected number, received string.')
    const source = ownSource(app.installationId, 'counter')
    await expect(source.call('add', { by: 1.5 }, { sessionId: 's1', chatId: 'c1' as never, signal, approveJob: async () => true })).rejects.toThrow(/The input does not fit: by: /)
    await expect(callAppTool(app, 'counter', 'nope', {}, { caller: { kind: 'page' } })).rejects.toThrow('has no tool "nope"')
    await expect(callAppTool(app, 'other', 'add', { by: 1 }, { caller: { kind: 'page' } })).rejects.toThrow('This app has no server "other" of its own.')
    expect(((await callAppServer(app, 'count', [])) as { count: number }).count).toBe(before)
  })
})
