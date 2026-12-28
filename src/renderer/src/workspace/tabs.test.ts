import { beforeAll, describe, expect, it, vi } from 'vitest'
import type { RevealItem } from './tab-entry'
import type * as Registry from './tabs'
import type { Project } from '../../../shared/core/projects'
import type { SessionData } from '../../../shared/core/sessions'
import type { Settings } from '../../../shared/app-settings'
import { WORKSPACE_TABS } from '../../../shared/core/workspace-tabs'

/** Something any property of which, called or not, answers again: what the panels' modules read when they load. */
const anything: unknown = new Proxy(() => anything, { get: () => anything })

let registry: typeof Registry
beforeAll(async () => {
  vi.stubGlobal('window', { api: anything, addEventListener: () => undefined })
  vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => undefined, removeItem: () => undefined })
  registry = await import('./tabs')
})

/** The Testing app installed in every session of the project, its own server down (`error`) or working. */
const testing = (error?: string) =>
  [{ id: 't', app: 'vqa/testing', name: 'Testing', views: [{ id: 'v', name: 'Testing', path: '/', place: 'sessions' }], connectors: { tests: { tools: [], ...(error && { error }) } } }] as unknown as Settings['apps']

/** `tests`: the session's folder has a Playwright config; `projectTests`: the project folder has one. */
const session = (artifacts: unknown[], tests = false, apps = testing('It did not build.'), { projectTests = false, draft = false } = {}) => ({
  data: { meta: { cwd: '/repo', project: '/repo', ...(tests && { tests: {} }), ...(draft && { draft: {} }) }, artifacts } as unknown as SessionData,
  project: { path: '/repo', git: true, ...(projectTests && { tests: {} }) } as Project,
  apps
})

describe('workspace tab registry', () => {
  it('has one entry per tab of shared/core/workspace-tabs.ts, under its own id, in launcher order', () => {
    const { WORKSPACE_TAB_ENTRIES, WORKSPACE_TAB_LIST } = registry
    expect(Object.keys(WORKSPACE_TAB_ENTRIES).sort()).toEqual([...WORKSPACE_TABS].sort())
    for (const [id, entry] of Object.entries(WORKSPACE_TAB_ENTRIES)) expect(entry.id).toBe(id)
    const ids = WORKSPACE_TAB_LIST.map((entry) => entry.id)
    expect(new Set(ids).size).toBe(ids.length)
    expect(ids).toEqual(WORKSPACE_TABS)
  })

  it('has the test tabs only while they stand in for the Testing app, installed there and down', () => {
    const { absentWorkspaceTabs } = registry
    expect(absentWorkspaceTabs(session([{ kind: 'test-batch', id: 'b' }], true, testing()))).toEqual(['uploads', 'tests', 'batches'])
    expect(absentWorkspaceTabs(session([{ kind: 'test-batch', id: 'b' }], true, []))).toEqual(['uploads', 'tests', 'batches'])
    expect(absentWorkspaceTabs(session([{ kind: 'test-batch', id: 'b' }], true))).toEqual(['uploads'])
  })

  it('leaves out the test tabs outside Playwright projects and Uploads until one is sent', () => {
    const { absentWorkspaceTabs } = registry
    expect(absentWorkspaceTabs(session([]))).toEqual(['uploads', 'tests', 'batches'])
    expect(absentWorkspaceTabs(session([], true))).toEqual(['uploads'])
    expect(absentWorkspaceTabs(session([{ kind: 'test-batch', id: 'b' }]))).toEqual(['uploads'])
    expect(absentWorkspaceTabs(session([{ kind: 'upload', id: 'u' }]))).toEqual(['uploads', 'tests', 'batches'])
    expect(absentWorkspaceTabs(session([{ kind: 'upload', id: 'u', sent: true }], true))).toEqual([])
  })

  it('shows the test tabs by the session\'s own folder, the project folder\'s only for a draft', () => {
    const { absentWorkspaceTabs } = registry
    expect(absentWorkspaceTabs(session([], false, undefined, { projectTests: true }))).toEqual(['uploads', 'tests', 'batches'])
    expect(absentWorkspaceTabs(session([], true, undefined, { projectTests: false }))).toEqual(['uploads'])
    expect(absentWorkspaceTabs(session([], false, undefined, { projectTests: true, draft: true }))).toEqual(['uploads'])
  })

  it('leaves out of the launcher what the session lacks, Captures and Downloads until they hold one, Changes outside git', () => {
    const { unofferedWorkspaceTabs } = registry
    const offered = (artifacts: unknown[], git: boolean | undefined) => unofferedWorkspaceTabs({ ...session(artifacts, true), git })
    expect(offered([], true)).toEqual(['captures', 'downloads', 'uploads'])
    expect(offered([], undefined)).toEqual(['captures', 'downloads', 'uploads'])
    expect(offered([], false)).toEqual(['captures', 'downloads', 'uploads', 'changes'])
    expect(offered([{ kind: 'screenshot', id: 's' }, { kind: 'download', id: 'd' }], true)).toEqual(['uploads'])
    expect(unofferedWorkspaceTabs({ ...session([]), git: true })).toEqual(['captures', 'downloads', 'uploads', 'tests', 'batches'])
  })

  it('on a draft leaves out only what its place lacks: the empty tabs show, greyed', () => {
    const { unofferedWorkspaceTabs } = registry
    const draft = (git: boolean, projectTests = false) => unofferedWorkspaceTabs({ ...session([], false, undefined, { draft: true, projectTests }), git })
    expect(draft(true)).toEqual(['tests', 'batches'])
    expect(draft(false)).toEqual(['tests', 'batches', 'changes'])
    expect(draft(true, true)).toEqual([])
  })

  it('selects a revealed item in the tabs that list items, and what to open inside a folder in Artifacts and Uploads', () => {
    const select = (tab: (typeof WORKSPACE_TABS)[number], item: RevealItem) => registry.workspaceTabEntry(tab).select?.(item)
    expect(select('downloads', { id: 'd' })).toEqual({ selected: 'd' })
    expect(select('files', { id: 'src/a.ts' })).toEqual({ selected: 'src/a.ts' })
    expect(select('files', { id: 'src/a.ts', line: 12 })).toEqual({ selected: 'src/a.ts', goTo: { path: 'src/a.ts', line: 12 } })
    expect(select('files', { id: 'src', folder: true })).toEqual({ goTo: { folder: 'src' } })
    expect(select('artifacts', { id: 'a' })).toEqual({ selected: 'a' })
    expect(select('artifacts', { id: 'a', file: '' })).toEqual({ selected: 'a', open: { id: 'a', file: '' } })
    expect(select('uploads', { id: 'u', file: 'x/y.txt' })).toEqual({ selected: 'u', open: { id: 'u', file: 'x/y.txt' } })
    expect(select('tests', { id: 't' })).toBeUndefined()
    expect(select('notes', { id: 'n' })).toBeUndefined()
  })
})
