import { existsSync, rmSync } from 'node:fs'
import { basename, join } from 'node:path'
import { app, dialog, Notification, powerSaveBlocker, type BrowserWindow, type OpenDialogOptions, type WebContents } from 'electron'
import type { Settings } from '../../shared/app-settings'
import type { BrowserId, ChatId } from '../../shared/core/ids'
import type { ChatMeta, CopyBranch, CreateSessionOptions, SessionData, SessionMeta, SessionPlaceChange, Worktree } from '../../shared/core/sessions'
import { isNoProject } from '../../shared/core/no-project'
import { EVENT_CHANNEL, type ContractEvent, type WireEvent } from '../../shared/ipc-contract'
import { mcpServersContract } from '../../features/mcp-servers/shared'
import { chatsContract } from '../../shared/contracts/chats'
import { sessionsContract, type SessionsEvents } from '../../shared/contracts/sessions'
import { attachablesContract } from '../../shared/contracts/attachables'
import { systemContract } from '../../shared/contracts/system'
import { emitter } from '../ipc/contract'
import { closedChats, openChats, sessionMovable, shouldAutoSettle } from '../../shared/chats'
import { defaultEnvironment, findEnvironment } from '../../shared/core/environments'
import { contextDir, filesDir } from './briefing'
import { endSessionServers } from '../../features/apps/main'
import type { EditorKey } from '../../features/apps/shared'
import { capturesContract } from '../../features/captures/shared'
import { BrowserExtensions, clearPartition, dropProjectHistory, PlaywrightBridge, WindowBrowsers } from '../../features/browsers/main'
import { browserExtensionsContract, browsersContract } from '../../features/browsers/shared'
import type { Chat } from '../chats/chat'
import { notesFiles } from '../../features/notes/main'
import { findingsContract } from '../../features/findings/shared'
import { agentArtifactsContract } from '../../features/agent-artifacts/shared'
import { projectFilesContract } from '../../features/project-files/shared'
import { updateMenu } from '../shell/menu'
import { ToolServer } from '../tools/mcp'
import { adoptLegacyFolders, forgetProject, getProject, listProjects } from '../projects/projects'
import { detectTests } from '../../features/tests/main'
import { applySettingsAction, getSettings, onSettingsChange } from '../settings'
import type { RoutineCenter } from '../../features/routines/main'
import { playSound } from '../shell/sound'
import { toolTelemetry } from '../../shared/telemetry'
import { chatTelemetry, ROUTINE_SENT, userSent } from '../../shared/core/telemetry'
import type { CausedBy } from '../../shared/core/telemetry-events'
import { reportError, track } from '../telemetry'
import { hasAppTools, profileTelemetry, resolveProfile } from '../../shared/profiles'
import { flushSessions, loadSessions, removeSession } from './store'
import { branchLabel, hasCommits, pickedBase, worktreeBase, worktreeDirty } from '../platform/git'
import { createWorktree, disposeWorktree, pickUpWorktree } from '../projects/worktrees'
import { SessionDrafts } from './drafts'
import { insideNoProjectDir, makeNoProjectFolder, newSessionMeta, resolvePlace } from './place'
import { sendFirstMessage, Session } from './session'
import { errorMessage } from '../../shared/core/errors'
import { FolderWritesByFolder } from '../chats/folder-writes'
import type { TurnTracer } from '../../features/tracing/main'

/** No tracing: no turn is traced. */
const NO_TRACER: TurnTracer = { begin: () => undefined }

/** How often the automatic settle rule runs, after the one at launch. */
const SETTLE_CHECK_MS = 60 * 60 * 1000

/** What the manager needs from the rest of the app. */
export interface SessionManagerHooks {
  /** Closes a deleted session's terminals; resolves once their shells exited (2 s at most), before its folder goes. */
  closeTerminals(sessionId: string): Promise<void>
  /** The user's own traces (features/tracing); none in tests. */
  tracer?: TurnTracer
  /** A session was deleted, its commands ended. */
  deleted?(sessionId: string): void
  /** The routines: asked about the sessions they started, and what the agents' routine tools act on. */
  routines: RoutineCenter
  /** A chat closed, was deleted or went with its session: the pages its servers shipped stop being served. */
  chatGone?(sessionId: string, chatId: ChatId): void
}

/**
 * `session_created` for a session made in main (a draft's first message, a routine's run; the window's others: the
 * `sessions` handlers): its first chat's CLI, model and profile, the ids, and who made it.
 */
function trackSessionCreated(chat: ChatMeta, by: CausedBy) {
  track('session_created', { ...chatTelemetry(chat), model: chat.model, ...profileTelemetry(resolveProfile(getSettings(), chat.profile)), by })
}

/**
 * The window's manager the app's extensions reach (its events, its sessions' browsers, its folder picker): the one of
 * the window open now, null while none is (macOS keeps the app running with its window closed).
 */
