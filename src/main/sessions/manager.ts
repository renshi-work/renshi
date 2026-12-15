import { randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, rmSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, relative } from 'node:path'
import { Notification, powerSaveBlocker, type BrowserWindow } from 'electron'
import type { Settings } from '../../shared/app-settings'
import type { BrowserId, ChatId } from '../../shared/core/ids'
import type { ChatMeta, CreateSessionOptions, SessionData, SessionMeta, SessionPlaceChange } from '../../shared/core/sessions'
import type { Worktree } from '../../shared/core/worktree'
import type { ProjectEnvironment } from '../../shared/core/projects'
import { isNoProject, NO_PROJECT } from '../../shared/core/no-project'
import { EVENT_CHANNEL, type ContractEvent } from '../../shared/ipc-contract'
import { mcpServersContract } from '../../features/mcp-servers/shared'
import { chatsContract } from '../../shared/contracts/chats'
import { sessionsContract } from '../../shared/contracts/sessions'
import { attachablesContract } from '../../shared/contracts/attachables'
import { systemContract } from '../../shared/contracts/system'
import { emitter } from '../ipc/contract'
import { closedChats, NEW_SESSION_TITLE, nextSlot, openChats, sessionMovable, shouldAutoSettle } from '../../shared/chats'
import { defaultEnvironment, findEnvironment } from '../../shared/core/environments'
import { contextDir, filesDir } from './briefing'
import { capturesContract } from '../../features/captures/shared'
import { clearPartition, dropProjectHistory, PlaywrightBridge, WindowBrowsers } from '../../features/browsers/main'
import { browsersContract } from '../../features/browsers/shared'
import type { Chat } from '../chats/chat'
import { notesFiles } from '../../features/notes/main'
import { findingsContract } from '../../features/findings/shared'
import { agentArtifactsContract } from '../../features/agent-artifacts/shared'
import { projectFilesContract } from '../../features/project-files/shared'
import { updateMenu } from '../shell/menu'
import { ToolServer } from '../tools/mcp'
import { adoptLegacyFolders, forgetProject, getProject, listProjects, noProjectDir } from '../projects/projects'
import { applySettingsAction, getSettings, onSettingsChange } from '../settings'
import { playSound } from '../shell/sound'
import { toolTelemetry } from '../../shared/telemetry'
import { reportError, track } from '../telemetry'
import { projectSkills } from '../../features/skills/shared'
import { flushSessions, loadSessions, removeSession } from './store'
import { git, hasCommits, mainCheckout, worktreeBase } from '../platform/git'
import { isInside, realTarget } from '../platform/paths'
import { createWorktree, disposeWorktree } from '../projects/worktrees'
import { newChatMeta, sendFirstMessage, Session } from './session'
import { errorMessage } from '../../shared/core/errors'
import { FolderWritesByFolder } from '../chats/folder-writes'

/** The worktree holds changes, or git could not tell (kept, to be safe). A folder removed outside Renshi holds nothing. */
const worktreeDirty = (cwd: string) =>
  existsSync(cwd)
    ? git(cwd, ['status', '--porcelain']).then(
        (out) => out !== '',
        () => true
      )
    : Promise.resolve(false)

/** Where a new session works: its project (or No project), folder, separate copy and environment. */
interface WorkPlace {
  project: string
  cwd: string
  worktree: Worktree | undefined
  environment?: ProjectEnvironment
  setupScript?: string
}

/** `~/…` for a folder in the home folder, as messages name it. */
const homeRelative = (path: string) => (isInside(homedir(), path) ? join('~', relative(homedir(), path)) : path)

/**
 * A No-project session's own folder, `<noProjectDir>/<id>`: no environment, no copy, no setup script. Refused inside a
 * git repository (git walks up: the session would show that repository's branch and changes as its own).
 */
