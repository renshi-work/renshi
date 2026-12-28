import { execFileSync } from 'node:child_process'
import { EventEmitter } from 'node:events'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { BrowserWindow } from 'electron'
import type { RoutineCenter } from '../../features/routines/main'
import type { Settings } from '../../shared/app-settings'
import type { AppObject } from '../../features/apps/shared'
import type { RunnerHost } from '../../features/agents/main'
import type { FakeRunner } from '../chats/test-host'
import type { Clip } from '../../features/captures/shared'
import type { BrowserId, ChatId } from '../../shared/core/ids'
import type { Project, ProjectSettings } from '../../shared/core/projects'
import type { SessionMeta } from '../../shared/core/sessions'
import type { TranscriptItem } from '../../shared/core/transcript'
import { NO_PROJECT } from '../../shared/core/no-project'
import { FILES_FOLDER } from '../../shared/core/legacy-names'
import { DEFAULT_SETTINGS } from '../../shared/settings'

/**
 * A session before its first message (sessions/CLAUDE.md, Draft sessions), through the real manager, sessions and
 * store, on real folders and git repositories. Electron, telemetry, settings and the agent's process are fakes.
 */

const root = mkdtempSync(join(tmpdir(), 'renshi-drafts-'))
let userData = ''
let workspaces = ''
let noProject = ''
/** Each partition's `will-download` listener, and the partitions whose storage was cleared. */
const partitions = vi.hoisted(() => ({ downloads: new Map<string, (event: unknown, item: unknown, wc: unknown) => void>(), cleared: [] as string[] }))
vi.mock('electron', () => ({
  app: { getPath: () => userData, getAppPath: () => root, isPackaged: false, getVersion: () => '0', getLocale: () => 'en-US' },
  session: {
    fromPartition: (partition: string) => ({
      on: (_: string, listener: (event: unknown, item: unknown, wc: unknown) => void) => void partitions.downloads.set(partition, listener),
      off: () => void partitions.downloads.delete(partition),
      clearStorageData: async () => void partitions.cleared.push(partition),
      clearAuthCache: async () => {},
      availableSpellCheckerLanguages: [],
      getSpellCheckerLanguages: () => [],
      setSpellCheckerLanguages: () => {}
    })
  },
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
  workspacesDir: () => workspaces,
  noProjectDir: () => noProject
}))
vi.mock('../../features/notifications/main', () => ({}))
/** A browser's tab: a stand-in, Electron's views are not here. */
vi.mock('../../features/browsers/main/browser', () => ({
  BrowserController: class {
    url = ''
    view = { webContents: { isDestroyed: () => false, getURL: () => this.url }, setVisible: () => {}, setBounds: () => {} }
    captures = { cancelPick: () => {} }
    constructor(readonly id: string) {}
    async navigate(url: string) {
      this.url = url
    }
    setAgent() {}
    state() {
      return { url: this.url, title: 'Inbox' }
    }
    tab() {
      return { id: this.id, title: 'Inbox', url: this.url }
    }
    dispose() {}
  }
}))
vi.mock('../shell/menu', () => ({ updateMenu: () => {} }))
const { runners } = vi.hoisted(() => ({ runners: [] as FakeRunner[] }))
vi.mock('../../features/agents/main', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  titleFromMessage: async () => null,
  connectionFingerprint: () => '',
  agentVersion: () => undefined,
  createRunner: (_: unknown, host: RunnerHost) => {
    const runner = fakeRunner(host)
    runners.push(runner)
    return runner
  }
}))

// An app's own server is not run: only what it would be told.
const { told } = vi.hoisted(() => ({ told: [] as Array<{ id: string; title: string }> }))
vi.mock('../../features/apps/main/apps', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  appItemOrigin: () => ({ app: { name: 'Linear' } }),
  tellAppOfSession: async (_app: unknown, _item: unknown, session: { id: string; title: string }) => void told.push(session)
}))

const { configureApps } = await import('../../features/apps/main')
configureApps({ settings: () => state.settings, folderArtifacts: () => [], ownPorts: () => [], sessions: () => [], projects: () => [] } as unknown as Parameters<typeof configureApps>[0])
const { setHistoryRoot } = await import('../../features/browsers/main')
setHistoryRoot(join(root, 'history'))
const { BOX, fakeRunner } = await import('../chats/test-host')
const { SessionManager } = await import('./manager')
const { flushSessions } = await import('./store')

