import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { BrowserWindow } from 'electron'
import type { Settings } from '../../shared/app-settings'
import type { AppObject } from '../../features/apps/shared'
import type { ChatId } from '../../shared/core/ids'
import type { Project, ProjectSettings } from '../../shared/core/projects'
import type { SessionMeta } from '../../shared/core/sessions'
import { FILES_FOLDER } from '../../shared/core/legacy-names'
import { DEFAULT_SETTINGS } from '../../shared/settings'

/**
 * A session before its first message (sessions/CLAUDE.md, Draft sessions), through the real manager, sessions and
 * store, on real folders and git repositories. Electron, telemetry, settings and the agent's process are fakes.
 */

const root = mkdtempSync(join(tmpdir(), 'renshi-drafts-'))
let userData = ''
vi.mock('electron', () => ({
  app: { getPath: () => userData, getAppPath: () => root, isPackaged: false, getVersion: () => '0' },
  session: { fromPartition: () => ({ on: () => {}, off: () => {} }) },
  Notification: { isSupported: () => false },
  powerSaveBlocker: { start: () => 1, stop: () => {} }
}))
const { tracked } = vi.hoisted(() => ({ tracked: [] as Array<[string, unknown]> }))
vi.mock('../telemetry', () => ({
  track: (event: string, properties: unknown) => void tracked.push([event, properties]),
  reportError: (err: unknown) => {
    throw err
  },
  appLog: { error: () => {}, line: () => {} }
}))
const state = vi.hoisted(() => ({ settings: {} as Settings, projects: new Map<string, Project>() }))
vi.mock('../settings/store', () => ({ getSettings: () => state.settings }))
vi.mock('../settings', async (importOriginal) => ({ ...(await importOriginal<object>()), getSettings: () => state.settings, onSettingsChange: () => () => {}, applySettingsAction: () => {} }))
vi.mock('../projects/projects', () => ({
  getProject: (path: string) => state.projects.get(path),
  listProjects: () => [...state.projects.values()],
  forgetProject: (path: string) => state.projects.delete(path),
  adoptLegacyFolders: async () => {},
  workspacesDir: () => join(root, 'workspaces')
}))
vi.mock('../../features/notifications/main', () => ({}))
vi.mock('../shell/menu', () => ({ updateMenu: () => {} }))
vi.mock('../../features/agents/main', async (importOriginal) => ({ ...(await importOriginal<object>()), titleFromMessage: async () => null }))

// An app's own server is not run: only what it would be told.
const { told } = vi.hoisted(() => ({ told: [] as Array<{ id: string; title: string }> }))
vi.mock('../../features/apps/main/apps', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  appItemOrigin: () => ({ app: { name: 'Linear' } }),
  tellAppOfSession: async (_app: unknown, _item: unknown, session: { id: string; title: string }) => void told.push(session)
}))

const { configureApps } = await import('../../features/apps/main')
configureApps({ settings: () => state.settings, ownPorts: () => [], sessions: () => [], projects: () => [] } as unknown as Parameters<typeof configureApps>[0])
const { setHistoryRoot } = await import('../../features/browsers/main')
setHistoryRoot(join(root, 'history'))
const { SessionManager } = await import('./manager')
const { flushSessions } = await import('./store')

type Event = { type: string; meta?: SessionMeta; sessionId?: string }
let events: Event[] = []
const managers: InstanceType<typeof SessionManager>[] = []
/** A launch of the app over the same data folder. */
function launch() {
  const win = { isDestroyed: () => false, isFocused: () => true, webContents: { send: (_: string, e: Event) => events.push(structuredClone(e)), getZoomFactor: () => 1 } } as unknown as BrowserWindow
  const manager = new SessionManager(win, { closeTerminals: async () => {} })
  managers.push(manager)
  return manager
}

