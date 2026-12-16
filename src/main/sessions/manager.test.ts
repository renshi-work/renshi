import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { BrowserWindow } from 'electron'
import type { ChatId } from '../../shared/core/ids'
import type { Settings } from '../../shared/app-settings'
import { DEFAULT_SETTINGS } from '../../shared/settings'
import type { StoredSession } from './store'
import { NO_PROJECT } from '../../shared/core/no-project'

/** What the window's reload leaves of the session on screen. The manager is real, over one stored session; Electron is mocked. */

const root = mkdtempSync(join(tmpdir(), 'renshi-manager-'))
const onSettings = vi.hoisted(() => ({ changed: (_: Settings): void => {} }))
vi.mock('electron', () => ({
  app: { getPath: () => join(root, 'userData'), getAppPath: () => root, isPackaged: false, getVersion: () => '0' },
  session: { fromPartition: () => ({ on: () => {}, off: () => {} }) },
  powerSaveBlocker: { start: () => 1, stop: () => {} }
}))
vi.mock('../telemetry', () => ({ track: () => {}, reportError: (err: unknown) => { throw err }, appLog: { error: () => {}, line: () => {} } }))
vi.mock('../settings', () => ({ getSettings: () => DEFAULT_SETTINGS, agentEnv: () => ({}), sessionVariableList: () => [], sessionSignIns: () => [], onSettingsChange: (changed: (settings: Settings) => void) => { onSettings.changed = changed; return () => {} }, applySettingsAction: () => {} }))
vi.mock('../settings/store', () => ({ getSettings: () => DEFAULT_SETTINGS }))
vi.mock('../../features/notifications/main', () => ({}))
const { updateMenu } = vi.hoisted(() => ({ updateMenu: vi.fn() }))
vi.mock('../shell/menu', () => ({ updateMenu }))
vi.mock('./store', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  loadSessions: (): StoredSession[] => [
    {
      meta: {
        id: 's1',
        // Named, so the launch does not delete it as blank.
        title: 'Checkout',
        project: root,
        cwd: root,
        files: 'session',
        environment: { id: 'default', name: 'Default' },
        createdAt: 0,
        updatedAt: Date.now(),
        chats: [
          { id: 'c1' as ChatId, sessionId: 's1', name: 'Chat 1', slot: 1, provider: 'claude', permissionMode: 'ask', model: 'm', effort: 'medium', status: 'idle', profile: 'builtin:qa', createdAt: 0, lastActiveAt: Date.now() }
        ],
        activeChat: 'c1' as ChatId
      },
      findings: [],
      artifacts: [],
      agentArtifacts: [],
      comments: [],
      fileComments: [],
      chats: { ['c1' as ChatId]: { items: [{ id: 'm1', kind: 'user', text: 'Hi', at: 0 }], attached: [] } }
    } as unknown as StoredSession
  ],
  saveSession: () => {},
  saveChat: () => {}
}))

const { SessionManager } = await import('./manager')
const { Session } = await import('./session')
const { configureApps } = await import('../../features/apps/main')
configureApps({ settings: () => DEFAULT_SETTINGS, folderArtifacts: () => [] } as unknown as Parameters<typeof configureApps>[0])
afterAll(() => rmSync(root, { recursive: true, force: true }))

it('a reloaded window has no session, browser or find target on screen; its sessions stay open', () => {
  const win = { isDestroyed: () => false, webContents: { send: () => {}, getZoomFactor: () => 1 } } as unknown as BrowserWindow
  const manager = new SessionManager(win, { closeTerminals: async () => {} })
  manager.activate('s1')
  manager.setFindAvailable(true)
  manager.browsers.setFullScreen(true)
  expect(manager.isActive('s1')).toBe(true)
  expect(updateMenu).toHaveBeenLastCalledWith(expect.objectContaining({ find: true }))

  manager.windowReloaded()
  expect(manager.isActive('s1')).toBe(false)
  expect(manager.browsers.fullScreen).toBe(false)
  expect(updateMenu).toHaveBeenLastCalledWith(expect.objectContaining({ find: false, page: false, fullScreen: false }))
  expect(manager.find('s1')).toBeDefined()
  manager.shutdown()
})