async function noProjectPlace(id: string): Promise<WorkPlace> {
  const dir = noProjectDir()
  const cwd = join(dir, id)
  try {
    mkdirSync(cwd, { recursive: true })
  } catch (err) {
    throw new Error(`The folder ${homeRelative(dir)} could not be created: ${errorMessage(err).replace(/\.$/, '')}.`, { cause: err })
  }
  if ((await mainCheckout(cwd)) !== null) {
    rmSync(cwd, { recursive: true, force: true })
    throw new Error(`${homeRelative(dir)} is inside a git repository.`)
  }
  return { project: NO_PROJECT, cwd, worktree: undefined }
}

/** A No-project session's folder really is inside the No-project folder (links resolved), so deleting it is safe. */
function insideNoProjectDir(cwd: string): boolean {
  const root = realTarget(noProjectDir())
  const target = realTarget(cwd)
  return !!root && !!target && isInside(root, target)
}

/** How often the automatic settle rule runs, after the one at launch. */
const SETTLE_CHECK_MS = 60 * 60 * 1000

/** What the manager needs from the rest of the app. */
export interface SessionManagerHooks {
  /** Closes a deleted session's terminals; resolves once their shells exited (2 s at most), before its folder goes. */
  closeTerminals(sessionId: string): Promise<void>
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
  /** Every open chat of every session. */
  private chatsById = new Map<ChatId, Chat>()
  private activeId: string | null = null