let extensionsWindow: SessionManager | null = null
let extensions: BrowserExtensions | null = null

function bindExtensions(manager: SessionManager | null) {
  extensionsWindow = manager
}

/**
 * The identities' Chrome extensions, one for the app's life: Electron keeps an identity's partition, the extensions
 * loaded in it and electron-chrome-extensions on it (one per session, a second one throws) when the window closes, so
 * a window opened again (the Dock, macOS) binds to the same instead of making its own (`extensionsWindow`).
 */
function appExtensions(): BrowserExtensions {
  extensions ??= new BrowserExtensions({
    settings: () => getSettings(),
    apply: (action) => void applySettingsAction(action),
    // No window open: nobody to tell; a window opened later reads the lists again.
    emit: emitter(browserExtensionsContract, (event) => extensionsWindow?.emit(event)),
    track,
    folder: join(app.getPath('userData'), 'browser-extensions'),
    projectNames: (identity) =>
      Object.entries(getSettings().projects)
        .filter(([, project]) => project.browserIdentities?.some((i) => i.identity === identity))
        .map(([path]) => getProject(path)?.name ?? basename(path)),
    pickFolder: async () => {
      const win = extensionsWindow?.window
      const options: OpenDialogOptions = { properties: ['openDirectory'] }
      const picked = win && !win.isDestroyed() ? await dialog.showOpenDialog(win, options) : await dialog.showOpenDialog(options)
      return picked.canceled ? null : (picked.filePaths[0] ?? null)
    },
    openTab: (identity, url, browserId) => {
      if (!extensionsWindow) throw new Error('Open Renshi’s window to use a browser on this identity.')
      return extensionsWindow.openOnIdentity(identity, url, browserId)
    },
    browserOf: (wc) => extensionsWindow?.browserOf(wc) ?? null
  })
  return extensions
}

/** The app's extension installer, a window open or not: Import from Chrome adds a profile's extensions with it. */
export function appExtensionInstaller() {
  return appExtensions().installer
}

export class SessionManager {
  readonly tools = new ToolServer((sessionId, chatId) => {
    const chat = this.chatsById.get(chatId)
    const session = chat?.session.id === sessionId ? this.sessions.get(sessionId) : undefined
    return chat && session ? { chat, session } : undefined
  })
  readonly playwright = new PlaywrightBridge()
  /** The browsers as the window holds them: native views, the one on screen, zoom, identities (features/browsers). */
  readonly browsers: WindowBrowsers
  /** The sessions' and chats' events (their contracts'), on `app:event` through `emit` like every other event. */
  readonly events = {
    sessions: emitter(sessionsContract, (event) => this.emit(event)),
    chats: emitter(chatsContract, (event) => this.emit(event)),
    attachables: emitter(attachablesContract, (event) => this.emit(event)),
    system: emitter(systemContract, (event) => this.emit(event)),
    findings: emitter(findingsContract, (event) => this.emit(event)),
    agentArtifacts: emitter(agentArtifactsContract, (event) => this.emit(event)),
    projectFiles: emitter(projectFilesContract, (event) => this.emit(event)),
    captures: emitter(capturesContract, (event) => this.emit(event)),
    browsers: emitter(browsersContract, (event) => this.emit(event)),
    mcpServers: emitter(mcpServersContract, (event) => this.emit(event))
  }
  /** The agents' changes to each working folder since a run of the project's code was last allowed (`Chat.approveProjectCode`). */
  readonly folderWrites = new FolderWritesByFolder()
  private sessions = new Map<string, Session>()
  /** The sessions whose first message is being written: apart from `sessions`, so nothing that lists or finds one sees them. */
  readonly drafts = new SessionDrafts({
    build: (data) => new Session(data, this),
    register: (chat) => this.register(chat),
    unregister: (chatId) => this.unregister(chatId),
    metaChanged: (meta) => {
      this.events.sessions.meta({ meta })
      // Another folder or environment: other MCP servers for its agent.
      this.events.mcpServers.changed({ chatId: meta.activeChat })
    },
    deleted: (sessionId) => this.events.sessions.deleted({ sessionId }),
    adopt: (session) => this.add(session),
    uses: ({ id, cwd }) => [...this.sessions.values()].some((s) => s.meta.id === id || s.meta.cwd === cwd),
    copySessions: (project) => this.copySessions(project),
    created: (chat) => trackSessionCreated(chat, 'user')
  })
  /** Every open chat of every session. */
  private chatsById = new Map<ChatId, Chat>()
  private activeId: string | null = null
  /** What each chat's turns are traced through (`ChatHost.app.tracer`). */
  get tracer(): TurnTracer {
    return this.hooks.tracer ?? NO_TRACER
  }

