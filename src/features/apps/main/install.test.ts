import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Project } from '../../../shared/core/projects'
import type { AppAction, AppsSettingsPart, UsageFacts } from '../shared'
import type { AppsHost } from './host'

/** Installing and uninstalling the tests' small app (fixtures/acme/release-desk), which lives in sessions of Git repositories. */

const paths = vi.hoisted(() => ({ root: '', entry: '' }))
vi.mock('./electron', () => ({
  userData: () => paths.root,
  homeDir: () => paths.root,
  appVersion: () => '0',
  includedAppsDir: () => `${paths.root}/included`,
  serverHostEntry: () => paths.entry,
  schemaHostEntry: () => paths.entry
}))

const { createInstallation, settingChoices, stopAppServer, uninstallApp } = await import('./apps')
const { configureApps } = await import('./host')
const { appDataDir, appInProject } = await import('./keys/holders')
const { installPreinstalledApps } = await import('./preinstall')
const { appSettingsPatch } = await import('./settings')
const { bundleServerHost } = await import('./server/host-bundle')

const DESK = 'acme/release-desk'
const SHOP: Project = { path: '/work/shop', name: 'shop', addedAt: 0, git: true }
const NOTES: Project = { path: '/work/notes', name: 'notes', addedAt: 0, git: false }
/** A child of the test's own Node, which must be 24 (server/process.test.ts says why). */
const NODE = Number(process.versions.node.split('.')[0]) >= 24

let settings: AppsSettingsPart
const desk = () => settings.apps.find((a) => a.app === DESK)!
const install = (name = 'Release Desk', projects?: string[]) => createInstallation(DESK, { name, keys: {}, show: { place: 'sessions', ...(projects && { projects }) } })

/** An app of the fixture's shape under another id, with more in its manifest. */
function shipped(dir: string, id: string, more: Record<string, unknown>) {
  const to = join(paths.root, dir, id)
  mkdirSync(to, { recursive: true })
  writeFileSync(join(to, 'package.json'), JSON.stringify({ name: 'x', version: '1.0.0', renshi: { id, name: 'Board', ...more } }))
  writeFileSync(join(to, 'app.tsx'), 'export default () => null\n')
}

beforeAll(() => {
  paths.root = realpathSync(mkdtempSync(join(tmpdir(), 'renshi-install-')))
  vi.stubEnv('RENSHI_APPS_DIR', join(paths.root, 'apps'))
  cpSync(join(import.meta.dirname, 'fixtures'), join(paths.root, 'apps'), { recursive: true })
})

beforeEach(() => {
  settings = { apps: [], appRepositories: [], viewOrder: [], appPreviews: {} } as unknown as AppsSettingsPart
  configureApps({
    settings: () => settings,
    apply: (action: AppAction) => (settings = { ...settings, ...appSettingsPatch(settings, action) }),
    agentEnv: () => ({}),
    secrets: { get: () => undefined, set: () => {}, ids: () => [], prune: () => {} },
    projects: () => [SHOP, NOTES],
    sessions: () => [],
    changed: () => {},
    dataChanged: () => {},
    ownPorts: () => [],
    folderArtifacts: () => [],
    skills: () => ({ skills: [] })
  } as unknown as AppsHost)
})

afterEach(() => {
  rmSync(join(paths.root, 'app-data'), { recursive: true, force: true })
  rmSync(join(paths.root, 'included'), { recursive: true, force: true })
})

afterAll(() => {
  vi.unstubAllEnvs()
  rmSync(paths.root, { recursive: true, force: true })
})

describe('installing an app', () => {
  it('fixes its short name and makes the first view it brings, where the user said', async () => {
    const made = await install('Désk · Shop', [SHOP.path])
    expect(made).toMatchObject({ name: 'Désk · Shop', slug: 'desk-shop' })
    expect(made.views).toEqual([{ id: expect.any(String), name: 'Releases', path: '/', place: 'sessions', projects: [SHOP.path] }])
    expect(appInProject(made, SHOP.path)).toBe(true)
    expect(appInProject(made, NOTES.path)).toBe(false)
  })

  it('refuses a place its manifest does not allow, and leaves nothing', async () => {
    await expect(createInstallation(DESK, { name: 'Desk', keys: {}, show: { place: 'sidebar' } })).rejects.toThrow('Release Desk only shows in sessions.')
    expect(settings.apps).toEqual([])
    expect(existsSync(join(paths.root, 'app-data'))).toBe(false)
  })

  it('goes into a project without Git when the user chooses it, though made for Git', async () => {
    const made = await install('Desk', [NOTES.path])
    expect(made.views.map((v) => v.projects)).toEqual([[NOTES.path]])
  })

  it('refuses a second one of an app installed once at most, and a short name another app has', async () => {
    await install()
    await expect(install('Another')).rejects.toThrow('Release Desk is installed already.')
    shipped('apps', 'acme/board', {})
    await expect(createInstallation('acme/board', { name: 'release desk!', keys: {} })).rejects.toThrow('Release Desk is already installed. Choose another name.')
  })

  it('makes a view on the home of an app that brings none, in the sidebar or in sessions', async () => {
    shipped('apps', 'acme/board', {})
    const made = await createInstallation('acme/board', { name: 'Board', keys: {}, show: { place: 'sidebar' } })
    expect(made.views).toEqual([{ id: expect.any(String), name: 'Board', path: '/', place: 'sidebar' }])
    expect(appInProject(made, NOTES.path)).toBe(true)
  })
})