type Event = { type: string; meta?: SessionMeta; sessionId?: string }
let events: Event[] = []
const managers: InstanceType<typeof SessionManager>[] = []
/** A launch of the app over the same data folder. */
function launch() {
  const win = { isDestroyed: () => false, isFocused: () => true, isVisible: () => true, contentView: { addChildView: () => {}, removeChildView: () => {} }, webContents: { send: (_: string, e: Event) => events.push(structuredClone(e)), getZoomFactor: () => 1 } } as unknown as BrowserWindow
  const manager = new SessionManager(win, { closeTerminals: async () => {}, routines: {} as RoutineCenter })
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
  workspaces = join(root, `w${count}`)
  noProject = join(root, `n${count}`)
  events = []
  tracked.length = 0
  told.length = 0
  runners.length = 0
  state.projects.clear()
  // A model picked: no chat here waits for an agent's list.
  const settings = structuredClone(DEFAULT_SETTINGS)
  settings.agents.claude = { model: 'claude-opus-5-5', effort: 'medium' }
  state.settings = { ...settings, branchPrefix: 'none', projects: {} }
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

  it('keeps a base picked for its copy across an environment change; the project folder or the default drops it', async () => {
    const shop = project('shop', { settings: { environments: [{ id: 'default', name: 'Default' }, { id: 'staging', name: 'Staging' }] } as ProjectSettings })
    git(shop, 'branch', 'release')
    const manager = launch()
    const { id } = await manager.drafts.create({ project: shop, worktree: false })
    expect(await manager.reconfigure(id, { worktree: true, copy: { base: 'release' } })).toMatchObject({ draft: { separate: true, copy: { base: 'release' } } })
    expect(await manager.reconfigure(id, { environment: 'staging' })).toMatchObject({ environment: { id: 'staging' }, draft: { separate: true, copy: { base: 'release' } } })
    expect((await manager.reconfigure(id, { worktree: false })).draft).toEqual({ separate: false, git: true })
    expect((await manager.reconfigure(id, { copy: { base: 'release' } })).draft).toEqual({ separate: true, git: true, copy: { base: 'release' } })
    expect((await manager.reconfigure(id, { copy: {} })).draft).toEqual({ separate: true, git: true })
    expect(branches(shop)).toEqual(['main', 'release'])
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

describe("a draft's first message", () => {
  type Manager = ReturnType<typeof launch>
  /** A draft with an upload, a reference to a project file and an app's item, and its ways in. */
  async function written(path: string, manager: Manager = launch(), opts: { worktree?: boolean } = {}) {
    const meta = await manager.drafts.create({ project: path, provider: 'claude', ...opts })
    const chatId = meta.activeChat
    const session = manager.chatSession(chatId)
    const [upload] = await session.uploads.add(chatId, [{ text: 'A long paste' }])
    const ref = session.projectFiles.attach(chatId, join(path, 'src', 'login.ts'))
    const parts = [{ text: 'Fix the coupon ' }, { artifactId: upload }, { artifactId: ref }]
    return { manager, meta, id: meta.id, chatId, session, chat: manager.chat(chatId), upload, ref, parts }
  }
  const rows = (items: TranscriptItem[]) => items.flatMap((i) => (i.kind === 'user' ? ['user'] : i.kind === 'tool' ? [i.name] : []))
  const folders = () => (existsSync(workspaces) ? readdirSync(workspaces, { recursive: true }).length : 0)
  const worktrees = (path: string) => git(path, 'worktree', 'list').split('\n').length
  /** The same place in the draft's chat as before Send, with nothing made. */
  function nothingMade(d: Awaited<ReturnType<typeof written>>, path: string) {
    expect(branches(path)).toEqual(['main'])
    expect(worktrees(path)).toBe(1)
    expect(d.manager.list()).toEqual([])
    expect(savedSessions()).toEqual([])
    expect(d.manager.drafts.has(d.id)).toBe(true)
    expect(d.chat.items).toEqual([])
    expect(d.chat.attached).toEqual([d.upload, d.ref])
    expect(d.session.uploads.get(d.upload).path.startsWith(staged(d.id))).toBe(true)
    expect(readFileSync(d.session.uploads.get(d.upload).path, 'utf8')).toBe('A long paste')
    expect(existsSync(join(staged(d.id), 'message.json'))).toBe(false)
    expect(tracked.filter(([e]) => e === 'session_created')).toEqual([])
  }

  it('makes the session: its branch, its copy with the attachments, its setup script, then the agent', async () => {
    const app = project('app', { settings: { setupScript: 'echo ready' } as ProjectSettings })
    const d = await written(app)
    d.session.apps.attach(d.chatId, item)
    expect(told).toEqual([])
    await d.chat.send(d.parts, BOX)

    const [meta] = d.manager.list()
    expect(meta).toMatchObject({ id: d.id, activeChat: d.chatId, title: 'Fix the coupon', worktree: { branch: 'fix-the-coupon', base: 'main' }, project: app })
    expect(meta.draft).toBeUndefined()
    expect(d.manager.drafts.has(d.id)).toBe(false)
    expect(git(meta.cwd, 'branch', '--show-current')).toBe('fix-the-coupon')
    expect(rows(d.chat.items)).toEqual(['user', 'New branch', 'Setup script'])
    const branch = d.chat.items[1]
    expect(branch).toMatchObject({ status: 'done', input: { name: 'fix-the-coupon' }, output: `Started from main at ${git(app, 'rev-parse', '--short', 'main')} First.` })
    expect(d.chat.items[2]).toMatchObject({ status: 'done', output: expect.stringContaining('ready') })

    // Every path is the copy's: the item, the ledger, the records on disk and the prompt.
    const upload = d.session.uploads.get(d.upload)
    expect(upload.path.startsWith(meta.cwd)).toBe(true)
    expect(readFileSync(upload.path, 'utf8')).toBe('A long paste')
    expect(readFileSync(join(upload.dir, 'upload.json'), 'utf8')).toContain(JSON.stringify(upload.path))
    expect(d.session.attachables.find(d.ref)).toMatchObject({ path: join(meta.cwd, 'src', 'login.ts') })
    const everything = JSON.stringify([d.chat.items, d.session.data, runners[0].sent])
    expect(everything).not.toContain('session-drafts')
    expect(runners[0].sent).toHaveLength(1)
    expect(runners[0].sent[0].text).toContain(upload.path.slice(meta.cwd.length + 1))
    expect(existsSync(staged(d.id))).toBe(false)
    expect(savedSessions().some((f) => f.startsWith(d.id))).toBe(true)
    expect(tracked.filter(([e]) => e === 'session_created')).toEqual([['session_created', expect.objectContaining({ cli: 'claude', session_id: d.id, by: 'user' })]])
    // Its message starts the session; the paste, the file and the app's item go with it.
    expect(tracked.filter(([e]) => e === 'message_sent')).toEqual([
      ['message_sent', expect.objectContaining({ by: 'user', sent_via: 'message_box', starts_session: true, starts_chat: true, queued: false, attachment_count: 3 })]
    ])
    expect(told).toEqual([expect.objectContaining({ id: d.id })])
  })

  it('a base picked for the copy is where its new branch starts, and the row says so', async () => {
    const app = project('app')
    git(app, 'checkout', '-q', '-b', 'release')
    git(app, 'commit', '--allow-empty', '-m', 'Release work')
    git(app, 'checkout', '-q', 'main')
    const d = await written(app)
    await d.manager.reconfigure(d.id, { copy: { base: 'release' } })
    await d.chat.send(d.parts, BOX)
    const [meta] = d.manager.list()
    expect(meta.worktree).toMatchObject({ branch: 'fix-the-coupon', base: 'release', baseChosen: true })
    expect(git(meta.cwd, 'log', '-1', '--format=%s')).toBe('Release work')
    expect(d.chat.items[1]).toMatchObject({ name: 'New branch', output: `Started from release at ${git(app, 'rev-parse', '--short', 'release')} Release work.` })
    expect(git(app, 'branch', '--show-current')).toBe('main')
  })

  it('a picked base gone by the first message fails in plain words and leaves the draft and its choice', async () => {
    const app = project('app')
    git(app, 'branch', 'short-lived')
    const d = await written(app)
    await d.manager.reconfigure(d.id, { copy: { base: 'short-lived' } })
    git(app, 'branch', '-D', 'short-lived')
    await expect(d.chat.send(d.parts, BOX)).rejects.toThrow('The branch short-lived to start from no longer exists. Choose another one.')
    nothingMade(d, app)
    expect(d.meta.draft?.copy).toEqual({ base: 'short-lived' })
  })

  it('an existing branch is picked up in its own copy: the project folder and the branch stay as they were', async () => {
    const app = project('app')
    git(app, 'branch', 'feature/cart')
    const d = await written(app)
    await d.manager.reconfigure(d.id, { copy: { existing: 'feature/cart' } })
    expect(d.meta.draft).toEqual({ separate: true, git: true, copy: { existing: 'feature/cart' } })
    await d.chat.send(d.parts, BOX)
    const [meta] = d.manager.list()
    expect(meta.worktree).toEqual({ branch: 'feature/cart', base: 'main', existing: true })
    expect(git(meta.cwd, 'branch', '--show-current')).toBe('feature/cart')
    expect(git(app, 'branch', '--show-current')).toBe('main')
    expect(rows(d.chat.items)).toEqual(['user', 'Existing branch'])
    expect(d.chat.items[1]).toMatchObject({ status: 'done', input: { name: 'feature/cart' }, output: `Picked up feature/cart at ${git(app, 'rev-parse', '--short', 'feature/cart')} First.` })
    // Named after the session as usual, the branch is not renamed.
    expect(branches(app)).toEqual(['feature/cart', 'main'])
    expect(meta.title).toBe('Fix the coupon')
  })

  it('an existing branch taken meanwhile fails in plain words, keeping the draft, its choice and the branch', async () => {
    const app = project('app')
    git(app, 'branch', 'develop')
    const d = await written(app)
    await d.manager.reconfigure(d.id, { copy: { existing: 'develop' } })
    const elsewhere = join(root, `elsewhere${count}`)
    git(app, 'worktree', 'add', elsewhere, 'develop')
    const failed = await d.chat.send(d.parts, BOX).then(() => undefined, (e: Error) => e)
    expect(failed?.message).toMatch(/^develop is now open in .*elsewhere\d+, so this session cannot pick it up\. Choose another branch\.$/)
    expect(d.manager.drafts.has(d.id)).toBe(true)
    expect(d.meta.draft?.copy).toEqual({ existing: 'develop' })
    expect(d.chat.items).toEqual([])
    expect(branches(app)).toEqual(['develop', 'main'])
    expect(folders()).toBe(0)
  })

  it('the second of two drafts on the same existing branch hears which session has it', async () => {
    const app = project('app')
    git(app, 'branch', 'shared')
    const manager = launch()
    const a = await written(app, manager)
    const b = await written(app, manager)
    for (const d of [a, b]) await manager.reconfigure(d.id, { copy: { existing: 'shared' } })
    await a.chat.send(a.parts, BOX)
    await expect(b.chat.send(b.parts, BOX)).rejects.toThrow('shared is now open in the session “Fix the coupon”, so this session cannot pick it up. Choose another branch.')
    expect(branches(app)).toEqual(['main', 'shared'])
  })

  it("knows its folder's Playwright configs before its first message: the copy's, and the tabs stay", async () => {
    const app = project('app')
    // On the branch the copy starts from, five folders down; gone from the project folder's working copy.
    const deep = join('envs', 'dev', 'app', 'tests', 'e2e', 'playwright.config.ts')
    mkdirSync(join(app, 'envs', 'dev', 'app', 'tests', 'e2e'), { recursive: true })
    writeFileSync(join(app, deep), 'export default {}\n')
    git(app, 'add', '.')
    git(app, 'commit', '-m', 'Tests')
    rmSync(join(app, 'envs'), { recursive: true })
    const d = await written(app)
    await d.chat.send(d.parts, BOX)
    expect(d.meta.cwd).not.toBe(app)
    expect(d.meta.tests).toEqual({ framework: 'playwright', configs: [deep] })
    // Sent after them (the briefing names the config while the built-in tests stand in for the Testing app).
    expect(runners[0].sent).toHaveLength(1)
    // The window never saw it placed without them (its test tabs would close).
    const placed = events.filter((e) => e.type === 'sessions:meta' && e.meta?.id === d.id && !e.meta.draft)
    expect(placed.length).toBeGreaterThan(0)
    expect(placed.every((e) => e.meta?.tests?.configs[0] === deep)).toBe(true)

    // Made at once ("Edit with the agent", a routine): the same, before its first message goes.
    const created = await d.manager.create({ project: app, worktree: false, prompt: 'Run the tests' })
    expect(created.tests).toBeUndefined()
    writeFileSync(join(app, 'playwright.config.ts'), 'export default {}\n')
    const again = await d.manager.create({ project: app, worktree: false, prompt: 'Run the tests' })
    expect(again.tests).toEqual({ framework: 'playwright', configs: ['playwright.config.ts'] })
  })

  it('a file never committed keeps its path in the project folder', async () => {
    const app = project('app')
    const d = await written(app)
    writeFileSync(join(app, 'notes.txt'), 'local')
    const ref = d.session.projectFiles.attach(d.chatId, join(app, 'notes.txt'))
    await d.chat.send([{ text: 'Read ' }, { artifactId: ref }], BOX)
    expect(d.session.attachables.find(ref)).toMatchObject({ path: join(app, 'notes.txt') })
  })

  it('on the current branch, or without git, it makes no branch and adds no row', async () => {
    const app = project('app')
    const plain = project('plain', { git: false })
    const manager = launch()
    for (const d of [await written(app, manager, { worktree: false }), await written(plain, manager)]) {
      await d.chat.send(d.parts, BOX)
      expect(rows(d.chat.items)).toEqual(['user'])
      const { project: path, cwd, worktree } = d.meta
      expect(cwd).toBe(path)
      expect(worktree).toBeUndefined()
      expect(d.session.uploads.get(d.upload).path.startsWith(path)).toBe(true)
    }
    expect(branches(app)).toEqual(['main'])
  })

  it('with the branch names left alone, the branch keeps its generated name', async () => {
    const app = project('app')
    state.settings.renameBranches = false
    const d = await written(app)
    await d.chat.send(d.parts, BOX)
    expect(d.meta.worktree?.branch).not.toContain('coupon')
    expect(branches(app)).toContain(d.meta.worktree?.branch)
  })

  it('a copy that cannot be made leaves nothing and gives everything back; the next Send works', async () => {
    const app = project('app')
    const d = await written(app)
    const good = workspaces
    writeFileSync(join(root, `file${count}`), '')
    workspaces = join(root, `file${count}`, 'in')
    const failed = await d.chat.send(d.parts, BOX).then(() => undefined, (e: Error) => e)
    expect(failed?.message).toMatch(/\S/)
    expect(failed?.message).not.toContain('Could not create the separate copy')
    nothingMade(d, app)
    expect(events.filter((e) => e.type === 'chats:state')).toHaveLength(1)
    workspaces = good
    await d.chat.send(d.parts, BOX)
    expect(d.manager.list()).toHaveLength(1)
    expect(rows(d.chat.items)).toEqual(['user', 'New branch'])
  })

  it('attachments that cannot be copied, or a session that cannot be saved, leave nothing either', async () => {
    const app = project('app')
    const d = await written(app)
    // The session's chats cannot be written: a file has their folder's name.
    mkdirSync(join(userData, 'sessions'), { recursive: true })
    writeFileSync(join(userData, 'sessions', d.id), '')
    await expect(d.chat.send(d.parts, BOX)).rejects.toThrow()
    nothingMade(d, app)
    const spy = vi.spyOn(d.session.uploads, 'copied').mockRejectedValueOnce(new Error('ENOSPC'))
    await expect(d.chat.send(d.parts, BOX)).rejects.toThrow('ENOSPC')
    spy.mockRestore()
    nothingMade(d, app)
    expect(folders()).toBeLessThanOrEqual(1)
    await d.chat.send(d.parts, BOX)
    expect(d.manager.list()).toHaveLength(1)
  })

  it('what is attached while the session is made lands in its folder, for the next message', async () => {
    const app = project('app')
    const d = await written(app)
    const sending = d.chat.send(d.parts, BOX)
    const ref = d.session.projectFiles.attach(d.chatId, join(app, 'src'))
    const [late] = await d.session.uploads.add(d.chatId, [{ text: 'Late' }])
    await sending
    expect(d.session.uploads.get(late).path.startsWith(d.meta.cwd)).toBe(true)
    expect(readFileSync(d.session.uploads.get(late).path, 'utf8')).toBe('Late')
    expect(d.chat.attached).toEqual(expect.arrayContaining([late, ref]))
    expect(d.session.attachables.list.every((a) => existsSync(a.dir))).toBe(true)
  })

  it('a URL edited while the session is made is the one it starts on', async () => {
    const environment = { id: 'staging', name: 'Staging', url: 'https://old.example.com' }
    const app = project('app', { settings: { environments: [environment] } as ProjectSettings })
    const d = await written(app)
    const sending = d.chat.send(d.parts, BOX)
    state.settings.projects[app] = { environments: [{ ...environment, url: 'https://new.example.com' }] } as ProjectSettings
    await sending
    expect(d.meta).toMatchObject({ environment: { id: 'staging' }, startUrl: 'https://new.example.com' })
  })

  it('two Sends make one session', async () => {
    const app = project('app')
    const d = await written(app)
    const results = await Promise.allSettled([d.chat.send(d.parts, BOX), d.chat.send(d.parts, BOX)])
    expect(results.map((r) => r.status)).toEqual(['fulfilled', 'rejected'])
    expect(d.manager.list()).toHaveLength(1)
    expect(branches(app)).toHaveLength(2)
  })

  it('an app that stopped during the creation gives the message back at launch, its copy removed', async () => {
    const app = project('app')
    const d = await written(app)
    // As the copy exists and nothing is saved yet: the window closes there.
    const copied = vi.spyOn(d.session.uploads, 'copied').mockImplementation(async () => d.manager.shutdown())
    managers.splice(0)
    await expect(d.chat.send(d.parts, BOX)).rejects.toThrow()
    copied.mockRestore()
    const message = readFileSync(join(staged(d.id), 'message.json'), 'utf8')
    // A harder stop: not even the undo ran.
    const { copy } = JSON.parse(message) as { copy: { branch: string; cwd: string } }
    git(app, 'worktree', 'add', '-b', copy.branch, copy.cwd, 'main')

    const next = launch()
    const [back] = await next.drafts.returned()
    expect(back).toMatchObject({ meta: { id: d.id, project: app, draft: { separate: true } }, parts: d.parts })
    expect(branches(app)).toEqual(['main'])
    expect(existsSync(copy.cwd)).toBe(false)
    expect(next.get(d.id)).toMatchObject({ chats: { [d.chatId]: { items: [], attached: [d.upload, d.ref] } } })
    await next.chat(d.chatId).send(back.parts, BOX)
    expect(next.list()).toMatchObject([{ id: d.id }])
    expect(await next.drafts.returned()).toEqual([])
  })

  it('at launch, nothing but that unfinished copy is removed from where it was to be', async () => {
    const app = project('app')
    const cases: { name: string; make: (cwd: string, branch: string) => void; kept: boolean; branch: boolean }[] = [
      { name: 'a folder of files', make: (cwd, branch) => (mkdirSync(cwd), git(app, 'branch', branch)), kept: true, branch: true },
      { name: 'a worktree on another branch', make: (cwd, branch) => (git(app, 'branch', branch), git(app, 'worktree', 'add', '-b', 'other', cwd, 'main')), kept: true, branch: true },
      { name: 'the copy, changed since', make: (cwd, branch) => git(app, 'worktree', 'add', '-b', branch, cwd, 'main'), kept: true, branch: true },
      { name: 'the empty folder claimed for it', make: (cwd) => mkdirSync(cwd), kept: false, branch: false },
      { name: 'git stopped while making it', make: (cwd, branch) => (git(app, 'worktree', 'add', '-b', branch, cwd, 'main'), rmSync(join(cwd, 'src'), { recursive: true }), git(app, 'worktree', 'lock', '--reason', 'initializing', cwd)), kept: false, branch: false }
    ]
    for (const [i, { name, make, kept, branch }] of cases.entries()) {
      const id = `stopped-${i}`
      const copy = { cwd: join(root, `left${count}-${i}`), branch: `left-${i}`, base: 'main' }
      make(copy.cwd, copy.branch)
      if (kept) writeFileSync(join(copy.cwd, 'work.txt'), 'Mine')
      const d = await written(app)
      mkdirSync(staged(id), { recursive: true })
      writeFileSync(join(staged(id), 'message.json'), JSON.stringify({ version: 1, meta: { ...d.meta, id }, parts: d.parts, attachables: [], copy }))
      await launch().drafts.returned()
      expect.soft(existsSync(copy.cwd), name).toBe(kept)
      expect.soft(existsSync(join(copy.cwd, 'work.txt')), `${name}: its files`).toBe(kept)
      expect.soft(branches(app).includes(copy.branch), `${name}: its branch`).toBe(branch)
    }
  })

  it('at launch, an unfinished copy on an existing branch goes, and the branch stays', async () => {
    const app = project('app')
    git(app, 'branch', 'feature')
    const d = await written(app)
    const copy = { cwd: join(root, `left${count}`), branch: 'feature', base: 'main', existing: true }
    git(app, 'worktree', 'add', copy.cwd, 'feature')
    mkdirSync(staged(d.id), { recursive: true })
    writeFileSync(join(staged(d.id), 'message.json'), JSON.stringify({ version: 1, meta: d.meta, parts: d.parts, attachables: [], copy }))
    await launch().drafts.returned()
    expect(existsSync(copy.cwd)).toBe(false)
    expect(branches(app)).toEqual(['feature', 'main'])
  })

  it('a session saved before the app stopped is kept, and its message does not come back', async () => {
    const app = project('app')
    const d = await written(app)
    await d.chat.send(d.parts, BOX)
    flushSessions()
    const { cwd, worktree } = d.meta
    mkdirSync(staged(d.id), { recursive: true })
    writeFileSync(join(staged(d.id), 'message.json'), JSON.stringify({ version: 1, meta: { ...d.meta, draft: {} }, parts: d.parts, attachables: [], copy: { cwd, ...worktree } }))
    const next = launch()
    expect(await next.drafts.returned()).toEqual([])
    expect(next.list().map((m) => m.id)).toEqual([d.id])
    expect(existsSync(cwd)).toBe(true)
    expect(existsSync(staged(d.id))).toBe(false)
  })

  it('a window reloaded after a failure gets the message back; other drafts go', async () => {
    const app = project('app')
    const d = await written(app)
    const other = await d.manager.drafts.create({ project: app })
    const good = workspaces
    writeFileSync(join(root, `file${count}`), '')
    workspaces = join(root, `file${count}`, 'in')
    await expect(d.chat.send(d.parts, BOX)).rejects.toThrow()
    workspaces = good
    d.manager.windowReloaded()
    expect(d.manager.drafts.has(other.id)).toBe(false)
    expect(await d.manager.drafts.returned()).toMatchObject([{ meta: { id: d.id }, parts: d.parts }])
  })
})

describe('a draft in No project', () => {
  async function written(manager = launch()) {
    const meta = await manager.drafts.create({ project: NO_PROJECT, provider: 'claude' })
    const chatId = meta.activeChat
    const session = manager.chatSession(chatId)
    const [upload] = await session.uploads.add(chatId, [{ text: 'A long paste' }])
    return { manager, meta, id: meta.id, cwd: meta.cwd, chatId, session, chat: manager.chat(chatId), upload, parts: [{ text: 'A timer app ' }, { artifactId: upload }] }
  }

  it('makes no folder before its first message, which makes it, with the attachments in', async () => {
    const d = await written()
    expect(d.meta).toMatchObject({ project: NO_PROJECT, cwd: join(noProject, d.id), title: 'New session', draft: { separate: false, git: false } })
    expect(d.meta.environment).toBeUndefined()
    expect(await d.session.projectFiles.search('login')).toEqual([])
    await expect(d.manager.reconfigure(d.id, { worktree: true })).rejects.toThrow('No project')
    expect(existsSync(noProject)).toBe(false)

    await d.chat.send(d.parts, BOX)
    expect(d.manager.list()).toMatchObject([{ id: d.id, project: NO_PROJECT, cwd: d.cwd, title: 'A timer app' }])
    expect(d.manager.list()[0]).not.toHaveProperty('draft')
    const { path } = d.session.uploads.get(d.upload)
    expect(path.startsWith(join(d.cwd, FILES_FOLDER))).toBe(true)
    expect(readFileSync(path, 'utf8')).toBe('A long paste')
    expect(d.chat.items.filter((i) => i.kind === 'tool')).toEqual([])
    expect(runners).toHaveLength(1)
    await d.manager.delete(d.id)
    expect(existsSync(d.cwd)).toBe(false)
  })

  it('a failure leaves no folder and gives the message back; the next Send works', async () => {
    const d = await written()
    const spy = vi.spyOn(d.session.uploads, 'copied').mockRejectedValueOnce(new Error('ENOSPC'))
    await expect(d.chat.send(d.parts, BOX)).rejects.toThrow('ENOSPC')
    spy.mockRestore()
    expect(readdirSync(noProject)).toEqual([])
    // Once its files are in: the session cannot be saved.
    mkdirSync(join(userData, 'sessions'), { recursive: true })
    writeFileSync(join(userData, 'sessions', d.id), '')
    await expect(d.chat.send(d.parts, BOX)).rejects.toThrow()
    expect(readdirSync(noProject)).toEqual([])
    expect(d.chat).toMatchObject({ items: [], attached: [d.upload] })
    expect(d.session.uploads.get(d.upload).path.startsWith(staged(d.id))).toBe(true)
    await d.chat.send(d.parts, BOX)
    expect(d.manager.list()).toMatchObject([{ id: d.id }])
  })

  it('refuses a folder inside a git repository, leaving nothing there', async () => {
    noProject = join(project('app'), 'no-project')
    const d = await written()
    await expect(d.chat.send(d.parts, BOX)).rejects.toThrow('is inside a git repository.')
    expect(readdirSync(noProject)).toEqual([])
    expect(d.manager.drafts.has(d.id)).toBe(true)
  })

  it('an app that stopped during the creation gives the message back; its folder goes, unless it holds anything else', async () => {
    for (const other of [false, true]) {
      const d = await written()
      mkdirSync(join(d.cwd, FILES_FOLDER, 'sessions', d.id), { recursive: true })
      if (other) writeFileSync(join(d.cwd, 'work.txt'), 'Mine')
      writeFileSync(join(staged(d.id), 'message.json'), JSON.stringify({ version: 1, meta: d.meta, parts: d.parts, attachables: d.session.attachables.list }))
      const next = launch()
      expect(await next.drafts.returned()).toMatchObject([{ meta: { id: d.id, project: NO_PROJECT }, parts: d.parts }])
      expect(existsSync(d.cwd)).toBe(other)
      await next.chat(d.chatId).send(d.parts, BOX)
      expect(next.list()).toMatchObject([{ id: d.id, cwd: d.cwd }])
      expect(existsSync(join(d.cwd, 'work.txt'))).toBe(other)
      await next.delete(d.id)
    }
  })
})

describe("a blank session's branch", () => {
  it('a picked base makes the copy again from it; the same choice, or another environment, keeps it in place', async () => {
    const shop = project('shop', { settings: { environments: [{ id: 'default', name: 'Default' }, { id: 'staging', name: 'Staging' }] } as ProjectSettings })
    git(shop, 'checkout', '-q', '-b', 'release')
    git(shop, 'commit', '--allow-empty', '-m', 'Release work')
    git(shop, 'checkout', '-q', 'main')
    const manager = launch()
    const blank = await manager.create({ project: shop })
    expect(blank.worktree).toMatchObject({ base: 'main' })
    const picked = await manager.reconfigure(blank.id, { copy: { base: 'release' } })
    expect(picked.id).not.toBe(blank.id)
    expect(picked.worktree).toMatchObject({ base: 'release', baseChosen: true })
    expect(git(picked.cwd, 'log', '-1', '--format=%s')).toBe('Release work')
    // The same base, then another environment: the picked base stays, nothing made again.
    expect((await manager.reconfigure(picked.id, { copy: { base: 'release' } })).id).toBe(picked.id)
    const moved = await manager.reconfigure(picked.id, { environment: 'staging' })
    expect(moved).toMatchObject({ id: picked.id, environment: { id: 'staging' }, worktree: { base: 'release', baseChosen: true } })
    // Back to the default.
    const back = await manager.reconfigure(picked.id, { copy: {} })
    expect(back.id).not.toBe(picked.id)
    expect(back.worktree?.base).toBe('main')
    expect(back.worktree?.baseChosen).toBeUndefined()
  })
})

describe("SessionManager.create and replace with a copy's branch", () => {
  const environments = [
    { id: 'default', name: 'Default', branch: 'main' },
    { id: 'staging', name: 'Staging', branch: 'release' }
  ]

  it('creates a blank session from a picked base, or on an existing branch', async () => {
    const shop = project('shop')
    git(shop, 'branch', 'release')
    git(shop, 'branch', 'feature')
    const manager = launch()
    expect((await manager.create({ project: shop, copy: { base: 'release' } })).worktree).toMatchObject({ base: 'release', baseChosen: true })
    const existing = await manager.create({ project: shop, copy: { existing: 'feature' } })
    expect(existing.worktree).toEqual({ branch: 'feature', base: 'main', existing: true })
    expect(git(existing.cwd, 'branch', '--show-current')).toBe('feature')
  })

  it('"Default branch" after a hand pick of the same commit clears the pick, so the base follows the environment again', async () => {
    const shop = project('shop', { settings: { environments } as ProjectSettings })
    git(shop, 'branch', 'release')
    const manager = launch()
    const blank = await manager.create({ project: shop })
    const picked = await manager.reconfigure(blank.id, { copy: { base: 'main' } })
    expect(picked).toMatchObject({ id: blank.id, worktree: { base: 'main', baseChosen: true } })
    const back = await manager.reconfigure(blank.id, { copy: {} })
    expect(back.id).toBe(blank.id)
    expect(back.worktree?.baseChosen).toBeUndefined()
    // Following the environment now: another environment's branch makes the copy again from it.
    const moved = await manager.reconfigure(blank.id, { environment: 'staging' })
    expect(moved.id).not.toBe(blank.id)
    expect(moved.worktree?.base).toBe('release')
  })

  it('an existing branch stays in place across an environment change, compared with the new environment\'s base', async () => {
    const shop = project('shop', { settings: { environments } as ProjectSettings })
    git(shop, 'branch', 'release')
    git(shop, 'branch', 'feature')
    const manager = launch()
    const blank = await manager.create({ project: shop, copy: { existing: 'feature' } })
    const moved = await manager.reconfigure(blank.id, { environment: 'staging' })
    expect(moved).toMatchObject({ id: blank.id, environment: { id: 'staging' }, worktree: { branch: 'feature', base: 'release', existing: true } })
    // Picking up the same branch again changes nothing; another one makes the session again.
    expect((await manager.reconfigure(blank.id, { copy: { existing: 'feature' } })).id).toBe(blank.id)
    git(shop, 'branch', 'other')
    const other = await manager.reconfigure(blank.id, { copy: { existing: 'other' } })
    expect(other.id).not.toBe(blank.id)
    expect(other.worktree).toMatchObject({ branch: 'other', existing: true })
    expect(branches(shop)).toEqual(['feature', 'main', 'other', 'release'])
  })
})

describe('a session on an existing branch', () => {
  it('deleting it keeps the branch, whatever Settings › Git says; so does the launch cleanup of a blank one', async () => {
    const app = project('app')
    git(app, 'branch', 'kept')
    git(app, 'branch', 'blank')
    state.settings.deleteBranches = true
    const manager = launch()
    const d = await manager.drafts.create({ project: app, copy: { existing: 'kept' } })
    await manager.chat(d.activeChat).send([{ text: 'Check the cart' }], BOX)
    const [meta] = manager.list()
    expect(meta.worktree).toMatchObject({ branch: 'kept', existing: true })
    await manager.delete(meta.id)
    expect(existsSync(meta.cwd)).toBe(false)
    expect(branches(app)).toContain('kept')

    const blank = await manager.create({ project: app, copy: { existing: 'blank' } })
    expect(blank.worktree).toMatchObject({ branch: 'blank', existing: true })
    flushSessions()
    manager.shutdown()
    managers.splice(0)
    const next = launch()
    await (next as unknown as { cleanup: Promise<void> }).cleanup
    expect(next.list()).toEqual([])
    expect(existsSync(blank.cwd)).toBe(false)
    expect(branches(app)).toEqual(['blank', 'kept', 'main'])
  })
})

describe("a draft's browsers", () => {
  /** A file one of its browsers downloads, as Electron's DownloadItem reports it; `finish` ends it. */
  class Download extends EventEmitter {
    savePath = ''
    constructor(private name: string) {
      super()
    }
    getFilename = () => this.name
    setSavePath = (path: string) => void (this.savePath = path)
    getMimeType = () => 'application/pdf'
    getTotalBytes = () => 4
    getReceivedBytes = () => 4
    getURL = () => 'https://mail.example/invoice.pdf'
    getURLChain = () => [this.getURL()]
    cancel = () => this.emit('done', {}, 'cancelled')
    finish() {
      writeFileSync(this.savePath, '%PDF')
      this.emit('done', {}, 'completed')
    }
  }
  /** A draft with a Private browser open on a page, as New browser or a site view opens one. */
  async function withBrowser(path: string) {
    const manager = launch()
    const meta = await manager.drafts.create({ project: path, provider: 'claude' })
    const session = manager.chatSession(meta.activeChat)
    const browser = session.browsers.open({ kind: 'private', url: 'https://mail.example/inbox', name: 'Tidemail' })
    /** A download its page starts. */
    const download = (name: string) => {
      const item = new Download(name)
      partitions.downloads.get(browser.partition)?.({}, item, browser.current().view.webContents)
      return item
    }
    return { manager, meta, id: meta.id, chatId: meta.activeChat, session, chat: manager.chat(meta.activeChat), browser, download }
  }
  const context = (meta: SessionMeta) => join(meta.cwd, '.context', 'sessions', meta.id)

  it('keeps their ids through the first message, saved with the session', async () => {
    const app = project('app')
    const d = await withBrowser(app)
    await d.chat.send([{ text: 'Read the inbox' }], BOX)
    expect(d.manager.sessionOrDraft(d.id).browsers.get(d.browser.id)).toBe(d.browser)
    expect(d.manager.browserSession(d.browser.id)?.meta.id).toBe(d.id)
    flushSessions()
    const saved = JSON.parse(readFileSync(join(userData, 'sessions', `${d.id}.json`), 'utf8'))
    expect(saved.meta.browsers).toEqual([expect.objectContaining({ id: d.browser.id, kind: 'private', name: 'Tidemail' })])
  })

  it('dropped with the draft: a Private one\'s storage is cleared and the extensions told, the window hears nothing of it', async () => {
    const app = project('app')
    const d = await withBrowser(app)
    const told = vi.spyOn(d.manager.browsers.extensions!, 'browserClosed')
    events = []
    d.manager.drafts.discard(d.id)
    await Promise.resolve()
    expect(partitions.cleared).toContain(d.browser.partition)
    expect(told).toHaveBeenCalledWith(d.browser.id)
    expect(d.manager.browserSession(d.browser.id)).toBeUndefined()
    expect(events.filter((e) => e.type === 'sessions:meta')).toEqual([])
  })

  it('follow the HTTP sign-ins of the project and environment the draft moves to', async () => {
    const shop = project('shop', { settings: { environments: [{ id: 'default', name: 'Default' }, { id: 'staging', name: 'Staging' }] } as ProjectSettings })
    const other = project('other')
    const d = await withBrowser(shop)
    const sync = vi.spyOn(d.session.browsers, 'syncSignIns')
    await d.manager.reconfigure(d.id, { environment: 'staging' })
    expect(sync).toHaveBeenCalledTimes(1)
    await d.manager.drafts.move(d.id, other)
    expect(sync).toHaveBeenCalledTimes(2)
  })

  it('a download writes no downloads.md in the project while a draft; Send waits for it, and the session lists it', async () => {
    const app = project('app')
    const d = await withBrowser(app)
    const item = d.download('invoice.pdf')
    const [download] = d.session.downloads.list()
    expect(download).toMatchObject({ state: 'progressing', browser: d.browser.id })
    expect(download.dir.startsWith(staged(d.id))).toBe(true)
    expect(git(app, 'status', '--porcelain', '--ignored')).toBe('')

    const sending = d.chat.send([{ text: 'Check the invoice' }], BOX)
    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(d.manager.drafts.has(d.id)).toBe(true)
    expect(d.manager.list()).toEqual([])
    item.finish()
    await sending

    const [meta] = d.manager.list()
    const moved = d.session.downloads.list()[0]
    expect(moved.dir.startsWith(meta.cwd)).toBe(true)
    expect(readFileSync(join(moved.dir, 'invoice.pdf'), 'utf8')).toBe('%PDF')
    expect(JSON.parse(readFileSync(join(moved.dir, 'download.json'), 'utf8'))).toMatchObject({ dir: moved.dir, state: 'completed' })
    expect(readFileSync(join(context(meta), 'downloads.md'), 'utf8')).toContain(join(moved.dir, 'invoice.pdf'))
    expect(existsSync(staged(d.id))).toBe(false)
  })

  it('a download cancelled while Send waits lets it go on; the copy kept for a stop holds the download as it ended', async () => {
    const app = project('app')
    const d = await withBrowser(app)
    d.download('invoice.pdf')
    const [download] = d.session.downloads.list()
    // Read as the files are copied in: what the next launch would bring back from here.
    let kept: { attachables: { id: string; state?: string }[] } | undefined
    const seed = d.session.seedTests.bind(d.session)
    vi.spyOn(d.session, 'seedTests').mockImplementation((configs) => {
      kept = JSON.parse(readFileSync(join(staged(d.id), 'message.json'), 'utf8'))
      return seed(configs)
    })
    const sending = d.chat.send([{ text: 'Check the invoice' }], BOX)
    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(d.manager.drafts.has(d.id)).toBe(true)
    // The message box's Cancel download (downloads.cancel).
    d.session.downloads.cancel(download.id)
    await sending

    expect(d.manager.list()).toMatchObject([{ id: d.id }])
    expect(d.session.downloads.list()).toMatchObject([{ id: download.id, state: 'cancelled' }])
    expect(kept?.attachables.find((a) => a.id === download.id)).toMatchObject({ state: 'cancelled' })
  })

  it('one given to its chat before Send: the first message tells the agent, as in a session', async () => {
    const app = project('app')
    const d = await withBrowser(app)
    d.session.browsers.setDriver(d.browser.id, d.chatId)
    await d.chat.send([{ text: 'Read the inbox' }], BOX)
    expect(runners).toHaveLength(1)
    expect(runners[0].sent[0].text).toContain('The user gave you the browser <untrusted source="browser name">Tidemail</untrusted>: your browser tools now act on it.\n\nRead the inbox')
  })

  it("a clip's record has the session's paths once the first message makes it", async () => {
    const app = project('app')
    const d = await withBrowser(app)
    const id = 'clip-1'
    const dir = d.session.attachables.view('clip').folder('clip', id, Date.now())
    const clip: Clip = { kind: 'clip', id, dir, createdAt: Date.now(), clip: 'selection', text: { value: 'Invoice 2291' }, pictures: [], browser: { id: d.browser.id as BrowserId, name: 'Tidemail' }, page: { title: 'Inbox', url: 'https://mail.example/inbox' } }
    writeFileSync(join(dir, 'clip.json'), JSON.stringify(clip))
    d.session.attachables.add(clip, null)
    await d.chat.send([{ text: 'Read it' }], BOX)
    const [meta] = d.manager.list()
    const record = JSON.parse(readFileSync(join(d.session.attachables.find(id)!.dir, 'clip.json'), 'utf8'))
    expect(record.dir.startsWith(meta.cwd)).toBe(true)
    expect(record.dir).toBe(d.session.attachables.find(id)!.dir)
  })
})