  constructor(
    private win: BrowserWindow,
    private hooks: SessionManagerHooks
  ) {
    this.browsers = new WindowBrowsers(win, {
      // A draft's browsers too: a site view or New browser opens before the first message.
      sessions: () => this.withDrafts().map((s) => ({ id: s.meta.id, browsers: s.browsers })),
      activeSessionId: () => this.activeId,
      emitState: (sessionId, browserId, state) => this.events.browsers.state({ sessionId, browserId, state }),
      menuChanged: () => this.updateMenu(),
      settings: () => getSettings(),
      extensions: appExtensions()
    })
    // The app's extensions reach this window from now on; the settings may have changed while no window was open.
    bindExtensions(this)
    this.browsers.extensions?.settingsChanged(getSettings())
    // One session that cannot be built (its folder unreadable, a slice failing) is skipped for this launch, its file
    // left alone for the next: it must not take the window and every other session down with it.
    for (const stored of loadSessions()) {
      try {
        this.add(new Session(stored, this))
      } catch (err) {
        console.error(`Session ${stored.meta.id} could not be loaded:`, err)
        reportError(err)
      }
    }
    this.drafts.recover()
    const offSettings = onSettingsChange((settings) => {
      this.updateKeepAwake()
      for (const session of this.withDrafts()) {
        session.browsers.syncSignIns()
        session.browsers.syncPageSettings()
      }
      for (const chat of this.chatsById.values()) chat.syncProfile()
      this.browsers.identitiesChanged(settings)
      this.projectSettingsChanged(settings)
      this.updateMenu()
    })
    this.unsubscribe = offSettings
    void adoptLegacyFolders([...this.sessions.values()].map((s) => s.meta.project).filter((p) => !isNoProject(p)))
    this.cleanup = this.deleteBlankSessions()
    this.autoSettle()
    this.settleTimer = setInterval(() => this.autoSettle(), SETTLE_CHECK_MS)
  }

  /** The hourly check of the automatic settle rule. */
  private settleTimer: NodeJS.Timeout

  /** Settles every session the automatic rule says is done with (`shouldAutoSettle`: 14 quiet days; a pull request settles one as it closes, `Session.pullRequestSeen`). */
  private autoSettle() {
    const now = Date.now()
    for (const session of this.sessions.values()) if (shouldAutoSettle(session.meta, now)) session.setSettled(true)
  }

  /** The launch's `deleteBlankSessions`: `quickStart` waits for it, so it never reopens a session about to go. */
  private cleanup: Promise<void>
  /** `quickStart`'s session being created, per project: a second one meanwhile waits for it instead of making another. */
  private quickStarts = new Map<string, Promise<SessionMeta>>()
  /** Blank sessions made again elsewhere (`reconfigure`): old id → new id, for a notes save arriving late. */
  private replaced = new Map<string, string>()

  /**
   * At launch: the sessions left blank last time go, separate copy and all, except one whose copy holds changes
   * (never the user's edits). Nothing disappears while the app runs: `quickStart` reuses a blank session instead.
   */
  private async deleteBlankSessions() {
    const blank = [...this.sessions.values()].filter((s) => s.blank())
    const keep = await Promise.all(blank.map((s) => (s.meta.worktree ? worktreeDirty(s.meta.cwd) : Promise.resolve(false))))
    await Promise.all(
      blank.filter((_, i) => !keep[i]).map((s) => this.delete(s.meta.id).catch((err: unknown) => console.warn('Could not delete a blank session:', errorMessage(err))))
    )
  }

  private unsubscribe: () => void

  /** The settings before the last change: an environment's URL is compared with them. */
  private lastSettings: Settings = getSettings()

  /**
   * The settings changed (the user, or an agent through the `settings` tools): whatever the briefings say of them may have.
   * A session on the URL its environment had follows the edit; one started on another URL keeps its own, and so does one
   * whose project or environment is gone.
   */
  private projectSettingsChanged(settings: Settings) {
    const before = this.lastSettings
    this.lastSettings = settings
    const url = (of: { url?: string } | undefined) => of?.url?.trim() || undefined
    for (const session of this.withDrafts()) {
      const { project, environment, startUrl } = session.meta
      const was = findEnvironment(before.projects[project], environment?.id)
      const is = settings.projects[project] && findEnvironment(settings.projects[project], environment?.id)
      if (was && is && url(was) !== url(is) && url({ url: startUrl }) === url(was)) session.followUrl(url(is))
      session.briefingsChanged()
    }
  }

  private add(session: Session) {
    this.sessions.set(session.meta.id, session)
    for (const chat of session.chats.values()) this.register(chat)
  }

  /** An open chat, reachable by its id alone. */
  register(chat: Chat) {
    this.chatsById.set(chat.id, chat)
    chat.syncProfile()
  }

  unregister(chatId: ChatId) {
    const chat = this.chatsById.get(chatId)
    this.chatsById.delete(chatId)
    if (chat) this.hooks.chatGone?.(chat.session.id, chatId)
  }