const git = (cwd: string, ...args: string[]) =>
  execFileSync('git', ['-C', cwd, '-c', 'user.name=T', '-c', 'user.email=t@example.com', ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim()

let count = 0
/** A project's folder: a repository with a commit unless `git` is false. */
function project(name: string, { git: isGit = true, settings = {} as ProjectSettings } = {}): string {
  const path = join(root, `p${count}`, name)
  mkdirSync(join(path, 'src'), { recursive: true })
  writeFileSync(join(path, 'src', 'login.ts'), 'export {}\n')
  if (isGit) {
    git(path, 'init', '-b', 'main')
    git(path, 'add', '.')
    git(path, 'commit', '-m', 'First')
  }
  state.projects.set(path, { path, name, addedAt: 0, git: isGit })
  state.settings.projects[path] = settings
  return path
}

const branches = (path: string) => git(path, 'branch', '--format=%(refname:short)').split('\n')
const staged = (id: string) => join(userData, 'session-drafts', FILES_FOLDER, 'sessions', id)
const savedSessions = () => {
  flushSessions()
  return existsSync(join(userData, 'sessions')) ? readdirSync(join(userData, 'sessions')) : []
}
const item: AppObject = { title: 'Coupon applied twice', key: 'ACM-1', text: 'Steps', source: { kind: 'installation', installationId: 'i1' } } as unknown as AppObject

beforeEach(() => {
  count++
  userData = join(root, `data${count}`)
  events = []
  tracked.length = 0
  told.length = 0
  state.projects.clear()
  state.settings = { ...structuredClone(DEFAULT_SETTINGS), branchPrefix: 'none', projects: {} }
})
afterEach(() => {
  for (const manager of managers.splice(0)) manager.shutdown()
})
afterAll(() => rmSync(root, { recursive: true, force: true }))

describe('a draft', () => {
  it('writes nothing in the project, makes no branch and no saved session, and is not listed', async () => {
    const app = project('app')
    const manager = launch()
    const meta = await manager.drafts.create({ project: app, model: 'claude-opus-5-5' })
    const chatId = meta.activeChat
    expect(meta).toMatchObject({ project: app, cwd: app, title: 'New session', draft: { separate: true, git: true } })
    expect(meta.worktree).toBeUndefined()
    manager.activate(meta.id)
    const session = manager.chatSession(chatId)
    await session.uploads.add(chatId, [{ text: 'A long paste' }])
    session.projectFiles.attach(chatId, join(app, 'src', 'login.ts'))
    session.apps.attach(chatId, item)
    manager.chat(chatId).configure({ permissionMode: 'ask' })

    expect(git(app, 'status', '--porcelain', '--ignored')).toBe('')
    expect(branches(app)).toEqual(['main'])
    expect(savedSessions()).toEqual([])
    expect(manager.list()).toEqual([])
    expect(manager.has(meta.id)).toBe(false)
    expect(manager.find(meta.id)).toBeUndefined()
    expect(() => manager.session(meta.id)).toThrow('no longer exists')
    expect(() => manager.sessionOfChat(chatId)).toThrow('no longer exists')
    expect(tracked).toEqual([])
    expect(told).toEqual([])
  })

  it('takes attachments, finds the project’s files and commands, and shows them when opened again', async () => {
    const app = project('app')
    mkdirSync(join(app, '.claude', 'commands'), { recursive: true })
    writeFileSync(join(app, '.claude', 'commands', 'ship.md'), 'Ship it')
    const manager = launch()
    const { id, activeChat: chatId } = await manager.drafts.create({ project: app, provider: 'claude' })
    const session = manager.chatSession(chatId)
    const [upload] = await session.uploads.add(chatId, [{ text: 'A long paste' }])
    expect(session.uploads.get(upload).path.startsWith(staged(id))).toBe(true)
    expect(readFileSync(session.uploads.target(upload).path, 'utf8')).toBe('A long paste')
    expect((await session.projectFiles.search('login')).map((f) => f.file)).toContain('src/login.ts')
    expect((await manager.chat(chatId).commands()).map((c) => c.name)).toContain('ship')
    expect(manager.get(id)).toMatchObject({ artifacts: [{ id: upload }], chats: { [chatId]: { attached: [upload] } } })
  })

  it('in another project keeps its agent, model, profile and uploads, not its environment, branch choice or files of the old one', async () => {
    const shop = project('shop', { settings: { environments: [{ id: 'default', name: 'Default' }, { id: 'staging', name: 'Staging', url: 'https://staging.example.com' }] } as ProjectSettings })
    const notes = project('notes', { git: false })
    const manager = launch()
    const meta = await manager.drafts.create({ project: shop, provider: 'codex', model: 'gpt-5.5', profile: 'none', environment: 'staging', worktree: false })
    expect(meta).toMatchObject({ environment: { id: 'staging' }, startUrl: 'https://staging.example.com', draft: { separate: false, git: true } })
    const chatId = meta.activeChat
    const session = manager.chatSession(chatId)
    const [upload] = await session.uploads.add(chatId, [{ text: 'Kept' }])
    session.projectFiles.attach(chatId, join(shop, 'src', 'login.ts'))
    const before = structuredClone(meta.chats[0])

    const moved = await manager.drafts.move(meta.id, notes)
    expect(moved).toMatchObject({ id: meta.id, project: notes, cwd: notes, environment: { name: 'Default' }, draft: { separate: false, git: false } })
    expect(moved.startUrl).toBeUndefined()
    expect(moved.chats[0]).toMatchObject({ id: chatId, provider: 'codex', model: before.model, profile: 'none', permissionMode: before.permissionMode })
    expect(session.attachables.list.map((a) => a.id)).toEqual([upload])
    expect(manager.chat(chatId).attached).toEqual([upload])
    expect(events.filter((e) => e.type === 'sessions:meta').at(-1)?.meta).toMatchObject({ project: notes, draft: {} })
  })

  it('its environment and branch choice change at once, in memory', async () => {
    const shop = project('shop', { settings: { environments: [{ id: 'default', name: 'Default' }, { id: 'staging', name: 'Staging' }] } as ProjectSettings })
    const manager = launch()
    const { id } = await manager.drafts.create({ project: shop })
    expect(await manager.reconfigure(id, { worktree: false })).toMatchObject({ id, draft: { separate: false }, environment: { id: 'default' } })
    expect(await manager.reconfigure(id, { environment: 'staging' })).toMatchObject({ id, draft: { separate: false }, environment: { id: 'staging' } })
    await expect(manager.reconfigure(id, { environment: 'gone' })).rejects.toThrow('That environment no longer exists')
    expect(branches(shop)).toEqual(['main'])
  })

  it('a repository with no commit offers no branch', async () => {
    const empty = project('empty', { git: false })
    git(empty, 'init')
    state.projects.set(empty, { path: empty, name: 'empty', addedAt: 0, git: true })
    expect((await launch().drafts.create({ project: empty })).draft).toEqual({ separate: false, git: false })
  })

  it('dropped, or its project removed, it leaves nothing; only the second tells the window', async () => {
    const app = project('app')
    const manager = launch()
    const a = await manager.drafts.create({ project: app })
    const b = await manager.drafts.create({ project: app })
    for (const d of [a, b]) await manager.chatSession(d.activeChat).uploads.add(d.activeChat, [{ text: 'x' }])
    manager.drafts.discard(a.id)
    expect(existsSync(staged(a.id))).toBe(false)
    expect(() => manager.chat(a.activeChat as ChatId)).toThrow()
    await manager.removeProject(app)
    expect(existsSync(staged(b.id))).toBe(false)
    expect(events.filter((e) => e.type === 'sessions:deleted').map((e) => e.sessionId)).toEqual([b.id])
  })

  it('a launch empties what the last one staged', async () => {
    const app = project('app')
    const manager = launch()
    const { id, activeChat } = await manager.drafts.create({ project: app })
    await manager.chatSession(activeChat).uploads.add(activeChat, [{ text: 'x' }])
    launch()
    expect(existsSync(staged(id))).toBe(false)
  })
})