describe('the settings changed', () => {
  const win = { isDestroyed: () => false, webContents: { send: () => {}, getZoomFactor: () => 1 } } as unknown as BrowserWindow
  const project = (url: string | undefined, more: object = {}) => ({
    ...DEFAULT_SETTINGS,
    projects: { [root]: { environments: [{ id: 'default', name: 'Default', url }, { id: 'staging', name: 'Staging', url: 'https://staging.test' }], ...more } }
  })
  /** A session on the first of these settings, at `startUrl`. */
  function running(url: string | undefined, startUrl = url) {
    onSettings.changed(DEFAULT_SETTINGS)
    const manager = new SessionManager(win, { closeTerminals: async () => {} })
    const session = manager.find('s1')!
    onSettings.changed(project(url))
    if (startUrl) session.meta.startUrl = startUrl
    else delete session.meta.startUrl
    return { manager, session }
  }

  it('tells the open chats, whatever changed', () => {
    const { manager, session } = running(undefined)
    const told = vi.spyOn(session, 'briefingsChanged')
    onSettings.changed(project(undefined, { instructions: 'Be brief.' }))
    expect(told).toHaveBeenCalledOnce()
    manager.shutdown()
  })

  it("a session follows its environment's URL, its sign-ins with it, and is not bumped", () => {
    const { manager, session } = running('https://shop.test')
    const { updatedAt } = session.meta
    const signIns = vi.spyOn(session.browsers, 'syncSignIns')
    onSettings.changed(project(' https://new.shop.test '))
    expect(session.meta).toMatchObject({ startUrl: 'https://new.shop.test', updatedAt })
    expect(signIns).toHaveBeenCalled()
    onSettings.changed(project(''))
    expect(session.meta).not.toHaveProperty('startUrl')
    onSettings.changed(project('https://shop.test'))
    expect(session.meta.startUrl).toBe('https://shop.test')
    manager.shutdown()
  })

  it('a session started on another URL keeps its own', () => {
    const { manager, session } = running('https://shop.test', 'https://preview-12.shop.test')
    onSettings.changed(project('https://new.shop.test'))
    expect(session.meta.startUrl).toBe('https://preview-12.shop.test')
    manager.shutdown()
  })

  it('another environment edited, its own removed or the project forgotten: it stays where it is', () => {
    const { manager, session } = running('https://shop.test')
    onSettings.changed({ ...project('https://shop.test'), projects: { [root]: { environments: [{ id: 'default', name: 'Default', url: 'https://shop.test' }, { id: 'staging', name: 'Staging', url: 'https://other.test' }] } } })
    onSettings.changed({ ...DEFAULT_SETTINGS, projects: { [root]: { environments: [{ id: 'other', name: 'Other', url: 'https://other.test' }] } } })
    expect(session.meta.startUrl).toBe('https://shop.test')
    onSettings.changed(project('https://shop.test'))
    onSettings.changed(DEFAULT_SETTINGS)
    expect(session.meta.startUrl).toBe('https://shop.test')
    manager.shutdown()
  })
})

it('an agent that starts or stops working is told to the sessions in the same project folder', async () => {
  const win = { isDestroyed: () => false, webContents: { send: () => {}, getZoomFactor: () => 1 } } as unknown as BrowserWindow
  const manager = new SessionManager(win, { closeTerminals: async () => {} })
  const own = manager.find('s1')!
  const other = new Session({ ...own.data, meta: { ...own.meta, id: 's2', chats: structuredClone(own.meta.chats).map((c) => ({ ...c, id: 'c2' as ChatId })), activeChat: 'c2' as ChatId }, chats: {} }, manager)
  ;(manager as unknown as { add(session: unknown): void }).add(other)
  const [ownTold, otherTold] = [vi.spyOn(own, 'briefingsChanged'), vi.spyOn(other, 'briefingsChanged')]
  own.active.setStatus('running')
  expect(otherTold).toHaveBeenCalledOnce()
  expect(ownTold).not.toHaveBeenCalled()
  expect(other.active.context().briefing).toContain('"Checkout" (Claude Code)')
  own.active.setStatus('idle')
  expect(otherTold).toHaveBeenCalledTimes(2)
  manager.shutdown()
})

describe('No project', () => {
  const win = { isDestroyed: () => false, webContents: { send: () => {}, getZoomFactor: () => 1 } } as unknown as BrowserWindow
  const dir = join(root, 'no-project')
  beforeEach(() => vi.stubEnv('RENSHI_NO_PROJECT_DIR', dir))
  afterEach(() => vi.unstubAllEnvs())

  it('a session gets its own folder: no copy, no environment; ⌘N reuses it while blank; delete removes the folder', async () => {
    const manager = new SessionManager(win, { closeTerminals: async () => {} })
    const { meta, created } = await manager.quickStart({ project: NO_PROJECT })
    expect(created).toBe(true)
    expect(meta).toMatchObject({ project: NO_PROJECT, cwd: join(dir, meta.id), worktree: undefined, environment: undefined, title: 'New session' })
    expect(existsSync(meta.cwd)).toBe(true)
    expect((await manager.quickStart({ project: NO_PROJECT })).meta.id).toBe(meta.id)
    await manager.delete(meta.id)
    expect(existsSync(meta.cwd)).toBe(false)
    manager.shutdown()
  })

  it('a session whose folder is not inside the No-project folder leaves it on delete', async () => {
    const manager = new SessionManager(win, { closeTerminals: async () => {} })
    const meta = await manager.create({ project: NO_PROJECT })
    const elsewhere = mkdtempSync(join(tmpdir(), 'renshi-elsewhere-'))
    manager.find(meta.id)!.meta.cwd = elsewhere
    await manager.delete(meta.id)
    expect(existsSync(elsewhere)).toBe(true)
    rmSync(elsewhere, { recursive: true, force: true })
    manager.shutdown()
  })

  it('refuses to start inside a git repository, and leaves no folder', async () => {
    const repo = join(root, 'repo')
    mkdirSync(repo, { recursive: true })
    execFileSync('git', ['init', '-q'], { cwd: repo })
    vi.stubEnv('RENSHI_NO_PROJECT_DIR', join(repo, 'no-project'))
    const manager = new SessionManager(win, { closeTerminals: async () => {} })
    await expect(manager.create({ project: NO_PROJECT })).rejects.toThrow('is inside a git repository.')
    expect(readdirSync(join(repo, 'no-project'))).toEqual([])
    manager.shutdown()
  })

  it('is never a project to adopt, remove or move', async () => {
    const manager = new SessionManager(win, { closeTerminals: async () => {} })
    const meta = await manager.create({ project: NO_PROJECT })
    await expect(manager.removeProject(NO_PROJECT)).rejects.toThrow('cannot be removed')
    await expect(manager.reconfigure(meta.id, { worktree: true })).rejects.toThrow('No project')
    const { adoptLegacyFolders } = await import('../projects/projects')
    await adoptLegacyFolders([NO_PROJECT])
    expect(manager.projects().some((p) => p.path === NO_PROJECT)).toBe(false)
    manager.shutdown()
  })
})