  /** The chat became its session's active one: when that session is on screen, it is read. */
  showChat(chat: Chat) {
    if (!this.isActive(chat.session.id)) return
    chat.setUnread(false)
    this.updateMenu()
  }

  /** A find target other than a browser is on screen (a document, Notes, Settings): the menu's find items work. */
  private findAvailable = false
  setFindAvailable(available: boolean) {
    this.findAvailable = available
    this.updateMenu()
  }

  /** A file that is saved by hand is on screen: File › Save works. */
  private saveAvailable = false
  setSaveAvailable(available: boolean) {
    this.saveAvailable = available
    this.updateMenu()
  }

  /** The menu keys the focused app page claims (⌘B for a mail editor's bold, ⌘J for Ask agent): their items hide. */
  private editorKeys: EditorKey[] = []
  setEditorKeys(keys: EditorKey[]) {
    this.editorKeys = keys
    this.updateMenu()
  }

  /** The open session, or draft, a browser belongs to. */
  browserSession(id: BrowserId): Session | undefined {
    for (const session of this.withDrafts()) if (session.browsers.has(id)) return session
    return undefined
  }

  /**
   * An extension's page (its options, the Chrome Web Store) opens on its identity: in `browserId` when it is open, else
   * as a link of the session on screen (a browser on the identity no chat drives, else a new one).
   */
  openOnIdentity(identity: string, url: string, browserId?: BrowserId): BrowserId {
    const browser = browserId ? this.browserSession(browserId)?.browsers.get(browserId) : undefined
    if (browser) {
      browser.tabs.open(url)
      return browser.id
    }
    const session = this.activeId ? (this.sessions.get(this.activeId) ?? this.drafts.get(this.activeId)) : undefined
    if (!session) throw new Error('Open a session to use a browser on this identity.')
    return session.browsers.openPage(url, { kind: 'identity', identity }).id
  }

  /** The browser a page belongs to (the store's tab where "Add to Chrome" was pressed), or null. */
  browserOf(wc: WebContents): BrowserId | null {
    for (const session of this.withDrafts()) for (const browser of session.browsers.list()) if (browser.owns(wc)) return browser.id
    return null
  }

  /** The window, for a dialog of the app's extensions (Load unpacked's folder picker). */
  get window(): BrowserWindow {
    return this.win
  }

  /** Sessions can be started: the agents' tool server answers. */
  started = false

  async start() {
    await this.tools.start()
    this.started = true
  }

  /** The routines, for the sessions (`Session.routines`) and their chats. */
  get routines(): RoutineCenter {
    return this.hooks.routines
  }

  isActive(id: string) {
    return this.activeId === id
  }

  /** The user is looking at this chat of `session`: the session is active, it is that session's active chat, and the window is not hidden. */
  chatOnScreen(session: Session, chatId: ChatId) {
    return this.shown(session, chatId) && this.windowVisible()
  }

  /** The chat the window shows, or would if it were not hidden. */
  private shown(session: Session, chatId: ChatId) {
    return this.isActive(session.meta.id) && session.active.id === chatId
  }

  private windowVisible() {
    return !this.win.isDestroyed() && this.win.isVisible()
  }

  /** The chat the window shows, when it became unread because the window was hidden or minimized. */
  private unseen: ChatId | null = null

  /** The window is back on screen: the chat it shows is read now (one the user marked unread stays so). */
  windowShown() {
    const session = this.activeId ? this.sessions.get(this.activeId) : undefined
    if (session && session.active.id === this.unseen) this.showChat(session.active)
    this.unseen = null
  }

  private awakeBlocker: number | null = null

  /** Holds a power-save blocker while any agent runs, if the setting is on. */
  updateKeepAwake() {
    const want = getSettings().keepAwake && [...this.chatsById.values()].some((c) => c.meta.status === 'running')
    if (want && this.awakeBlocker === null) this.awakeBlocker = powerSaveBlocker.start('prevent-app-suspension')
    if (!want && this.awakeBlocker !== null) {
      powerSaveBlocker.stop(this.awakeBlocker)
      this.awakeBlocker = null
    }
  }

  /** An agent of `owner` started or stopped working: the sessions in the same project folder name it in their briefings (`folderPeers`). */
  agentActivity(owner: Session) {
    this.updateKeepAwake()
    if (owner.meta.worktree) return
    for (const session of this.sessions.values()) {
      if (session !== owner && !session.meta.worktree && session.meta.cwd === owner.meta.cwd) session.briefingsChanged()
    }
  }

  /** Gives the app window's page the keyboard (from a browser's page, as a screenshot's shortcut does). */
  focusApp() {
    if (!this.win.isDestroyed()) this.win.webContents.focus()
  }

