import type { JSONContent } from '@tiptap/react'
import { activeChat, NEW_APP_TITLE, NEW_SESSION_TITLE } from '../../../shared/chats'
import { lastProjectProfile, resolveProfile } from '../../../shared/profiles'
import { appItemTitle } from '../../../shared/core/messages'
import type { ChatId } from '../../../shared/core/ids'
import type { ProviderId } from '../../../shared/core/agents'
import type { CreateSessionOptions, SessionMeta, SessionPlaceChange } from '../../../shared/core/sessions'
import type { Project } from '../../../shared/core/projects'
import { isNoProject, NO_PROJECT } from '../../../shared/core/no-project'
import type { Settings } from '../../../shared/app-settings'
import type { AppInstallation, AppObject } from '../../../features/apps/shared'
import { noAgentReady, providerUsable, startingModel, type AgentCatalogs, type ProviderStatus } from '../../../features/agents/shared'
import type { AddProjectKind } from '@/lib/add-project'
import type { SessionRequest } from '@/lib/workspace'
import { errorMessage } from '@/lib/errors'
import type { NewSessionRetry, NewSessionState, QuickStartMessage } from '@/screens/NewSession'
import { ignore } from '@/lib/report'

/** A composer draft (`drafts` in chat/chats.ts). */
export type DraftDoc = JSONContent

type Api = Window['api']

/** Where a session starts: a project, or No project (Create app, Edit with the agent). */
export type StartPlace = Project | typeof NO_PROJECT

/** What the starter reads and does; App builds it, each getter reading what is on screen now. */
export interface StarterPorts {
  settings(): Settings
  providers(): ProviderStatus[]
  catalogs(): AgentCatalogs
  projects(): Project[]
  /** The projects, most recently used first. */
  orderedProjects(): Project[]
  sessions(): SessionMeta[]
  /** The session on screen (or last loaded), whatever the screen. */
  openMeta(): SessionMeta | undefined
  activeId(): string | null
  onSessionScreen(): boolean

  /** Opens a session (cancels a start in flight, as any navigation does). */
  open(id: string, chatId?: ChatId): Promise<void>
  /** Leaves the session on screen for the new-session screen in that state (cancels a start in flight). */
  leaveFor(state: NewSessionState): void
  /** Sets the new-session screen without leaving anything (a created session's error). */
  setNewScreen(state: NewSessionState): void
  showHome(): void
  /** The project the sidebar's chip shows (a path, `NO_PROJECT`, or null for All projects). */
  chipProject(): string | null
  /** Puts the chip back on All projects. */
  showAllProjects(): void
  /** Settings → Agents: no agent is ready. */
  showAgentSettings(): void
  /** A blank session's environment or folder could not change. */
  placeError(message: string): void

  /** "Start session in": the picker over the likely projects; a way to add one, or null when dismissed. */
  askProject(objects: AppObject[], current: string | undefined): Promise<Project | AddProjectKind | null>
  rememberProject(objects: AppObject[], path: string): void
  /** Adds a project that way; App calls `projectAdded` / `noProjectAdded` with the outcome. */
  addProject(kind: AddProjectKind): void

  /** The composer drafts, and how a draft is written (message-editor's `textDoc` / `partsToDoc`). */
  drafts: {
    get(chat: ChatId): DraftDoc | undefined
    has(chat: ChatId): boolean
    set(chat: ChatId, doc: DraftDoc): void
    move(from: ChatId, to: ChatId): void
    text(prompt: string): DraftDoc
    parts(parts: Array<{ text: string } | { artifactId: string }>, title: (id: string) => string): DraftDoc
  }
  /** The first message of "Create app": the build-app skill called the agent's way. */
  buildAppPrompt(provider: ProviderId): string
  /** A Session request to that session (commands/session-channel.ts). */
  post(sessionId: string, request: SessionRequest): void
  toastError(title: string, description: string): void
  clients: {
    sessions: Pick<Api['sessions'], 'quickStart' | 'create' | 'reconfigure' | 'rename'>
    projects: Pick<Api['projects'], 'hasCommits'>
    apps: Pick<Api['apps'], 'attachItem' | 'edit'>
    chats: Pick<Api['chats'], 'send' | 'activate'>
  }
}

