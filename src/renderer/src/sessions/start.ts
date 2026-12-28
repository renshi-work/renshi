import type { JSONContent } from '@tiptap/react'
import { activeChat, chatTargetName } from '../../../shared/chats'
import { lastProjectProfile, resolveProfile } from '../../../shared/profiles'
import { appItemTitle } from '../../../shared/core/messages'
import type { ChatId } from '../../../shared/core/ids'
import type { ProviderId } from '../../../shared/core/agents'
import type { CreateSessionOptions, SessionMeta, SessionPlaceChange } from '../../../shared/core/sessions'
import type { MessagePart } from '../../../shared/core/transcript'
import type { SentVia } from '../../../shared/core/telemetry'
import type { Project } from '../../../shared/core/projects'
import { isNoProject, NO_PROJECT } from '../../../shared/core/no-project'
import type { Settings } from '../../../shared/app-settings'
import type { AppInstallation, AppObject } from '../../../features/apps/shared'
import { noAgentReady, providerUsable, startingModel, type AgentCatalogs, type ProviderStatus } from '../../../features/agents/shared'
import type { AddProjectKind } from '@/lib/add-project'
import type { SessionRequest } from '@/lib/workspace'
import { errorMessage } from '@/lib/errors'
import type { Unsent } from './unsent'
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
  /** New session: the same list in a dialog, its first project highlighted; null when dismissed. */
  pickProject(projects: Project[]): Promise<Project | null>
  rememberProject(objects: AppObject[], path: string): void
  /** Adds a project that way; App calls `projectAdded` / `noProjectAdded` with the outcome. */
  addProject(kind: AddProjectKind): void

  /** The composer drafts, and how a draft is written (message-editor's `textDoc` / `partsToDoc`). */
  drafts: {
    get(chat: ChatId): DraftDoc | undefined
    has(chat: ChatId): boolean
    set(chat: ChatId, doc: DraftDoc): void
    /** The same, for a composer that may be on screen. */
    put(chat: ChatId, doc: DraftDoc): void
    move(from: ChatId, to: ChatId): void
    text(prompt: string): DraftDoc
    parts(parts: Array<{ text: string } | { artifactId: string }>, title: (id: string) => string): DraftDoc
  }
  /** The drafts not sent yet and their first messages (sessions/unsent.ts). */
  unsent: {
    add(meta: SessionMeta): void
    /** The message a project keeps. */
    of(project: string): Unsent | undefined
    /** Its box holds words. */
    written(id: string): boolean
    /** Its box holds words, or its workspace something open (a view, a browser): never dropped as blank. */
    kept(id: string): boolean
    sending(id: string): boolean
    blank(): string[]
    forget(id: string): void
    /** Sends a first message; a failure gives it back to the page, and says why. */
    send(draft: { id: string; chatId: ChatId; name?: string }, doc: DraftDoc, parts: MessagePart[], via: SentVia): Promise<boolean>
  }
  /** The first message of "Create app": the build-app skill called the agent's way. */
  buildAppPrompt(provider: ProviderId): string
  /** A Session request to that session (commands/session-channel.ts). */
  post(sessionId: string, request: SessionRequest): void
  toastError(title: string, description: string): void
  clients: {
    sessions: Pick<Api['sessions'], 'quickStart' | 'create' | 'reconfigure' | 'rename' | 'draft' | 'moveDraft' | 'discardDraft'>
    projects: Pick<Api['projects'], 'hasCommits'>
    apps: Pick<Api['apps'], 'attachItem' | 'edit'>
    chats: Pick<Api['chats'], 'activate'>
  }
}

export interface SessionStarter {
  /** The pencil, ⌘N, the palette: asks for the project when there are several, `current` (a Project.path or `NO_PROJECT`) first. */
  newSession(options?: { current?: string; text?: string }): Promise<void>
  /** Another project for the new session page on screen; `beforeMove` runs when its message goes there. True once it moved. */
  moveDraft(meta: SessionMeta, project: Project, beforeMove: () => void): Promise<boolean>
  /** `path`: a Project.path or `NO_PROJECT`. */
  newSessionIn(path: string): void
  /** The new session page of `place`; the session it opened, if any. */
  openDraft(place: StartPlace, message?: QuickStartMessage): Promise<string | undefined>
  quickStart(place: StartPlace, message?: QuickStartMessage): Promise<SessionMeta | undefined>
  enterProject(project: Project): void
  startSession(request: CreateSessionOptions, project?: Project): Promise<SessionMeta | undefined>
  /** `project` unset: the start was in No project. */
  retry(project: Project | undefined, retry: NewSessionRetry): Promise<unknown>
  reconfigure(meta: SessionMeta, change: SessionPlaceChange): Promise<void>
  startFromApp(objects: AppObject[], options?: { project?: string; prompt?: string; send?: boolean }): Promise<string | undefined>
  buildApp(): void
  editApp(installation: AppInstallation, prompt?: string): Promise<void>
  /**
   * Attach to chat: into `target`, else the chat on screen; `'new'`, or neither, starts a session with it
   * (`startFromApp`). The chat it went into, undefined when none.
   */
  attachObject(object: AppObject, target?: ChatId | 'new'): Promise<AttachedChat | undefined>
  /** Shows a chat: its session opens on it, the caret in its composer. */
  showChat(chat: ChatId): Promise<void>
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

/** The chat an item was attached to; `shown`: its session is on screen (the chat activated), else nothing moved. */
export interface AttachedChat {
  session: string
  chat: ChatId
  /** As the apps' list of chats names it (`chatTargetName`). */
  name: string
  shown: boolean
}

/** The skill a "Create app" message calls, whatever the agent's way of writing it. */
const BUILD_APP_SKILL = 'build-app'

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