  /** Tells the user about a chat of `session`: a sound if they want one, a banner when they are not looking at it. */
  notify(owner: Session, chat: ChatMeta, kind: 'finish' | 'approval', body: string) {
    if (kind === 'finish' && this.shown(owner, chat.id) && !this.windowVisible()) this.unseen = chat.id
    // A run is its session's first chat: the routine says how, or whether, the user hears of it.
    if (owner.meta.routine && owner.meta.chats[0]?.id === chat.id && !owner.disposed && !this.win.isDestroyed() && this.routines.notify(owner.meta.id, kind, body)) return
    const settings = getSettings()
    if (kind === 'finish' ? settings.soundOnFinish : settings.soundOnApproval) playSound(settings.notificationSound)
    if (!(kind === 'finish' ? settings.notifyOnFinish : settings.notifyOnApproval) || !Notification.isSupported()) return
    if (this.win.isDestroyed() || (this.win.isFocused() && this.chatOnScreen(owner, chat.id))) return
    const session = owner.meta
    // With several chats, say which one.
    const title = openChats(session).length > 1 ? `${session.title} › ${chat.name}` : session.title
    const notification = new Notification({ title, body })
    notification.on('click', () => {
      if (this.win.isDestroyed()) return
      this.win.show()
      this.win.focus()
      this.events.system.command({ command: { type: 'open-session', sessionId: session.id, chatId: chat.id } })
    })
    notification.show()
  }

  /** Puts an event on `app:event`, the one channel of every event (ADR 0003); contract emitters send through it too. */
  emit(event: ContractEvent) {
    if (!this.win.isDestroyed()) this.win.webContents.send(EVENT_CHANNEL, event)
    if (event.type === 'sessions:meta' || event.type === 'findings:added') this.updateMenu()
    if (event.type === 'sessions:meta') this.tellRoutines((event as WireEvent<'sessions', Pick<SessionsEvents, 'meta'>>).meta)
  }

  /**
   * A run's session changed. The routines may settle it or mark it read in answer, which comes back here: both do nothing
   * the second time, so it ends. Nothing is told of a session that closes down (deleted, the window gone): no news of its run.
   */
  private tellRoutines(meta: SessionMeta) {
    if (meta.routine && this.sessions.get(meta.id)?.disposed === false && !this.win.isDestroyed()) this.routines.sessionChanged(meta)
  }

  /** The menu's browser items follow the chat on screen, Export Report and Reopen Closed Chat the session on screen (menu.ts). */
  updateMenu() {
    const session = this.activeId ? this.sessions.get(this.activeId) : undefined
    const chats = session ? [...session.chats.values()] : []
    const page = this.browsers.pageOnScreen()
    updateMenu({
      browser: true,
      page,
      find: page || this.findAvailable,
      save: this.saveAvailable,
      report: !session || session.findings.list().length > 0 || chats.some((c) => hasAppTools(c.profile)),
      reopen: !!session && closedChats(session.meta).length > 0,
      fullScreen: page && this.browsers.fullScreen,
      editorKeys: this.editorKeys
    })
  }

  /** An open session (throws when it is not): IPC reaches its features through it, e.g. `session(id).downloads`. */
  session(id: string): Session {
    return this.require(id)
  }

  /** An open session, or undefined when it is gone (a read that finishes after a delete). */
  find(id: string): Session | undefined {
    return this.sessions.get(id)
  }

  /** A session, or a draft: only for what the new session page needs (its uploads, ledger, browsers, downloads, files). */
  sessionOrDraft(id: string): Session {
    return this.drafts.get(id) ?? this.require(id)
  }

  /** The open sessions, then the drafts. */
  private withDrafts(): Session[] {
    return [...this.sessions.values(), ...this.drafts.all()]
  }

  private require(id: string): Session {
    const s = this.sessions.get(id)
    if (!s) throw new Error('That session no longer exists.')
    return s
  }

  /** An open chat, by its id alone (chat ids are unique across sessions); throws when it is closed or gone. IPC reaches chats through it. */
  chat(id: ChatId): Chat {
    const chat = this.chatsById.get(id)
    if (!chat) throw new Error('That chat is closed or no longer exists.')
    return chat
  }

  /** The session of an open chat, a draft included (throws when the chat is closed or gone): IPC reaches its features through it, e.g. `chatSession(id).uploads`. */
  chatSession(id: ChatId): Session {
    return this.sessionOrDraft(this.chat(id).session.id)
  }

  activate(id: string | null) {
    this.activeId = id && (this.sessions.has(id) || this.drafts.has(id)) ? id : null
    if (this.activeId) {
      const session = this.sessionOrDraft(this.activeId)
      // Its agent artifacts are watched from the first time it is shown (or a message goes out), not from launch.
      if (!session.meta.draft) session.agentArtifacts.start()
      // Its Playwright configs are looked for the first time it is shown this launch, not for every session at launch.
      if (!session.meta.draft) session.lookForTestsOnce()
      this.showChat(session.active)
    }
    this.browsers.views.layout()
    this.updateMenu()
  }