export interface SessionStarter {
  newSessionIn(path?: string): void
  quickStart(place: StartPlace, message?: QuickStartMessage): Promise<SessionMeta | undefined>
  enterProject(project: Project): void
  startSession(request: CreateSessionOptions, project?: Project): Promise<SessionMeta | undefined>
  /** `project` unset: the start was in No project. */
  retry(project: Project | undefined, retry: NewSessionRetry): Promise<unknown>
  reconfigure(meta: SessionMeta, change: SessionPlaceChange): Promise<void>
  startFromApp(objects: AppObject[], options?: { project?: string; prompt?: string; send?: boolean }): Promise<string | undefined>
  buildApp(): void
  editApp(installation: AppInstallation, prompt?: string): Promise<void>
  attachObject(object: AppObject, target?: ChatId): Promise<void>
  /** A project was added; true when a "Start session" was waiting for it (it goes on there). */
  projectAdded(project: Project): boolean
  /** Adding a project was dismissed or failed: a "Start session" waiting for one ends. */
  noProjectAdded(): void
  /** A navigation: the session being created is not opened when it arrives. */
  cancel(): void
  /** That session is being made again elsewhere (`reconfigure`): its deletion is not the user's. */
  isReplacing(id: string): boolean
  /** The ports to use from now on. */
  connect(ports: StarterPorts): void
}

const AGENT_NOT_READY = 'That agent is not ready. Install it and sign in, then check Settings → Agents.'

/**
 * Every way a session starts: sessions/CLAUDE.md. Made once; `connect` gives it the ports of the host's latest render
 * (App's), each read when used.
 */