  /** A draft's first message, in its box or sent at once: the apps' items as pills, then the words. */
  const writeMessage = async ({ id, activeChat }: SessionMeta, place: StartPlace, { appItems = [], prompt, send }: QuickStartMessage) => {
    const titles = new Map<string, string>()
    // The apps are told a session started on their items at Send (main), not now.
    for (const item of appItems) titles.set(await ports.clients.apps.attachItem(activeChat, item), appItemTitle(item))
    const pills = [...titles.keys()].flatMap((artifactId, i) => (i ? [{ text: ' ' }, { artifactId }] : [{ artifactId }]))
    const parts = !pills.length ? [{ text: prompt }] : prompt || !send ? [...pills, { text: ` ${prompt}` }] : pills
    const doc = pills.length ? ports.drafts.parts(parts, (id) => titles.get(id) ?? '') : ports.drafts.text(prompt)
    if (!send) return ports.drafts.put(activeChat, doc)
    // Not awaited: the page opens on the message while its session is made.
    void ports.unsent.send({ id, chatId: activeChat, name: isNoProject(place) ? undefined : place.name }, doc, parts, 'app_button')
  }

  /**
   * The new session page: a draft in `place` (main's `SessionDrafts`), where nothing exists until its first message is
   * sent. The one on screen, else the place's unsent message, else a new one on the starting defaults. `message` is
   * written in the box (or sent), never over words already there.
   */
  const openDraft = async (place: StartPlace, message?: QuickStartMessage): Promise<string | undefined> => {
    const path = isNoProject(place) ? NO_PROJECT : place.path
    const shown = ports.onSessionScreen() ? ports.openMeta() : undefined
    const here = shown?.draft && shown.project === path && !ports.unsent.sending(shown.id) ? shown : undefined
    if (!message) {
      const kept = ports.unsent.of(path)
      if (here && (ports.unsent.kept(here.id) || !kept)) {
        ports.post(here.id, { kind: 'show-chat', chatId: here.activeChat })
        return here.id
      }
      if (kept) {
        void ports.open(kept.id)
        return kept.id
      }
    }
    const token = Date.now()
    starting = token
    try {
      let meta = here && !ports.unsent.written(here.id) ? here : undefined
      if (!meta) {
        const request = startingRequest(place)
        if (agentNotReady(request)) throw new Error(AGENT_NOT_READY)
        meta = await ports.clients.sessions.draft(request)
        ports.unsent.add(meta)
      }
      if (message) await writeMessage(meta, place, message)
      // Navigated meanwhile: a message stays its project's, an empty page goes with the next one opened.
      if (starting !== token) return meta.id
      const blank = ports.unsent.blank().filter((id) => id !== meta.id)
      await ports.open(meta.id)
      for (const id of blank) {
        ports.unsent.forget(id)
        ports.clients.sessions.discardDraft(id).catch(ignore)
      }
      return meta.id
    } catch (err) {
      if (starting !== token) return
      ports.leaveFor({ state: 'error', project: isNoProject(place) ? undefined : place, error: errorMessage(err), retry: { kind: 'draft', message } })
    }
  }

  /**
   * The project's blank session if it has one, else a new one with no message, on the starting defaults, then opens
   * it: "Edit with the agent", which writes in the session's folder at once. `message` is written in the composer.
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
      if (message && draft && JSON.stringify(draft) !== JSON.stringify(ports.drafts.text(message.prompt)))
        meta = await ports.clients.sessions.create(request)
      const chatId = activeChat(meta).id
      if (message && !ports.drafts.has(chatId)) ports.drafts.set(chatId, ports.drafts.text(message.prompt))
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

  /**
   * An app's `startSession`: the new session page of `project`, else of the one the user picks; its first message
   * written in the box (the item's pill, then the app's words), or sent with `send`.
   */
  const startFromApp: SessionStarter['startFromApp'] = async (objects, options = {}) => {
    if (noAgentReady(ports.providers())) return void ports.showAgentSettings()
    const project = ports.projects().find((p) => p.path === options.project) ?? (await pickStartProject(objects))
    if (!project) return
    const prompt = options.prompt?.trim() ?? ''
    return openDraft(project, objects.length || prompt ? { appItems: objects, prompt, send: options.send } : undefined)
  }