describe('uninstalling', () => {
  it('keeps what an app installed once at most saved, for its next installation', async () => {
    const { id } = await install()
    const data = appDataDir({ kind: 'installation', installationId: id })
    mkdirSync(join(data, 'files'), { recursive: true })
    writeFileSync(join(data, 'files', 'notes.txt'), 'kept')
    await uninstallApp(id)
    expect(settings.apps).toEqual([])
    const again = await install('Desk')
    expect(again.id).toBe(id)
    expect(readFileSync(join(data, 'files', 'notes.txt'), 'utf8')).toBe('kept')
    expect(existsSync(join(data, 'uninstalled.json'))).toBe(false)
  })

  it("deletes any other app's", async () => {
    shipped('apps', 'acme/board', {})
    const { id } = await createInstallation('acme/board', { name: 'Board', keys: {} })
    const data = appDataDir({ kind: 'installation', installationId: id })
    mkdirSync(data, { recursive: true })
    await uninstallApp(id)
    expect(existsSync(data)).toBe(false)
  })
})

describe('the settings Renshi draws', () => {
  it('keeps a value for the app or for a project, and refuses what the manifest does not say', async () => {
    const { id } = await install()
    const set = (field: string, value: string | boolean | null, project?: string) =>
      (settings = { ...settings, ...appSettingsPatch(settings, { type: 'app.setting', installation: id, id: field, value, ...(project && { project }) }) })
    set('branch', 'main', SHOP.path)
    set('drafts', true)
    expect(desk().settings).toEqual({ app: { drafts: true }, projects: { [SHOP.path]: { branch: 'main' } } })
    expect(() => set('branch', 'main')).toThrow('"Release branch" is set for a project.')
    expect(() => set('branch', 'main', '/elsewhere')).toThrow('Not one of your projects: /elsewhere.')
    expect(() => set('style', 'long')).toThrow('"long" is not a choice of "Notes".')
    expect(() => set('gone', 'x')).toThrow('Release Desk has no setting "gone".')
    set('branch', null, SHOP.path)
    expect(desk().settings?.projects).toEqual({})
  })

  it.skipIf(!NODE)('asks server.ts for the choices it gives, for a project', { timeout: 30_000 }, async () => {
    paths.entry = join(paths.root, 'app-server-host.cjs')
    writeFileSync(paths.entry, (await bundleServerHost(join(import.meta.dirname, 'server', 'host-entry.ts'))).code)
    const { id } = await install()
    const source = { kind: 'installation', installationId: id } as const
    expect(await settingChoices(source, 'branch', SHOP.path)).toEqual([{ value: 'main' }, { value: 'next', label: 'Next', hint: 'shop' }])
    await expect(settingChoices(source, 'branch', '/elsewhere')).rejects.toThrow('"Release branch" is set for a project.')
    await expect(settingChoices(source, 'greeting')).rejects.toThrow('no such choice')
    await stopAppServer(source)
  })
})

describe('the included apps that come installed', () => {
  const facts = (more: Partial<UsageFacts> = {}) => () => ({ newUser: false, testBatch: false, testCases: false, testConfig: false, ...more })
  const ids = () => settings.apps.map((a) => a.app)

  it('installs a marked one for a new user, once: uninstalled, it does not come back', async () => {
    shipped('included', 'vqa/board', { preinstalled: true })
    shipped('included', 'vqa/plain', {})
    await installPreinstalledApps(facts({ newUser: true }))
    expect(ids()).toEqual(['vqa/board'])
    expect(settings.apps[0].views).toMatchObject([{ place: 'sessions' }])
    await uninstallApp(settings.apps[0].id)
    const asked = vi.fn(facts({ newUser: true }))
    await installPreinstalledApps(asked)
    expect(ids()).toEqual([])
    expect(asked).not.toHaveBeenCalled()
  })

  it('is left to the Marketplace for someone who had Renshi before and never used what it took over', async () => {
    shipped('included', 'vqa/testing', { preinstalled: true })
    await installPreinstalledApps(facts())
    expect(ids()).toEqual([])
    expect(settings.preinstalledApps).toEqual(['vqa/testing'])
  })

  it('takes another name when its own is taken', async () => {
    shipped('included', 'vqa/board', { preinstalled: true })
    shipped('apps', 'acme/other', {})
    await createInstallation('acme/other', { name: 'Board', keys: {} })
    await installPreinstalledApps(facts({ newUser: true }))
    expect(settings.apps.map((a) => a.name)).toEqual(['Board', 'Board 2'])
  })
})