  /**
   * The window has a new document (View › Reload, a full reload in `pnpm dev`): the old one ran no cleanup, so what it
   * had put on screen is forgotten here, as the new one starts on home. Sessions, agents and browsers go on.
   */
  windowReloaded() {
    this.findAvailable = false
    this.saveAvailable = false
    this.editorKeys = []
    this.browsers.reset()
    this.activate(null)
    this.drafts.windowReloaded()
  }

  // ---- sessions ------------------------------------------------------------

  /** The sessions working in a separate copy of that project. */
  copySessions(project: string): { id: string; title: string; cwd: string }[] {
    return this.list().filter((meta) => meta.worktree && meta.project === project)
  }

  list(): SessionMeta[] {
    return [...this.sessions.values()].map((s) => s.meta).sort((a, b) => b.createdAt - a.createdAt)
  }

  /** `routine`: the run it is made for (main only, never the window's): it carries the routine's name. */
  async create(options: CreateSessionOptions, routine?: SessionMeta['routine']): Promise<SessionMeta> {
    const opts = routine ? { ...options, title: routine.name } : options
    const place = await resolvePlace(opts)
    const meta = newSessionMeta(place, opts)
    if (routine) meta.routine = routine
    const chatId = meta.activeChat
    if (isNoProject(place.project)) await makeNoProjectFolder(meta.cwd)
    if (place.copyOf) {
      const { copyOf, copy } = place
      const made =
        copy && 'existing' in copy
          ? pickUpWorktree(copyOf, copy.existing, place.environment?.branch, { sessions: this.copySessions(copyOf.path) })
          : createWorktree(copyOf, opts.title?.trim(), place.environment?.branch, { base: copy?.base })
      const { cwd, worktree } = await made.catch((err: unknown) => {
        throw new Error(`Could not create the separate copy: ${errorMessage(err)}`)
      })
      meta.cwd = cwd
      meta.worktree = worktree
    }
    const tests = await detectTests(meta.cwd)
    const session = new Session({ meta, findings: [], artifacts: [], agentArtifacts: [], comments: [], fileComments: [], chats: { [chatId]: { items: [], attached: [] } } }, this)
    // Before the first message: its briefing names the config, its tabs show at once.
    session.seedTests(tests)
    this.add(session)
    session.save()
    session.active.save()
    this.events.sessions.meta({ meta })
    const first = session.active
    const script = place.settings.setupScript?.trim()
    if (meta.worktree && script) session.runSetup(script, first)
    // Errors end up in the transcript as a notice.
    // The worktree exists now: what was attached before the session existed goes with the first message.
    if (routine) trackSessionCreated(first.meta, 'routine')
    void sendFirstMessage(first, opts, routine ? ROUTINE_SENT : userSent(opts.sentVia)).catch((err: unknown) => {
      first.notice('error', errorMessage(err))
      if (!routine) return
      // No turn began, so none will end: the run hears it here.
      first.setStatus('error')
      this.notify(session, first.meta, 'finish', errorMessage(err))
    })
    return meta
  }

  /** "Edit with the agent": the project's blank session (the newest) if it has one, else a new one with no message. */
  async quickStart(opts: CreateSessionOptions): Promise<{ meta: SessionMeta; created: boolean }> {
    await this.cleanup
    for (let pending = this.quickStarts.get(opts.project); pending; pending = this.quickStarts.get(opts.project)) {
      await pending.catch(() => {})
    }
    // A blank session whose folder was removed outside Renshi is not offered again (the next launch deletes it).
    const blank = [...this.sessions.values()]
      .filter((s) => s.meta.project === opts.project && !s.placeChanging && s.blank() && existsSync(s.meta.cwd))
      .sort((a, b) => b.meta.createdAt - a.meta.createdAt)[0]
    if (blank) return { meta: blank.meta, created: false }
    const created = this.create({ ...opts, prompt: undefined }).finally(() => this.quickStarts.delete(opts.project))
    this.quickStarts.set(opts.project, created)
    return { meta: await created, created: true }
  }

  /**
   * Another environment or folder for a session nothing was sent in yet (`sessionMovable`). The same folder, and for a
   * separate copy the same base branch: changed in place. Otherwise the session is made again (its chat's agent,
   * model and profile, its notes, the apps' items in its message) and the old one deleted with its copy; the new meta
   * has another id.
   */
  async reconfigure(id: string, change: SessionPlaceChange): Promise<SessionMeta> {
    if (this.drafts.has(id)) return this.drafts.reconfigure(id, change)
    const s = this.require(id)
    if (s.placeChanging) throw new Error('This session is already moving. Wait for it, then try again.')
    if (!sessionMovable(s.data) || s.projectFiles.blocksBlank()) throw new Error('Something already happened in this session, so its environment and folder stay as they are.')
    s.placeChanging = true
    try {
      return await this.replace(s, change)
    } finally {
      s.placeChanging = false
    }
  }