  /** The chat activated in its session on screen, the caret in its composer. */
  const showIn = async (session: SessionMeta, chat: ChatId) => {
    if (session.activeChat !== chat) await ports.clients.chats.activate(chat)
    ports.post(session.id, { kind: 'focus-chat', chat })
  }

  return {
    openDraft,
    quickStart,
    startSession,

    /**
     * New session without a project named: asked, unless there is only one. `current` first (the sidebar chip's), else
     * the project on screen, else the latest; the others by last use. The chip on No project: there, not asked. `text`
     * is written in the box. With no agent ready, Settings → Agents; with no project, home.
     */
    async newSession({ current, text } = {}) {
      if (noAgentReady(ports.providers())) return ports.showAgentSettings()
      const message = text ? { prompt: text } : undefined
      if (isNoProject(current)) return void (await openDraft(NO_PROJECT, message))
      const projects = ports.orderedProjects()
      const likely = current ?? ports.openMeta()?.project
      const first = projects.find((p) => p.path === likely) ?? projects[0]
      if (!first) return ports.showHome()
      const project = projects.length > 1 ? await ports.pickProject([first, ...projects.filter((p) => p !== first)]) : first
      if (project) await openDraft(project, message)
    },

    /** The message follows to the new project, unless one already waits there: that one opens, this one stays. */
    async moveDraft(meta, project, beforeMove) {
      if (project.path === meta.project) return false
      const kept = ports.unsent.of(project.path)
      if (kept) {
        await ports.open(kept.id)
        return false
      }
      beforeMove()
      try {
        ports.unsent.add(await ports.clients.sessions.moveDraft(meta.id, project.path))
        return true
      } catch (err) {
        ports.placeError(errorMessage(err))
        return false
      }
    },

    /** A "New session" that names its project: the new session page there. With no agent ready, Settings → Agents; with no project, home. */
    newSessionIn(path) {
      if (noAgentReady(ports.providers())) return ports.showAgentSettings()
      if (isNoProject(path)) return void openDraft(NO_PROJECT)
      const project = ports.projects().find((p) => p.path === path)
      if (!project) return ports.showHome()
      void openDraft(project)
    },

    /** A project just added, its setup skipped: its new session page. */
    enterProject(project) {
      if (noAgentReady(ports.providers())) return ports.showHome()
      void openDraft(project)
    },

    retry: (project, retry) =>
      retry.kind === 'create'
        ? startSession(retry.request)
        : retry.kind === 'draft'
          ? openDraft(project ?? NO_PROJECT, retry.message)
          : quickStart(project ?? NO_PROJECT, retry.message),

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

    startFromApp,

    /**
     * "Create app" in the Marketplace: No project's new session page, its first message calling the skill. One already
     * started there opens as it is; so does any other message waiting there while the chip does not offer No project (it
     * has no session yet), since nothing else leads back to it.
     */
    buildApp() {
      if (noAgentReady(ports.providers())) return ports.showAgentSettings()
      showNoProject()
      const { provider } = startingModel(ports.settings(), ports.providers(), ports.catalogs())
      const kept = ports.unsent.of(NO_PROJECT)
      const started = !!kept && JSON.stringify(ports.drafts.get(kept.chatId)).includes(BUILD_APP_SKILL)
      if (kept && (started || !ports.sessions().some((s) => isNoProject(s.project)))) return void ports.open(kept.id)
      void openDraft(NO_PROJECT, { prompt: ports.buildAppPrompt(provider) })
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
     * the one on screen, else a new session with it (the page stays: the app's toast offers Open). The new session page
     * on screen is a chat too, its unsent message the one the pill goes in, but not while that message is being sent.
     * In the session on screen the chat is activated, the caret after the pill, so the user writes on.
     */
    async attachObject(object, target) {
      const screen = ports.onSessionScreen() ? ports.openMeta() : undefined
      // The new session page is in no list of sessions; while its message is being sent it takes nothing.
      const page = screen?.draft && !ports.unsent.sending(screen.id) ? screen : undefined
      const chatId = target === 'new' ? undefined : (target ?? (screen?.draft ? page : screen)?.activeChat)
      if (!chatId) return void (await startFromApp([object]))
      const session = [...ports.sessions(), ...(page ? [page] : [])].find((s) => s.chats.some((c) => c.id === chatId))
      const chatMeta = session?.chats.find((c) => c.id === chatId)
      if (!session || !chatMeta) return
      try {
        await ports.clients.apps.attachItem(chatMeta.id, object)
        const shown = ports.onSessionScreen() && ports.activeId() === session.id
        if (shown) await showIn(session, chatMeta.id)
        return { session: session.id, chat: chatMeta.id, name: chatTargetName(session, chatMeta), shown }
      } catch (err) {
        console.error('Attach to chat:', err)
      }
    },

    async showChat(chat) {
      const session = ports.sessions().find((s) => s.chats.some((c) => c.id === chat))
      if (!session) return
      if (session.id !== ports.activeId() || !ports.onSessionScreen()) await ports.open(session.id)
      await showIn(session, chat)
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