export function createSessionStarter(initial?: StarterPorts): SessionStarter {
  let current = initial
  const ports = new Proxy({} as StarterPorts, {
    get: (_target, key) => {
      if (!current) throw new Error('The session starter is not connected yet.')
      return Reflect.get(current, key)
    }
  })
  // The session being created; a navigation in the meantime cancels opening it.
  let starting = 0
  // A blank session being made again elsewhere (`reconfigure`), which opens the new one itself.
  let replacing: string | null = null
  // "Start session" with no project yet: it goes on in the one being added (null: none was).
  let projectWanted: ((project: Project | null) => void) | null = null
  const wantedProject = (project: Project | null) => {
    projectWanted?.(project)
    projectWanted = null
  }
  /** What a session on the starting defaults asks for (all of them editable in the composer until the first message). */
  const startingRequest = (place: StartPlace): CreateSessionOptions => {
    const settings = ports.settings()
    const model = startingModel(settings, ports.providers(), ports.catalogs())
    const noProject = isNoProject(place)
    return {
      project: noProject ? NO_PROJECT : place.path,
      provider: model.provider,
      model: model.model,
      effort: model.effort,
      fast: model.fast,
      permissionMode: settings.defaultPermissionMode,
      // No project: the default profile, not the last one used there.
      profile: noProject ? resolveProfile(settings, settings.defaultProfile).id : lastProjectProfile(ports.sessions(), place.path, settings)
    }
  }
  const agentNotReady = (request: CreateSessionOptions) => {
    const providers = ports.providers()
    return providers.length > 0 && !providerUsable(providers, request.provider ?? ports.settings().defaultProvider)
  }

  /**
   * The project's blank session if it has one, else a new one with no message, on the starting defaults, then opens
   * it. `message` (an app's "Start session", "Create app", "Edit with the agent") is written in the composer.
   */
  const quickStart = async (place: StartPlace, message?: QuickStartMessage) => {
    const settings = ports.settings()
    const request = startingRequest(place)
    const project = isNoProject(place) ? undefined : place
    const token = Date.now()
    starting = token
    // A blank session to reopen answers at once: the "Starting a session…" screen only shows for a real wait. A
    // repository with no commit yet works in the project folder whatever the default (main's `create`).
    const separate =
      project?.git && settings.projects[project.path]?.worktrees !== false
        ? ports.clients.projects.hasCommits(project.path).catch(() => false)
        : Promise.resolve(false)
    const creating = setTimeout(() => {
      void separate.then((separate) => {
        if (starting !== token) return
        ports.leaveFor({ state: 'creating', project, separate })
        starting = token
      }).catch(ignore)
    }, 150)
    try {
      if (agentNotReady(request)) throw new Error(AGENT_NOT_READY)
      let meta = await ports.clients.sessions.quickStart(request)
      // The user is writing something else in the blank session: a request of its own gets a session of its own.
      const draft = ports.drafts.get(activeChat(meta).id)
      if (message && !message.appItems?.length && draft && JSON.stringify(draft) !== JSON.stringify(ports.drafts.text(message.prompt)))
        meta = await ports.clients.sessions.create(request)
      const chatId = activeChat(meta).id
      if (message?.appItems?.length) {
        // The apps' items: their pills first, then the app's words, the caret after them (or sent at once).
        const titles = new Map<string, string>()
        for (const item of message.appItems) titles.set(await ports.clients.apps.attachItem(chatId, item, true), appItemTitle(item))
        const pills = [...titles.keys()].flatMap((artifactId, i) => (i ? [{ text: ' ' }, { artifactId }] : [{ artifactId }]))
        const parts = [...pills, { text: ` ${message.prompt}` }]
        // Not awaited: the turn (and a new copy's setup) may take a while; the session opens on it at once.
        if (message.send)
          void ports.clients.chats.send(chatId, message.prompt ? parts : pills).catch((err) => console.error('Start session:', err))
        else if (!ports.drafts.has(chatId))
          ports.drafts.set(
            chatId,
            ports.drafts.parts(parts, (id) => titles.get(id) ?? '')
          )
      } else if (message && !ports.drafts.has(chatId)) ports.drafts.set(chatId, ports.drafts.text(message.prompt))
      if (starting === token) void ports.open(meta.id)
      return meta
    } catch (err) {
      if (starting !== token) return
      ports.leaveFor({ state: 'error', project, error: errorMessage(err), retry: { kind: 'blank', message } })
    } finally {
      clearTimeout(creating)
    }
  }

  /** Creates the session (worktree, first message and all: the setup session), then opens it. */
  const startSession = async (request: CreateSessionOptions, project = ports.projects().find((p) => p.path === request.project)) => {
    if (!project) return void ports.showHome()
    const separate = !!project.git && (request.worktree ?? ports.settings().projects[project.path]?.worktrees !== false)
    ports.leaveFor({ state: 'creating', project, separate })
    const token = Date.now()
    starting = token
    try {
      if (agentNotReady(request)) throw new Error(AGENT_NOT_READY)
      const meta = await ports.clients.sessions.create(request)
      if (starting === token) void ports.open(meta.id)
      return meta
    } catch (err) {
      if (starting === token)
        ports.setNewScreen({ state: 'error', project, error: errorMessage(err), retry: { kind: 'create', request } })
    }
  }

  /** A No-project session about to open: the chip on a project would leave its card out of the list, so it shows them all. */
  const showNoProject = () => {
    const chip = ports.chipProject()
    if (chip && !isNoProject(chip)) ports.showAllProjects()
  }

  /** Where a session an app starts goes: asked, unless there is only one project. Null when dismissed. */
  const pickStartProject = async (objects: AppObject[]) => {
    const projects = ports.projects()
    if (projects.length === 1) return projects[0]
    const current = ports.onSessionScreen() ? ports.openMeta()?.project : undefined
    const choice = await ports.askProject(objects, current)
    if (typeof choice === 'string')
      return new Promise<Project | null>((resolve) => {
        projectWanted = resolve
        ports.addProject(choice)
      })
    if (choice) ports.rememberProject(objects, choice.path)
    return choice
  }

  return {
    quickStart,
    startSession,

    /**
     * ⌘N and every "New session": straight to a blank session's composer in `path` (`NO_PROJECT` too: the chip on No
     * project), else the current session's project (not No project), else the most recent one. With no agent ready,
     * Settings → Agents; with no project, home.
     */
    newSessionIn(path) {
      if (noAgentReady(ports.providers())) return ports.showAgentSettings()
      if (isNoProject(path)) return void quickStart(NO_PROJECT)
      const onScreen = ports.openMeta()?.project
      const target = path ?? (isNoProject(onScreen) ? undefined : onScreen) ?? ports.orderedProjects()[0]?.path
      const project = ports.projects().find((p) => p.path === target)
      if (!project) return ports.showHome()
      void quickStart(project)
    },

    /** A project just added, its setup skipped: its blank session, so files, browsers and the composer are ready. */
    enterProject(project) {
      if (noAgentReady(ports.providers())) return ports.showHome()
      void quickStart(project)
    },

    retry: (project, retry) => (retry.kind === 'blank' ? quickStart(project ?? NO_PROJECT, retry.message) : startSession(retry.request)),

    /** Another environment or folder for the blank session on screen; made again elsewhere, it opens with the draft. */
    async reconfigure(meta, change) {
      // Its 'deleted' event comes before the answer: the session on screen is being replaced, not removed.
      replacing = meta.id
      try {
        const next = await ports.clients.sessions.reconfigure(meta.id, change)
        if (next.id === meta.id) return
        ports.drafts.move(activeChat(meta).id, next.activeChat)
        if (ports.activeId() === meta.id) void ports.open(next.id)
      } catch (err) {
        ports.placeError(errorMessage(err))
      } finally {
        replacing = null
      }
    },

    /**
     * An app's `startSession`: a blank session in `project`, else in the one the user picks; its first message written
     * in the composer (the item's pill, then the app's words), or sent with `send`.
     */
    async startFromApp(objects, options = {}) {
      if (noAgentReady(ports.providers())) return void ports.showAgentSettings()
      const project = ports.projects().find((p) => p.path === options.project) ?? (await pickStartProject(objects))
      if (!project) return
      const prompt = options.prompt?.trim() ?? ''
      if (objects.length) return (await quickStart(project, { appItems: objects, prompt, send: options.send }))?.id
      if (!options.send) return (await quickStart(project, { prompt }))?.id
      // startSession(null, { prompt, send: true }): the session starts working on its first message at once.
      return (await startSession({ ...startingRequest(project), prompt }, project))?.id
    },

    /**
     * "Create app" in the Marketplace: No project's blank session, its first message calling the skill, titled "New
     * app" until that message names it.
     */
    buildApp() {
      if (noAgentReady(ports.providers())) return ports.showAgentSettings()
      showNoProject()
      const { provider } = startingModel(ports.settings(), ports.providers(), ports.catalogs())
      void quickStart(NO_PROJECT, { prompt: ports.buildAppPrompt(provider) })
        .then((meta) => (meta?.title === NEW_SESSION_TITLE ? ports.clients.sessions.rename(meta.id, NEW_APP_TITLE) : undefined))
        .catch(ignore)
    },

    /**
     * "Edit with the agent" on an app: a session in No project, the app's latest version as a folder artifact there,
     * opened, with a first message started.
     */
    async editApp(installation, prompt = `Change the app "${installation.name}": `) {
      if (noAgentReady(ports.providers())) return ports.showAgentSettings()
      showNoProject()
      const meta = await quickStart(NO_PROJECT, { prompt })
      if (!meta) return
      try {
        const { artifactId } = await ports.clients.apps.edit(installation.id, meta.id)
        await ports.clients.sessions.rename(meta.id, `Edit ${installation.name}`)
        await ports.open(meta.id)
        // Held until the session's workspace is on screen.
        ports.post(meta.id, { kind: 'open-artifact', id: artifactId })
      } catch (err) {
        ports.toastError(`Could not open ${installation.name} to edit it`, errorMessage(err))
      }
    },

    /**
     * An app's item handed to a chat (Attach to chat): its pill at the end of the message. Into the chat given, else
     * the one on screen; the session opens on it, the caret after the pill, so the user writes on.
     */
    async attachObject(object, target) {
      const chatId = target ?? (ports.onSessionScreen() ? ports.openMeta()?.activeChat : undefined)
      const session = ports.sessions().find((s) => s.chats.some((c) => c.id === chatId))
      const chatMeta = session?.chats.find((c) => c.id === chatId)
      if (!session || !chatMeta) return
      try {
        await ports.clients.apps.attachItem(chatMeta.id, object)
        if (session.id !== ports.activeId()) await ports.open(session.id)
        if (session.activeChat !== chatMeta.id) await ports.clients.chats.activate(chatMeta.id)
        ports.post(session.id, { kind: 'focus-chat', chat: chatMeta.id })
      } catch (err) {
        console.error('Attach to chat:', err)
      }
    },

    projectAdded(project) {
      if (!projectWanted) return false
      wantedProject(project)
      return true
    },
    noProjectAdded: () => wantedProject(null),
    cancel() {
      starting = 0
    },
    isReplacing: (id) => replacing === id,
    connect(next) {
      current = next
    }
  }
}