  constructor(
    private win: BrowserWindow,
    private hooks: SessionManagerHooks
  ) {
    this.browsers = new WindowBrowsers(win, {
      sessions: () => [...this.sessions.values()].map((s) => ({ id: s.meta.id, browsers: s.browsers })),
      activeSessionId: () => this.activeId,
      emitState: (sessionId, browserId, state) => this.events.browsers.state({ sessionId, browserId, state }),
      menuChanged: () => this.updateMenu(),
      settings: () => getSettings()
    })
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
    const offSettings = onSettingsChange((settings) => {
      this.updateKeepAwake()
      for (const session of this.sessions.values()) {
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

  /** The launch's `deleteBlankSessions`: ⌘N waits for it, so it never reopens a session about to go. */
  private cleanup: Promise<void>
  /** ⌘N's session being created, per project: a second ⌘N meanwhile waits for it instead of making another. */
  private quickStarts = new Map<string, Promise<SessionMeta>>()
  /** Blank sessions made again elsewhere (`reconfigure`): old id → new id, for a notes save arriving late. */
  private replaced = new Map<string, string>()

  /**
   * At launch: the sessions left blank last time go, separate copy and all, except one whose copy holds changes
   * (never the user's edits). Nothing disappears while the app runs: ⌘N reuses a blank session instead.
   */
  private async deleteBlankSessions() {
    const blank = [...this.sessions.values()].filter((s) => s.blank())
    const keep = await Promise.all(blank.map((s) => (s.meta.worktree ? worktreeDirty(s.meta.cwd) : Promise.resolve(false))))
    await Promise.all(
      blank.filter((_, i) => !keep[i]).map((s) => this.delete(s.meta.id).catch((err: unknown) => console.warn('Could not delete a blank session:', errorMessage(err))))
    )
  }

  private unsubscribe: () => void

  /** The settings the open chats' briefings were last compared with. */
  private lastSettings: Settings = getSettings()

  /**
   * What the agents of a project are given changed (the user in Settings, or the agent through
   * the `settings` tools): its project settings, the global variables or its skills. The
   * briefings of its open chats are stale, so the next message carries the new environments,
   * variables, notes and skills (and Claude restarts with them).
   */
  private projectSettingsChanged(settings: Settings) {
    const before = this.lastSettings
    this.lastSettings = settings
    // Identity names, descriptions and bookmarks (theirs and the Private browsers') are in every briefing's Browser section.
    const names = (s: Settings) => JSON.stringify([s.browserIdentities.map((i) => [i.id, i.name, i.description, i.bookmarks]), s.privateBookmarks])
    // The installed apps' pages, by their names ("Other tools"); their manifests change with an update.
    const apps = (s: Settings) => JSON.stringify(s.apps.map((a) => [a.id, a.app, a.name, a.updatedAt]))
    const globalChanged = JSON.stringify(before.env) !== JSON.stringify(settings.env) || names(before) !== names(settings) || apps(before) !== apps(settings)
    const skillsChanged = JSON.stringify([before.skills, before.disabledSkills]) !== JSON.stringify([settings.skills, settings.disabledSkills])
    for (const session of this.sessions.values()) {
      const project = session.meta.project
      const stale =
        globalChanged ||
        JSON.stringify(before.projects[project]) !== JSON.stringify(settings.projects[project]) ||
        (skillsChanged && JSON.stringify(projectSkills(before, project)) !== JSON.stringify(projectSkills(settings, project)))
      if (stale) session.briefingsChanged()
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
    this.chatsById.delete(chatId)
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

  /** The open session a browser belongs to. */
  browserSession(id: BrowserId): Session | undefined {
    for (const session of this.sessions.values()) if (session.browsers.has(id)) return session
    return undefined
  }

  async start() {
    await this.tools.start()
  }

  isActive(id: string) {
    return this.activeId === id
  }

  /** The user is looking at this chat of `session`: the session is active and it is that session's active chat. */
  chatOnScreen(session: Session, chatId: ChatId) {
    return this.isActive(session.meta.id) && session.active.id === chatId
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

  /** Tells the user about a chat of `session`: a sound if they want one, a banner when they are not looking at it. */
  notify(owner: Session, chat: ChatMeta, kind: 'finish' | 'approval', body: string) {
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
      report: !session || session.findings.list().length > 0 || chats.some((c) => c.profile.tools.results),
      reopen: !!session && closedChats(session.meta).length > 0,
      fullScreen: page && this.browsers.fullScreen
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

  /** The session of an open chat (throws when the chat is closed or gone): IPC reaches its features through it, e.g. `chatSession(id).uploads`. */
  chatSession(id: ChatId): Session {
    return this.require(this.chat(id).session.id)
  }

  activate(id: string | null) {
    this.activeId = id && this.sessions.has(id) ? id : null
    if (this.activeId) {
      const session = this.require(this.activeId)
      // Its agent artifacts are watched from the first time it is shown (or a message goes out), not from launch.
      session.agentArtifacts.start()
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
    this.browsers.reset()
    this.activate(null)
  }

  // ---- sessions ------------------------------------------------------------

  list(): SessionMeta[] {
    return [...this.sessions.values()].map((s) => s.meta).sort((a, b) => b.createdAt - a.createdAt)
  }

  async create(opts: CreateSessionOptions): Promise<SessionMeta> {
    const id = randomUUID()
    const title = opts.title?.trim()
    const place = isNoProject(opts.project) ? await noProjectPlace(id) : await this.projectPlace(opts, title)
    const now = Date.now()
    const chat = newChatMeta(id, nextSlot([]), opts)
    const chatId = chat.id
    const meta: SessionMeta = {
      id,
      title: title || NEW_SESSION_TITLE,
      project: place.project,
      cwd: place.cwd,
      worktree: place.worktree,
      files: 'session',
      environment: place.environment && { id: place.environment.id, name: place.environment.name },
      startUrl: (opts.startUrl ?? place.environment?.url)?.trim() || undefined,
      createdAt: now,
      updatedAt: now,
      activityAt: now,
      chats: [chat],
      activeChat: chatId
    }
    const session = new Session({ meta, findings: [], artifacts: [], agentArtifacts: [], comments: [], fileComments: [], chats: { [chatId]: { items: [], attached: [] } } }, this)
    this.add(session)
    session.save()
    session.active.save()
    this.events.sessions.meta({ meta })
    const first = session.active
    const script = place.setupScript?.trim()
    if (meta.worktree && script) session.runSetup(script, first)
    // Errors end up in the transcript as a notice.
    // The worktree exists now: what was attached before the session existed goes with the first message.
    void sendFirstMessage(first, opts).catch((err: unknown) => first.notice('error', errorMessage(err)))
    return meta
  }

  /** Where a session of a project works: its environment, and a separate copy or the project folder. */
  private async projectPlace(opts: CreateSessionOptions, title: string | undefined): Promise<WorkPlace> {
    const project = getProject(opts.project)
    if (!project) throw new Error('Add the project first.')
    const settings = getSettings()
    const projectSettings = settings.projects[project.path] ?? {}
    const environment = opts.environment ? findEnvironment(projectSettings, opts.environment) : defaultEnvironment(projectSettings)
    if (!environment) throw new Error('That environment no longer exists. Choose another one.')
    // A separate copy (worktree) or the project folder: the dialog's pick, else the project's default. A repository
    // with no commit yet has nothing to branch from, so it works in the project folder until its first commit.
    const separate = project.git && (opts.worktree ?? projectSettings.worktrees !== false) && (await hasCommits(project.path))
    const workspace = separate
      ? await createWorktree(project, title, environment.branch).catch((err: unknown) => {
          throw new Error(`Could not create the separate copy: ${errorMessage(err)}`)
        })
      : { cwd: project.path, worktree: undefined }
    return { project: project.path, ...workspace, environment, setupScript: projectSettings.setupScript }
  }

  /** ⌘N: the project's blank session (the newest) if it has one, else a new one with no message. */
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
    const separate = !!project.git && (change.worktree ?? !!s.meta.worktree)
    if (separate && !(await hasCommits(project.path))) {
      throw new Error('This repository has no commit yet, so there is nothing to make a separate copy from. Commit once, then try again.')
    }
    const worktree = s.meta.worktree
    const sameFolder = separate === !!worktree && (!worktree || (await worktreeBase(project.path, environment.branch)) === worktree.base)
    if (sameFolder) {
      // No agent has started, so no briefing went out with the old one.
      s.meta.environment = { id: environment.id, name: environment.name }
      s.meta.startUrl = environment.url?.trim() || undefined
      s.browsers.syncSignIns()
      s.touch()
      return s.meta
    }
    const chat = s.active.meta
    const meta = await this.create({
      project: project.path,
      environment: environment.id,
      worktree: separate,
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
    return this.sessions.get(id)?.state() ?? null
  }

  async delete(id: string) {
    const s = this.sessions.get(id)
    if (!s) return
    const terminalsClosed = this.hooks.closeTerminals(id)
    this.tools.closeSession(id)
    s.dispose()
    for (const chatId of s.chats.keys()) this.unregister(chatId)
    this.sessions.delete(id)
    if (this.activeId === id) this.activeId = null
    removeSession(id)
    notesFiles.remove(id)
    this.events.sessions.deleted({ sessionId: id })
    // Drop the cookies and site data of its chats' old browsers and of its private ones along with it (identities stay).
    const partitions = [
      ...s.meta.chats.flatMap((c) => c.browserPartition ?? []),
      ...s.browsers.list().filter((b) => b.meta.kind === 'private').map((b) => b.partition)
    ]
    for (const partition of new Set(partitions)) await clearPartition(partition).catch(() => {})
    // A shell still in the folder would keep Windows from removing it.
    await terminalsClosed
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
        agent: chat.meta.provider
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
    for (const session of this.sessions.values()) session.attachables.release()
  }

  contextFolder = (id: string) => contextDir(this.require(id).meta)

  shutdown() {
    this.unsubscribe()
    clearInterval(this.settleTimer)
    for (const s of this.sessions.values()) s.dispose()
    if (this.awakeBlocker !== null) powerSaveBlocker.stop(this.awakeBlocker)
    flushSessions()
    this.tools.stop()
    void this.playwright.dispose()
  }
}
