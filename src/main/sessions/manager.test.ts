import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { BrowserWindow, WebContents } from 'electron'
import type { WorkspaceBrowser } from '../../features/browsers/main'
import type { RoutineCenter } from '../../features/routines/main'
import type { BrowserId, ChatId } from '../../shared/core/ids'
import type { SessionMeta } from '../../shared/core/sessions'
import type { Settings } from '../../shared/app-settings'
import { DEFAULT_SETTINGS } from '../../shared/settings'
import type { StoredSession } from './store'
import { NO_PROJECT } from '../../shared/core/no-project'

/** What the window's reload leaves of the session on screen. The manager is real, over one stored session; Electron is mocked. */

const root = mkdtempSync(join(tmpdir(), 'renshi-manager-'))
const banners = vi.hoisted((): string[] => [])
const onSettings = vi.hoisted(() => ({ changed: (_: Settings): void => {} }))
vi.mock('electron', () => ({
  app: { getPath: () => join(root, 'userData'), getAppPath: () => root, isPackaged: false, getVersion: () => '0' },
  session: { fromPartition: () => ({ on: () => {}, off: () => {} }) },
  powerSaveBlocker: { start: () => 1, stop: () => {} },
  Notification: class {
    static isSupported = () => true
    constructor({ title, body }: { title: string; body: string }) {
      banners.push(`${title}: ${body}`)
    }
    on() {}
    show() {}
  }
}))
const { track } = vi.hoisted(() => ({ track: vi.fn() }))
vi.mock('../telemetry', () => ({ track, reportError: (err: unknown) => { throw err }, appLog: { error: () => {}, line: () => {} } }))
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
const { Chat } = await import('../chats/chat')
const { configureApps } = await import('../../features/apps/main')
configureApps({ settings: () => DEFAULT_SETTINGS, folderArtifacts: () => [] } as unknown as Parameters<typeof configureApps>[0])
afterAll(() => rmSync(root, { recursive: true, force: true }))

/** What the manager needs of the app; `routines`: what a test answers for them. */
const hooks = (routines: Partial<RoutineCenter> = {}) => ({ closeTerminals: async () => {}, routines: routines as RoutineCenter })

it('a reloaded window has no session, browser or find target on screen; its sessions stay open', () => {
  const win = { isDestroyed: () => false, isFocused: () => true, isVisible: () => true, webContents: { send: () => {}, getZoomFactor: () => 1 } } as unknown as BrowserWindow
  const manager = new SessionManager(win, hooks())
  manager.activate('s1')
  manager.setFindAvailable(true)
  manager.browsers.setFullScreen(true)
  manager.setEditorKeys(['bold', 'ask'])
  expect(manager.isActive('s1')).toBe(true)
  expect(updateMenu).toHaveBeenLastCalledWith(expect.objectContaining({ find: true, editorKeys: ['bold', 'ask'] }))

  manager.windowReloaded()
  expect(manager.isActive('s1')).toBe(false)
  expect(manager.browsers.fullScreen).toBe(false)
  expect(updateMenu).toHaveBeenLastCalledWith(expect.objectContaining({ find: false, page: false, fullScreen: false, editorKeys: [] }))
  expect(manager.find('s1')).toBeDefined()
  manager.shutdown()
})

describe("a session's Playwright configs", () => {
  const win = { isDestroyed: () => false, isFocused: () => true, isVisible: () => true, webContents: { send: () => {}, getZoomFactor: () => 1 } } as unknown as BrowserWindow
  const config = join(root, 'e2e', 'playwright.config.ts')
  beforeEach(() => {
    mkdirSync(join(root, 'e2e'), { recursive: true })
    writeFileSync(config, '')
  })
  afterEach(() => rmSync(join(root, 'e2e'), { recursive: true, force: true }))

  it('are not looked for in every saved session at launch, but in the one shown, first', async () => {
    const manager = new SessionManager(win, hooks())
    const session = manager.find('s1')!
    const sync = vi.spyOn(session, 'syncTests')
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(sync).not.toHaveBeenCalled()
    expect(session.meta.tests).toBeUndefined()
    manager.activate('s1')
    expect(sync).toHaveBeenCalledOnce()
    await session.syncTests()
    expect(session.meta.tests).toEqual({ framework: 'playwright', configs: [join('e2e', 'playwright.config.ts')] })
    manager.shutdown()
  })
})