  private async replace(s: Session, change: SessionPlaceChange): Promise<SessionMeta> {
    const id = s.meta.id
    if (isNoProject(s.meta.project)) throw new Error('A session in No project has no environment or folder to choose.')
    const project = getProject(s.meta.project)
    if (!project) throw new Error('Add the project first.')
    const projectSettings = getSettings().projects[project.path] ?? {}
    const environment = findEnvironment(projectSettings, change.environment ?? s.meta.environment?.id) ?? defaultEnvironment(projectSettings)
    if (change.environment && environment.id !== change.environment) throw new Error('That environment no longer exists. Choose another one.')
    const separate = !!project.git && (change.copy ? true : (change.worktree ?? !!s.meta.worktree))
    if (separate && !(await hasCommits(project.path))) {
      throw new Error('This repository has no commit yet, so there is nothing to make a separate copy from. Commit once, then try again.')
    }
    const worktree = s.meta.worktree
    // The copy's branch as chosen: given now, else the one it has (a hand-picked base or branch stays across an environment change).
    const copy = separate ? (change.copy ?? (worktree && copyBranchOf(worktree))) : undefined
    const sameFolder = separate === !!worktree && (!worktree || (await sameCopy(project.path, worktree, copy ?? {}, environment.branch)))
    if (sameFolder) {
      if (worktree && copy && !('existing' in copy)) {
        if (copy.base) worktree.baseChosen = true
        else delete worktree.baseChosen
      }
      // An existing branch goes back to the new environment's base: the PR base, Changes and the briefing compare with it.
      if (worktree?.existing) worktree.base = await worktreeBase(project.path, environment.branch)
      // No agent has started, so no briefing went out with the old one.
      s.meta.environment = { id: environment.id, name: environment.name }
      s.meta.startUrl = environment.url?.trim() || undefined
      s.browsers.syncSignIns()
      s.briefingsChanged()
      s.touch()
      return s.meta
    }
    const chat = s.active.meta
    const meta = await this.create({
      project: project.path,
      environment: environment.id,
      worktree: separate,
      ...(copy && { copy }),
      provider: chat.provider,
      model: chat.model,
      effort: chat.effort,
      fast: chat.fast ?? false,
      permissionMode: chat.chosenPermission ?? chat.permissionMode,
      profile: chat.profile
    })
    // Nothing can be sent meanwhile, but a capture or an upload may have come in during the wait: then
    // the session stays where it is and the new one goes.
    if (!sessionMovable(s.data) || s.projectFiles.blocksBlank() || !this.sessions.has(id)) {
      void this.delete(meta.id).catch((err: unknown) => console.warn('Could not delete the new session:', errorMessage(err)))
      throw new Error('Something happened in this session meanwhile, so its environment and folder stay as they are.')
    }
    notesFiles.copy(id, meta.id)
    this.require(meta.id).takeAppItems(s)
    this.replaced.set(id, meta.id)
    // Its copy is removed in the background; the session itself is gone at once.
    void this.delete(id).catch((err: unknown) => console.warn('Could not delete the blank session:', errorMessage(err)))
    return meta
  }

  has(id: string): boolean {
    return this.sessions.has(id)
  }

  /** Where a notes save for `id` goes: the session, or the one it was made again as; null once it is gone. */
  notesTarget(id: string): string | null {
    for (let next: string | undefined = id; next; next = this.replaced.get(next)) if (this.sessions.has(next)) return next
    return null
  }

  get(id: string): SessionData | null {
    return (this.drafts.get(id) ?? this.sessions.get(id))?.state() ?? null
  }

  async delete(id: string) {
    const s = this.sessions.get(id)
    if (!s) return
    const terminalsClosed = this.hooks.closeTerminals(id)
    this.tools.closeSession(id)
    endSessionServers(id)
    s.dispose()
    for (const chatId of s.chats.keys()) this.unregister(chatId)
    this.sessions.delete(id)
    if (this.activeId === id) this.activeId = null
    removeSession(id)
    notesFiles.remove(id)
    this.events.sessions.deleted({ sessionId: id })
    if (s.meta.routine) this.routines.sessionDeleted(id)
    // Drop the cookies and site data of its chats' old browsers and of its private ones along with it (identities stay).
    const partitions = [
      ...s.meta.chats.flatMap((c) => c.browserPartition ?? []),
      ...s.browsers.list().filter((b) => b.meta.kind === 'private').map((b) => b.partition)
    ]
    for (const partition of new Set(partitions)) await clearPartition(partition).catch(() => {})
    // A shell or a command still in the folder would write in it again, and keep Windows from removing it.
    await Promise.all([terminalsClosed, s.jobs.ended()])
    this.hooks.deleted?.(id)
    if (s.meta.worktree) await disposeWorktree(s.meta.project, s.meta.cwd, s.meta.worktree)
    // No project: its whole folder, made for it, but only one inside the No-project folder (wherever links lead).
    else if (isNoProject(s.meta.project)) {
      if (insideNoProjectDir(s.meta.cwd)) rmSync(s.meta.cwd, { recursive: true, force: true })
    }
    // In the project folder, exactly its own part (older sessions kept theirs at the top of .renshi, shared: left alone).
    else if (s.meta.files === 'session') {
      for (const dir of [filesDir(s.meta), contextDir(s.meta)]) rmSync(dir, { recursive: true, force: true })
    }
  }