describe('the settings changed', () => {
  const win = { isDestroyed: () => false, isFocused: () => true, isVisible: () => true, webContents: { send: () => {}, getZoomFactor: () => 1 } } as unknown as BrowserWindow
  const project = (url: string | undefined, more: object = {}) => ({
    ...DEFAULT_SETTINGS,
    projects: { [root]: { environments: [{ id: 'default', name: 'Default', url }, { id: 'staging', name: 'Staging', url: 'https://staging.test' }], ...more } }
  })
  /** A session on the first of these settings, at `startUrl`. */
  function running(url: string | undefined, startUrl = url) {
    onSettings.changed(DEFAULT_SETTINGS)
    const manager = new SessionManager(win, hooks())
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
  const win = { isDestroyed: () => false, isFocused: () => true, isVisible: () => true, webContents: { send: () => {}, getZoomFactor: () => 1 } } as unknown as BrowserWindow
  const manager = new SessionManager(win, hooks())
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
  const win = { isDestroyed: () => false, isFocused: () => true, isVisible: () => true, webContents: { send: () => {}, getZoomFactor: () => 1 } } as unknown as BrowserWindow
  const dir = join(root, 'no-project')
  beforeEach(() => vi.stubEnv('RENSHI_NO_PROJECT_DIR', dir))
  afterEach(() => vi.unstubAllEnvs())

  it('a session gets its own folder: no copy, no environment; ⌘N reuses it while blank; delete removes the folder', async () => {
    const manager = new SessionManager(win, hooks())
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
    const manager = new SessionManager(win, hooks())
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
    const manager = new SessionManager(win, hooks())
    await expect(manager.create({ project: NO_PROJECT })).rejects.toThrow('is inside a git repository.')
    expect(readdirSync(join(repo, 'no-project'))).toEqual([])
    manager.shutdown()
  })

  it('is never a project to adopt, remove or move', async () => {
    const manager = new SessionManager(win, hooks())
    const meta = await manager.create({ project: NO_PROJECT })
    await expect(manager.removeProject(NO_PROJECT)).rejects.toThrow('cannot be removed')
    await expect(manager.reconfigure(meta.id, { worktree: true })).rejects.toThrow('No project')
    const { adoptLegacyFolders } = await import('../projects/projects')
    await adoptLegacyFolders([NO_PROJECT])
    expect(manager.projects().some((p) => p.path === NO_PROJECT)).toBe(false)
    manager.shutdown()
  })
})

describe("a draft's browsers", () => {
  const win = { isDestroyed: () => false, isFocused: () => true, isVisible: () => true, contentView: { addChildView: () => {} }, webContents: { send: () => {}, getZoomFactor: () => 1 } } as unknown as BrowserWindow
  beforeEach(() => vi.stubEnv('RENSHI_NO_PROJECT_DIR', join(root, 'no-project')))
  afterEach(() => vi.unstubAllEnvs())

  /** A draft on screen with one browser (a stand-in: a real one needs Electron's views). */
  async function drafted() {
    const manager = new SessionManager(win, hooks())
    const { id } = await manager.drafts.create({ project: NO_PROJECT })
    manager.activate(id)
    const draft = manager.drafts.get(id)!
    const page = {} as WebContents
    const browser = { id: 'b1' as BrowserId, sessionId: id, meta: { id: 'b1', kind: 'private' }, current: () => ({ view: {} }), state: () => ({ url: 'about:blank' }), owns: (wc: WebContents) => wc === page } as unknown as WorkspaceBrowser
    vi.spyOn(draft.browsers, 'has').mockImplementation((b) => b === browser.id)
    vi.spyOn(draft.browsers, 'get').mockImplementation((b) => (b === browser.id ? browser : undefined))
    vi.spyOn(draft.browsers, 'list').mockReturnValue([browser])
    return { manager, id, draft, browser, page }
  }

  it("are found by id, by their page and by the window, as a session's are", async () => {
    const { manager, id, draft, browser, page } = await drafted()
    expect(manager.browserSession(browser.id)).toBe(draft)
    expect(manager.browserOf(page)).toBe(browser.id)
    expect(manager.sessionOrDraft(id).browsers.get(browser.id)).toBe(browser)
    manager.browsers.show(browser.id)
    expect(manager.browsers.shownIn(id)).toBe(browser)
    manager.drafts.discard(id)
    expect(manager.browserSession(browser.id)).toBeUndefined()
    manager.shutdown()
  })

  it('a page opened on an identity with the draft on screen opens in a browser of the draft', async () => {
    const { manager, draft, browser } = await drafted()
    const open = vi.spyOn(draft.browsers, 'openPage').mockReturnValue(browser)
    expect(manager.openOnIdentity('work', 'https://chromewebstore.google.com')).toBe(browser.id)
    expect(open).toHaveBeenCalledWith('https://chromewebstore.google.com', { kind: 'identity', identity: 'work' })
    manager.shutdown()
  })

  it('follow the settings: sign-ins and page settings', async () => {
    const { manager, draft } = await drafted()
    const [signIns, pages] = [vi.spyOn(draft.browsers, 'syncSignIns'), vi.spyOn(draft.browsers, 'syncPageSettings')]
    onSettings.changed(DEFAULT_SETTINGS)
    expect(signIns).toHaveBeenCalled()
    expect(pages).toHaveBeenCalled()
    manager.shutdown()
  })
})

describe('a run of a routine', () => {
  const run = { id: 'r1', name: 'Summarize new tickets', run: 'run1', at: 1 }
  const dir = join(root, 'no-project')
  let visible = true
  const win = { isDestroyed: () => false, isFocused: () => visible, isVisible: () => visible, webContents: { send: () => {}, getZoomFactor: () => 1 } } as unknown as BrowserWindow
  beforeEach(() => {
    vi.stubEnv('RENSHI_NO_PROJECT_DIR', dir)
    visible = true
    banners.length = 0
  })
  afterEach(() => vi.unstubAllEnvs())

  /** The manager with the run's session, nothing sent in it. */
  async function started(routines: Partial<RoutineCenter> = {}) {
    const manager = new SessionManager(win, hooks({ sessionChanged: () => {}, notify: () => true, note: () => undefined, allowance: () => 'possible', ...routines }))
    const meta = await manager.create({ project: NO_PROJECT, title: 'Other' }, run)
    return { manager, session: manager.find(meta.id)! }
  }

  it("is counted as a session the routine made, and its first message as the routine's", async () => {
    const send = vi.spyOn(Chat.prototype, 'send').mockResolvedValue()
    track.mockClear()
    const manager = new SessionManager(win, hooks({ sessionChanged: () => {}, notify: () => true, note: () => undefined, allowance: () => 'possible' }))
    const meta = await manager.create({ project: NO_PROJECT, prompt: 'Summarize new tickets' }, run)
    expect(track).toHaveBeenCalledExactlyOnceWith('session_created', expect.objectContaining({ by: 'routine', session_id: meta.id, chat_id: meta.chats[0].id }))
    expect(send).toHaveBeenCalledExactlyOnceWith([{ text: 'Summarize new tickets' }], { by: 'routine', via: 'none' })
    send.mockRestore()
    manager.shutdown()
  })

  it('is a session named after the routine, that says which run it is, from its first event on', async () => {
    const sessionChanged = vi.fn<(meta: SessionMeta) => void>()
    const { manager, session } = await started({ sessionChanged })
    expect(session.meta).toMatchObject({ title: run.name, routine: run })
    expect(sessionChanged).toHaveBeenCalledWith(session.meta)
    sessionChanged.mockClear()
    manager.find('s1')!.touch()
    expect(sessionChanged).not.toHaveBeenCalled()
    manager.shutdown()
  })

  it('may be settled and marked read while its change is told', async () => {
    const told = vi.fn<(meta: SessionMeta) => void>()
    const { manager, session } = await started({ sessionChanged: told })
    told.mockReset().mockImplementation(() => {
      session.setUnread(false)
      session.setSettled(true)
    })
    session.active.setUnread(true)
    expect(session.active.meta.unread).toBe(false)
    expect(session.meta.settledAt).toBeDefined()
    expect(told).toHaveBeenCalledTimes(3)
    manager.shutdown()
  })

  it('is told of by its routine, or like any session when the routine leaves it; another chat of it always is', async () => {
    const notify = vi.fn(() => true)
    const { manager, session } = await started({ notify })
    visible = false
    manager.notify(session, session.active.meta, 'finish', 'Finished')
    expect(notify).toHaveBeenCalledWith(session.meta.id, 'finish', 'Finished')
    expect(banners).toEqual([])
    notify.mockReturnValue(false)
    manager.notify(session, session.active.meta, 'approval', 'Asks')
    expect(banners).toEqual([`${run.name}: Asks`])
    notify.mockClear()
    const other = session.createChat({})
    manager.notify(session, other.meta, 'finish', 'Done')
    expect(notify).not.toHaveBeenCalled()
    expect(banners).toHaveLength(2)
    manager.shutdown()
  })

  it('deleted, its routine hears that and nothing of its closing down', async () => {
    const sessionChanged = vi.fn()
    const sessionDeleted = vi.fn()
    const { manager, session } = await started({ sessionChanged, sessionDeleted })
    void session.active.requestPermission('Bash', {}, true, new AbortController().signal)
    expect(session.meta.chats[0].waiting).toBe(true)
    sessionChanged.mockClear()
    await manager.delete(session.meta.id)
    expect(sessionDeleted).toHaveBeenCalledWith(session.meta.id)
    expect(sessionChanged).not.toHaveBeenCalled()
    await manager.delete('s1')
    expect(sessionDeleted).toHaveBeenCalledOnce()
    manager.shutdown()
  })

  it('asks and keeps what its routine allows; any other session asks no routine', async () => {
    const allow = vi.fn()
    const { manager, session } = await started({ allowance: (_, tool) => (tool === 'Bash' ? 'given' : 'possible'), allow })
    const signal = new AbortController().signal
    expect(await session.active.requestPermission('Bash', { command: 'ls' }, true, signal)).toBe('allow')
    const edit = session.active.requestPermission('Edit', { file: 'a' }, true, signal)
    for (const pending of session.active.permissions.values()) pending.resolve('always')
    expect(await edit).toBe('allow')
    expect(allow).toHaveBeenCalledExactlyOnceWith(session.meta.id, 'Edit', { file: 'a' })
    const own = manager.find('s1')!.active
    void own.requestPermission('Bash', { command: 'ls' }, true, signal)
    expect(own.permissions.size).toBe(1)
    manager.shutdown()
  })
})

it('a hidden window has no chat on screen: what ended meanwhile is read once it is back', () => {
  let visible = false
  const win = { isDestroyed: () => false, isFocused: () => visible, isVisible: () => visible, webContents: { send: () => {}, getZoomFactor: () => 1 } } as unknown as BrowserWindow
  const manager = new SessionManager(win, hooks())
  const session = manager.find('s1')!
  manager.activate('s1')
  const chat = session.active
  expect(manager.chatOnScreen(session, chat.id)).toBe(false)
  chat.setStatus('running')
  chat.turnEnded()
  expect(chat.meta.unread).toBe(true)
  visible = true
  manager.windowShown()
  expect(chat.meta.unread).toBe(false)
  expect(manager.chatOnScreen(session, chat.id)).toBe(true)
  // Marked unread by the user: the window coming back leaves it.
  chat.setUnread(true)
  manager.windowShown()
  expect(chat.meta.unread).toBe(true)
  manager.shutdown()
})