  // ---- projects ------------------------------------------------------------

  projects() {
    return listProjects()
  }

  /** Deletes the project's sessions (and their worktrees) and forgets the project. Its folder is left alone. */
  async removeProject(path: string) {
    if (isNoProject(path)) throw new Error('No project cannot be removed.')
    await this.drafts.removeProject(path)
    const ids = [...this.sessions.values()].filter((s) => s.meta.project === path).map((s) => s.meta.id)
    for (const id of ids) await this.delete(id)
    forgetProject(path)
    applySettingsAction({ type: 'project.forget', project: path })
    void dropProjectHistory(path)
  }

  // ---- chats ---------------------------------------------------------------

  /** The session holding a chat, open or closed (chat ids are unique, so the first session holding it is the one). */
  sessionOfChat(chatId: ChatId): Session {
    const session = [...this.sessions.values()].find((s) => s.meta.chats.some((c) => c.id === chatId))
    if (!session) throw new Error('That chat no longer exists.')
    return session
  }

  /** An open chat, or undefined when it is closed or gone. */
  findChat(chatId: ChatId): Chat | undefined {
    return this.chatsById.get(chatId)
  }

  /** The pending check_app card asking keys with this id: its request and how to answer it. */
  pendingAppKeys(requestId: string) {
    for (const chat of this.chatsById.values()) {
      const pending = chat.permissions.get(requestId)
      const request = pending?.request.appKey
      if (pending && request) return { request, resolve: (saved: boolean) => pending.resolve(saved ? 'allow' : 'deny') }
    }
    return undefined
  }

  answerQuestions(requestId: string, answers: string[][] | null) {
    for (const chat of this.chatsById.values()) {
      const pending = chat.permissions.get(requestId)
      if (!pending?.request.questions) continue
      return pending.resolve(answers ? { answers } : 'deny')
    }
  }

  respondPermission(requestId: string, decision: 'allow' | 'always' | 'deny') {
    for (const chat of this.chatsById.values()) {
      const pending = chat.permissions.get(requestId)
      if (!pending || pending.request.questions) continue
      track('permission_answered', {
        answer: decision === 'always' ? 'allow_chat' : decision,
        tool: toolTelemetry(pending.request.toolName),
        ...chatTelemetry(chat.meta)
      })
      return pending.resolve(decision)
    }
  }

  // ---- captures ------------------------------------------------------------

  /** For telemetry: where a capture went. */
  captureTarget(chatId: ChatId | null): 'on_screen' | 'other' | 'new' {
    if (!chatId) return 'new'
    const chat = this.chatsById.get(chatId)
    return chat && this.sessions.get(chat.session.id)?.active !== chat ? 'other' : 'on_screen'
  }

  // ---- artifacts -----------------------------------------------------------

  /** One clipboard for the app: a copy anywhere releases what the last one held (`Attachables.release`). */
  releaseClipboards() {
    for (const session of this.withDrafts()) session.attachables.release()
  }

  contextFolder = (id: string) => contextDir(this.require(id).meta)

  shutdown() {
    // The app's extensions outlive the window (macOS): they stop reaching it, their popup (its child) goes.
    if (extensionsWindow === this) bindExtensions(null)
    this.browsers.extensions?.windowClosed()
    this.unsubscribe()
    clearInterval(this.settleTimer)
    for (const s of this.sessions.values()) s.dispose()
    this.drafts.dispose()
    if (this.awakeBlocker !== null) powerSaveBlocker.stop(this.awakeBlocker)
    flushSessions()
    this.tools.stop()
    void this.playwright.dispose()
  }
}

/** What a blank session's copy was made from, as the menu chose it: an existing branch, a hand-picked base, or the default. */
function copyBranchOf(worktree: Worktree): CopyBranch {
  if (worktree.existing) return { existing: worktree.branch }
  return worktree.baseChosen ? { base: branchLabel(worktree.base) } : {}
}

/** The copy there is already what `copy` asks for, with the environment's branch `environmentBranch`. */
async function sameCopy(root: string, worktree: Worktree, copy: CopyBranch, environmentBranch: string | undefined): Promise<boolean> {
  if ('existing' in copy) return !!worktree.existing && worktree.branch === copy.existing
  if (worktree.existing) return false
  const base = copy.base ? await pickedBase(root, copy.base) : await worktreeBase(root, environmentBranch)
  return base === worktree.base
}
