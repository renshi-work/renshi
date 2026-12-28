import { randomUUID } from 'node:crypto'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { basename, join } from 'node:path'
import { app, session as electronSession } from 'electron'
import { recordsChat, type Attachable } from '../../shared/attachables'
import type { ProviderId } from '../../shared/core/agents'
import type { BrowserId, ChatId } from '../../shared/core/ids'
import type { ChatData, ChatMeta, ChatOptions, NewChatOptions, SessionData } from '../../shared/core/sessions'
import type { TranscriptItem } from '../../shared/core/transcript'
import { SessionAppItems, testingConfigOf } from '../../features/apps/main'
import { nodeGit, type PullRequestState } from '../../features/changes/main'
import {
  activeChat,
  autoChatName,
  chatEmpty,
  chatStarted,
  chatUnsentBranch,
  MAX_OPEN_CHATS,
  neighbourChat,
  isPlaceholderTitle,
  needsYou,
  nextSlot,
  openChats,
  sessionBlank,
  settleRefusal,
  shouldAutoSettle
} from '../../shared/chats'
import { signInFor } from '../../shared/core/http-sign-in'
import { AGENT_NAMES, EXACT_BRANCH, chatModel, chatPermission, fitOptions } from '../../features/agents/shared'
import { agentCatalogs, forkConversation, titleFromMessage } from '../../features/agents/main'
import { handoverFile, handoverMarkdown } from '../chats/handover'
import { appRepository, filesDir } from './briefing'
import { SessionProjectFiles } from '../../features/project-files/main'
import { SessionQuotes } from '../../features/quotes/main'
import { SessionPluginRefs } from '../../features/codex-plugins/main'
import { resolvedDefaults } from '../../features/agents/shared'
import { resolveProfile } from '../../shared/profiles'
import { SessionAgentArtifacts } from '../../features/agent-artifacts/main'
import { ensureFilesDir } from './files'
import { filesFolders } from './legacy-files-folder'
import { SessionCaptures, electronPngs } from '../../features/captures/main'
import {
  clearPartition,
  SessionBrowsers,
  WorkspaceBrowser,
  type ExtensionsOwner,
  type WorkspaceBrowserHost
} from '../../features/browsers/main'
import { defaultBrowserName } from '../../features/open-in/main'
import { SessionJobs } from '../jobs/session-jobs'
import { isMac } from '../platform'
import { FolderMarks } from '../platform/folder-marks'
import { checkedOut } from '../platform/git'
import { Chat, freezeChatProfile } from '../chats/chat'
import { writeContextFile } from './context'
import { SessionDownloads } from '../../features/downloads/main'
import { SessionUploads, electronImages } from '../../features/uploads/main'
import { detectTests, nodePlaywright, pickConfig, SessionTests } from '../../features/tests/main'
import type { ProjectTests } from '../../features/tests/shared'
import { SessionFindings } from '../../features/findings/main'
import { NotesSlice, notesFiles } from '../../features/notes/main'
import { applySettingsAction, getSettings, agentEnv, sessionSignIns, sessionVariableList } from '../settings'
import { findEnvironment } from '../../shared/core/environments'
import { reportError, track } from '../telemetry'
import { draftFilesDir, removeChat, saveChat, saveSession, sessionDataDir, type StoredChat, type StoredSession } from './store'
import { ToolImages } from './tool-images'
import { ResultStore } from '../../features/interactive-results/main'
import { nameBranch, runSetupScript, type SetupRun } from '../projects/worktrees'
import { Attachables } from './attachables'
import { chatHost } from './chat-host'
import type { SessionSlice } from './slice'
import type { SessionManager } from './manager'
import { errorMessage } from '../../shared/core/errors'
import type { MessageOrigin } from '../../shared/core/telemetry'

/** The words of a new chat's first message. */
const firstWords = (opts: ChatOptions) => opts.prompt?.trim() || undefined

/** A new chat's first message, once its folder exists. `origin`: who sent it and with what (`message_sent`, counted by the chat). */
export async function sendFirstMessage(chat: Pick<Chat, 'send'>, opts: ChatOptions, origin: MessageOrigin) {
  const prompt = firstWords(opts)
  if (prompt) await chat.send([{ text: prompt }], origin)
}

/** The sessions' Playwright config walks, one after the other (`Session.syncTests`): at launch every session asks. */
let detecting: Promise<void> = Promise.resolve()

/** "Login checks 2" for a branch of "Login checks" (the next number no chat of the session has). */
export function branchName(name: string, taken: string[]): string {
  const base = name.replace(/ \d+$/, '')
  let n = 2
  while (taken.includes(`${base} ${n}`)) n++
  return `${base} ${n}`
}

/** A new chat's meta: its agent from the options or the defaults, and a slot. */
export function newChatMeta(sessionId: string, slot: number, opts: ChatOptions): ChatMeta {
  const settings = getSettings()
  const provider = opts.provider ?? settings.defaultProvider
  const chatId = randomUUID() as ChatId
  const now = Date.now()
  // Never picked: the CLI's default once read, else empty until the first message (`Chat.resolveModel`).
  const defaults = resolvedDefaults(settings, provider, agentCatalogs())
  const model = opts.model?.trim() || defaults.model
  // Fitted to the model its connection runs for it (a cloud's alias).
  const runs = chatModel(settings, { provider, model })
  const { effort, fast } = fitOptions(agentCatalogs(), {
    provider,
    model: runs,
    effort: opts.effort?.trim() || defaults.effort,
    fast: opts.fast ?? !!defaults.fast
  })
  return {
    id: chatId,
    sessionId,
    name: autoChatName(slot, { prompt: firstWords(opts) }),
    autoName: true,
    slot,
    provider,
    ...chatPermission(agentCatalogs(), provider, runs, opts.permissionMode ?? settings.defaultPermissionMode),
    model,
    effort,
    fast: fast || undefined,
    status: 'idle',
    profile: resolveProfile(settings, opts.profile ?? settings.defaultProfile).id,
    createdAt: now,
    lastActiveAt: now
  }
}

/**
 * A session: one worktree (or project folder) with its environment, the artifacts, findings and
 * test batches captured there, and the chats that talk to its agents.
 */
export class Session {
  /** The open chats, by id (every session has at least one). */
  readonly chats = new Map<ChatId, Chat>()
  /** The project's setup script, while it runs in the worktree (at creation, or asked by the agent). The first message waits for it. */
  setup: Promise<SetupRun> | null = null
  /** The script `setup` is running. */
  private setupScript = ''
  /** What its agents write for the user in its artifacts folder, the user's comments on it, the chips that hand it back (features/agent-artifacts). */
  readonly agentArtifacts: SessionAgentArtifacts
  /** Its Attachables and which chat's next message carries each one (the ledger over `data.artifacts` and the chats' `attached`). */
  readonly attachables: Attachables
  /** Its browsers (`meta.browsers`): the workspace's browser tabs and who drives each (features/browsers). */
  readonly browsers: SessionBrowsers
  /** What its browsers download (features/downloads). */
  readonly downloads: SessionDownloads
  /** The element comments, screenshots, recordings and clips the user captures in its browsers (features/captures). */
  readonly captures: SessionCaptures
  /** The files, folders and texts the user gave its agents (features/uploads). */
  readonly uploads: SessionUploads
  /** The commands run in its folder with its variables; they stop with it (`../jobs`). */
  readonly jobs: SessionJobs
  /** What changed in its folder since a moment: a run, say. Kept in its data folder. */
  readonly marks: FolderMarks
  /** The project's Playwright tests in its folder: listing, batches, cases attached (features/tests). */
  readonly tests: SessionTests
  /** The checks and bugs its chats' agents recorded, and the exported report (features/findings). */
  readonly findings: SessionFindings
  /** Its notepad, which the agent never sees (features/notes): written notes keep it from being blank. */
  readonly notes: NotesSlice
  /** The apps' items its chats were handed (features/apps): kept as the app gave them, the app told once the session is on one. */
  readonly apps: SessionAppItems
  /** The files of its folder: the Files tab, the @ search, files attached as references, the user's comments on them (features/project-files). */
  readonly projectFiles: SessionProjectFiles
  /** Replies on passages of its chats (`quote`). */
  readonly quotes: SessionQuotes
  /** The Codex plugins tagged in its chats' messages (`plugin-ref`, features/codex-plugins). */
  readonly pluginRefs: SessionPluginRefs
  /** The images its chats' tools returned. */
  readonly toolImages: ToolImages
  /** The pages its chats' MCP servers shipped, and those calls' results. */
  readonly toolResults: ResultStore
  /** Its features' slices, in the order their hooks run (built before the chats load and before the load-time sweep). */
  private readonly slices: SessionSlice[]

  constructor(
    readonly data: StoredSession,
    private manager: SessionManager
  ) {
    this.findings = new SessionFindings({
      findings: data.findings,
      meta: data.meta,
      events: manager.events.findings,
      changed: () => this.touch(),
      save: () => this.save(),
      agentName: (provider) => AGENT_NAMES[provider],
      saveScreenshot: (id, jpeg) => {
        const dir = join(sessionDataDir(data.meta.id), 'findings')
        mkdirSync(dir, { recursive: true })
        writeFileSync(join(dir, `${id}.jpg`), jpeg)
        return `${id}.jpg`
      },
      readScreenshot: (name) => {
        try {
          return readFileSync(join(sessionDataDir(data.meta.id), 'findings', basename(name)))
        } catch {
          return undefined
        }
      }
    })
    this.toolImages = new ToolImages(sessionDataDir(data.meta.id))
    this.toolResults = new ResultStore(sessionDataDir(data.meta.id))
    // Sessions saved before `sent` was set on every message are repaired here.
    this.attachables = new Attachables(data, {
      deleted: (a) => this.attachableDeleted(a),
      forget: (id) => {
        for (const chat of this.chats.values()) chat.forgetArtifact(id)
      },
      changed: () => this.emitArtifacts(),
      filesDir: () => this.filesDir
    })
    this.downloads = new SessionDownloads({
      attachables: this.attachables.view('download'),
      source: (wc) => {
        const browser = this.browsers.list().find((b) => b.owns(wc))
        if (!browser) return undefined
        const tab = browser.tabsIfOpen?.byContents(wc)?.tab()
        return { browser: browser.id, byAgent: browser.agentActive, driver: browser.driver, page: tab && { url: tab.url, title: tab.title } }
      },
      listen: (partition, onWillDownload) => {
        const session = electronSession.fromPartition(partition)
        session.on('will-download', onWillDownload)
        return () => session.off('will-download', onWillDownload)
      },
      writeContextFile: (name, content) => writeContextFile(this.meta, name, content),
      draft: () => !!this.meta.draft
    })
    const { extensions } = manager.browsers
    const browserHost: WorkspaceBrowserHost = {
      session: this.meta,
      settings: () => getSettings(),
      httpCredentials: (url) => {
        const signIn = signInFor(sessionSignIns(this.meta.project, this.meta.environment?.id), url)
        return signIn?.usernameValue && signIn.passwordValue ? { username: signIn.usernameValue, password: signIn.passwordValue } : null
      },
      signInsKey: () => JSON.stringify(sessionSignIns(this.meta.project, this.meta.environment?.id)),
      watchDownloads: (partition) => this.downloads.watch(partition),
      views: manager.browsers.views,
      onScreen: (browser) => manager.browsers.onScreen(browser),
      stateChanged: (browser, state) => {
        // A recording names the chat it goes to when the user stops it without picking another.
        const recordingFor = this.captures.recordingFor(browser.id)
        if (state?.recording && recordingFor) state = { ...state, recording: { ...state.recording, chat: recordingFor } }
        manager.events.browsers.state({ sessionId: this.meta.id, browserId: browser.id, state })
      },
      comment: (browser, point) => manager.events.browsers.comment({ browserId: browser.id, point }),
      addImage: (browser, { srcURL, alt, frame }) => void this.captures.addClip(browser.id, { clip: 'image', srcURL, alt, frame }).catch(() => {}),
      addSelection: (browser, frame) => void this.captures.addClip(browser.id, { clip: 'selection', frame }).catch(() => {}),
      takeScreenshot: () => manager.events.system.command({ command: { type: 'take-screenshot' } }),
      defaultBrowserName,
      spellcheck: !isMac,
      ...(extensions && {
        extensions: (identity: string, owner: ExtensionsOwner) => extensions.forTabs(identity, owner),
        privateStore: (partition: string) => extensions.forPrivate(partition)
      })
    }
    this.browsers = new SessionBrowsers({
      meta: this.meta,
      chat: (id) => this.chats.get(id)?.browsers,
      settings: () => getSettings(),
      identityUsed: (id) => applySettingsAction({ type: 'identity.used', id }),
      opened: (by, kind) => track('browser_opened', { by, kind }),
      create: (meta) => new WorkspaceBrowser(meta, browserHost),
      closed: (id, partition, unwatch) => {
        this.captures.browserClosed(id)
        // The store's "Add to Chrome" it still asks about is refused: nobody will see the question now.
        extensions?.browserClosed(id)
        if (unwatch) this.downloads.unwatch(partition)
      },
      clearStorage: (partition) => void clearPartition(partition).catch(() => {}),
      changed: () => {
        this.save()
        manager.events.sessions.meta({ meta: this.meta })
      }
    })
    this.captures = new SessionCaptures({
      attachables: this.attachables.view('recording', 'annotation', 'screenshot', 'clip'),
      browser: (id) => this.browsers.get(id)?.captureSource(),
      chat: (id) => {
        const chat = this.chats.get(id)
        return chat && { slot: chat.meta.slot, running: chat.meta.status === 'running', hasBrowser: chat.hasBrowser }
      },
      giveBrowser: (browserId, chatId) => this.browsers.setDriver(browserId, chatId),
      clipAdded: (event) => manager.events.captures.clipAdded(event),
      clipFailed: (event) => manager.events.captures.clipFailed(event),
      focusWindow: () => manager.focusApp(),
      track,
      chatOnScreen: () => this.active.id,
      images: electronPngs,
      frame: (browserId, jpeg) => manager.events.captures.frame({ browserId, jpeg }),
      pointer: (browserId, at) => manager.events.captures.pointer({ browserId, at })
    })
    this.uploads = new SessionUploads({
      attachables: this.attachables.view('upload', 'upload-ref'),
      images: electronImages,
      settled: () => this.placing?.catch(() => {})
    })
    this.jobs = new SessionJobs({
      cwd: () => this.meta.cwd,
      environment: () => this.meta.environment?.id,
      environmentName: (id) => findEnvironment(getSettings().projects[this.meta.project], id)?.name,
      env: (environment) => agentEnv(this.meta.project, environment, this.meta.cwd),
      variables: (environment) => sessionVariableList(this.meta.project, environment, this.meta.cwd).map((v) => ({ name: v.key, set: !!v.value }))
    })
    this.marks = new FolderMarks({ cwd: () => this.meta.cwd, dir: join(sessionDataDir(data.meta.id), 'marks') })
    this.tests = new SessionTests({
      attachables: this.attachables.view('test-batch', 'test-cases'),
      cwd: () => this.meta.cwd,
      config: () => pickConfig(this.meta.tests, testingConfigOf(this.meta.project) ?? getSettings().projects[this.meta.project]?.testConfig),
      environment: () => this.meta.environment?.name,
      reporterDir: join(app.getPath('userData'), 'playwright'),
      runner: nodePlaywright(this.jobs)
    })
    this.notes = new NotesSlice({ written: () => notesFiles.written(this.meta.id) })
    this.projectFiles = new SessionProjectFiles({
      sessionId: data.meta.id,
      attachables: this.attachables.view('file-ref'),
      cwd: () => this.meta.cwd,
      appRepository: () => appRepository(this.meta),
      agentWorking: (except) => openChats(this.meta).some((c) => c.id !== except && c.status === 'running'),
      data,
      events: manager.events.projectFiles,
      unsavedDir: join(sessionDataDir(data.meta.id), 'unsaved'),
      draft: () => !!this.meta.draft,
      edited: () => {
        if (this.meta.filesEdited) return
        this.meta.filesEdited = true
        this.touch()
      },
      save: () => this.save()
    })
    this.quotes = new SessionQuotes({ attachables: this.attachables.view('quote') })
    this.pluginRefs = new SessionPluginRefs({ attachables: this.attachables.view('plugin-ref') })
    // Watches its artifacts folder from the start, so artifacts written while the app was closed show up.
    this.agentArtifacts = new SessionAgentArtifacts({
      sessionId: data.meta.id,
      data,
      cwd: () => this.meta.cwd,
      filesDir: () => this.filesDir,
      ensureFilesDir: () => ensureFilesDir(this.filesDir),
      unsavedDir: join(sessionDataDir(data.meta.id), 'unsaved-artifacts'),
      attachables: this.attachables.view('artifact-ref'),
      events: manager.events.agentArtifacts,
      save: () => this.save(),
      created: (kind) => track('artifact_created', { kind }),
      chatIds: () => this.meta.chats.map((c) => c.id)
    })
    this.apps = new SessionAppItems({
      attachables: this.attachables.view('app-item'),
      attachedIds: () => this.attachables.attachedIds(),
      session: () => ({ id: this.meta.id, title: this.meta.title, project: this.meta.project })
    })
    // The artifacts first: a message's chips are filled and the folder scanned before the other slices' hooks.
    // Captures give a sent clip's browser to the chat before the chat collects its notes (the browsers' "given" note).
    this.slices = [this.agentArtifacts, this.downloads, this.uploads, this.tests, this.jobs, this.notes, this.apps, this.projectFiles, this.captures]
    // Chats (closed ones too) that started before profile snapshots keep the profile they run with now, saved so
    // deleting that profile later does not change them.
    let frozen = false
    for (const chat of this.meta.chats) if (chatStarted(chat, data.chats[chat.id]) && freezeChatProfile(chat)) frozen = true
    if (frozen) this.save()
    for (const chat of openChats(this.meta)) {
      chat.counts = this.findings.counts(chat.id)
      this.chats.set(chat.id, this.openChat(chat, (data.chats[chat.id] ??= { items: [], attached: [] })))
    }
    this.browsers.load()
    for (const chat of this.chats.values()) this.browsers.adoptLegacy(chat.browsers)
    // What was taken off a message before the app quit, and never sent.
    this.attachables.sweepDetached()
    this.meta.appItems = this.apps.summary()
  }

  get meta() {
    return this.data.meta
  }

  /** The app's routines, for its agents' routine tools. */
  get routines() {
    return this.manager.routines
  }

  /** Deleted: whatever still finishes in the background (the setup script) leaves it alone. */
  disposed = false
  /** Stops the setup script when the session is deleted (its folder goes with it). */
  private setupAbort = new AbortController()
  /** Stops the title Claude is still writing when the session goes away. */
  private titleAbort = new AbortController()
  /** `SessionManager.reconfigure` is making it again elsewhere, or a draft is being created: no message may start it meanwhile. */
  placeChanging = false
  /** A draft's session being made (`SessionDrafts.place`): what is attached meanwhile waits for its folder. */
  placing?: Promise<void>

  /** Nothing happened in it yet (`sessionBlank`), notes included: `quickStart` reopens it, a launch deletes it. */
  blank(): boolean {
    return sessionBlank(this.data) && !this.slices.some((s) => s.blocksBlank?.())
  }

  /** Its own files inside the folder it works in: artifacts, captures, downloads, test batches. A draft's are staged outside it. */
  get filesDir(): string {
    if (this.meta.draft) return draftFilesDir(this.meta.id)
    this.settleFilesFolder()
    return filesDir(this.meta)
  }

  /**
   * Whether its files folder still has the old name (`legacyFiles`), from the launch's move in its folder
   * (`legacy-files-folder.ts`). Read before anything creates the folder: a folder missing at launch is moved (or
   * kept under the old name) only now, so an empty new folder never hides the files of the old one.
   */
  private settleFilesFolder() {
    const legacy = filesFolders(this.meta.cwd).legacy || undefined
    if (legacy === this.meta.legacyFiles) return
    if (legacy) this.meta.legacyFiles = legacy
    else delete this.meta.legacyFiles
    this.changed()
  }

  /** The chat shown with the session. */
  get active(): Chat {
    const chat = this.chats.get(activeChat(this.meta).id) ?? this.chats.values().next().value
    if (!chat) throw new Error('This session has no open chat.')
    return chat
  }

  /** Saves the session's file (meta, chats' meta, findings, artifacts) without telling the renderer. A draft has none. */
  save() {
    if (!this.meta.draft) saveSession(this.data)
  }

  /** Saves a chat's transcript and attachments. A draft's are in memory only. */
  saveChat(chatId: ChatId, chat: StoredChat) {
    if (!this.meta.draft) saveChat(this.meta.id, chatId, chat)
  }

  touch() {
    this.meta.updatedAt = Date.now()
    this.save()
    this.manager.events.sessions.meta({ meta: this.meta })
  }

  rename(title: string) {
    const trimmed = title.replace(/\s+/g, ' ').trim()
    if (!trimmed || trimmed === this.meta.title) return
    this.meta.title = trimmed
    this.touch()
  }

  /** Saves the session and shows it again without bumping `updatedAt` (settling is not a change to the work). */
  private changed() {
    this.save()
    this.manager.events.sessions.meta({ meta: this.meta })
  }

  /** The branch the Changes tab compares this session's changes with (`SessionMeta.targetBranch`). */
  setTargetBranch(branch: string) {
    if (branch === this.meta.targetBranch) return
    this.meta.targetBranch = branch
    this.changed()
  }

  /**
   * A chat was sent a message, stopped or asked the user something (`ChatSessionHost.activity`): `activityAt` moves.
   * A message also brings a settled session back. Saved by the chat's touch that follows.
   */
  activity(what: 'sent' | 'stopped' | 'asked') {
    this.meta.activityAt = Date.now()
    if (what === 'sent') this.meta.settledAt = undefined
  }

  /**
   * Settles the session (out of the sidebar's list; nothing is removed) or brings it back. Refused while an agent works,
   * the session needs the user or a queue holds messages (`settleRefusal`). Brought back by hand while the 14-day rule
   * would settle it again, it counts as activity. (A pull request settles it only as it closes: `pullRequestSeen`.)
   */
  setSettled(settled: boolean) {
    if (settled === !!this.meta.settledAt) return
    if (settled) {
      const refusal = settleRefusal(this.meta)
      if (refusal) throw new Error(refusal)
      this.meta.settledAt = Date.now()
    } else {
      this.meta.settledAt = undefined
      if (shouldAutoSettle(this.meta, Date.now())) this.meta.activityAt = Date.now()
    }
    this.changed()
  }

  /**
   * The branch's pull request as main just read it (a turn's end, the header's poll, a merge): kept as
   * `SessionMeta.pullRequest`; undefined (cannot be known now) keeps the last one seen. When a pull request this
   * session saw open is now merged or closed, the session settles at that moment, unless it needs the user (it stays,
   * and the moment has passed). An agent at work or a queue holding messages only puts it off: the state stays open,
   * and the next read (that turn's end) settles it. A pull request first seen merged or closed (an old one on a reused
   * branch name) never settles the session, and once the change is seen, Unsettle and new messages stay.
   * Only for a separate copy: the project folder's branch is the user's working copy, not the session's.
   */
  pullRequestSeen(state: PullRequestState | null | undefined) {
    if (!this.meta.worktree || this.disposed || state === undefined) return
    const next = state ?? undefined
    if (next === this.meta.pullRequest) return
    if (this.meta.pullRequest === 'open' && next && next !== 'open' && !this.meta.settledAt) {
      const refusal = settleRefusal(this.meta)
      if (refusal && !needsYou(this.meta)) return
      if (!refusal) this.meta.settledAt = Date.now()
    }
    this.meta.pullRequest = next
    this.changed()
  }

  /** Marks the session read (every chat) or unread (its active chat). */
  setUnread(unread: boolean) {
    if (unread) this.active.setUnread(true)
    else for (const chat of this.chats.values()) chat.setUnread(false)
  }

  /** The session's state for the renderer, with each open chat's and each browser's. */
  state(): SessionData {
    const chats: Record<ChatId, ChatData> = {}
    for (const [id, chat] of this.chats) chats[id] = chat.state()
    const browsers: Record<BrowserId, ReturnType<WorkspaceBrowser['state']>> = {}
    for (const browser of this.browsers.list()) browsers[browser.id] = browser.state()
    return {
      browsers,
      meta: this.meta,
      findings: this.data.findings,
      artifacts: this.attachables.list,
      agentArtifacts: this.data.agentArtifacts,
      comments: this.data.comments,
      fileComments: this.data.fileComments,
      chats
    }
  }

  // ---- first message -------------------------------------------------------

  /**
   * A session still called "New session" (or "New app") is named after its first message at once (its words, cut), then a 3–4 word
   * title from the agent of the chat that sent it (`provider`, else another usable one) replaces that name when it
   * comes, unless the session was renamed meanwhile.
   */
  adoptTitle(text: string, provider: ProviderId) {
    if (!isPlaceholderTitle(this.meta.title)) return
    const words = text.replace(/\s+/g, ' ').trim()
    if (!words) return
    const fallback = words.slice(0, 48)
    this.meta.title = fallback
    void titleFromMessage(words, { provider, signal: this.titleAbort.signal }).then((title) => {
      if (!title || this.disposed || this.meta.title !== fallback) return
      this.meta.title = title
      this.changed()
    })
  }

  /** A chat's message is about to go out with `artifacts`: each slice's `beforeSend` (the agent artifacts' chips and the project files take their open comments). */
  beforeSend(chatId: ChatId, artifacts: Attachable[]) {
    this.syncCheckedOut()
    this.eachSlice('beforeSend', (slice) => slice.beforeSend?.(chatId, artifacts))
  }

  /**
   * The Catch-up notes for a chat's message going out: what a run is told (its session's first chat, once), then the
   * slices' (the renames inside artifact folders).
   */
  sliceNotes(chatId: ChatId): string {
    const notes: string[] = []
    const run = this.meta.routine && this.meta.chats[0]?.id === chatId ? this.routines.note(this.meta.id) : undefined
    if (run) notes.push(run)
    this.eachSlice('note', (slice) => {
      const note = slice.note?.(chatId)
      if (note) notes.push(note)
    })
    return notes.join('\n\n')
  }

  /** A chat's turn ended: each slice's `turnEnded` (the agent artifacts' folder is scanned again first), and the pull request is read again. */
  turnEnded(chatId: ChatId) {
    this.syncCheckedOut()
    this.eachSlice('turnEnded', (slice) => slice.turnEnded?.(chatId))
    void this.readPullRequest()
    this.checkTests()
  }

  /** The pull request read running (one at a time), and whether another was asked for meanwhile. */
  private pullRequestRead?: Promise<void>
  private pullRequestReadAgain = false

  /**
   * Reads the state alone of the branch's pull request (`gh pr view --json state`, no polling) for `pullRequestSeen`:
   * at each turn's end and after a merge from the header. Asked for while one runs, it runs once more after it, so a
   * merge that lands mid-read is still seen. Only for a separate copy.
   */
  readPullRequest(): Promise<void> {
    if (!this.meta.worktree || this.disposed) return Promise.resolve()
    if (this.pullRequestRead) {
      this.pullRequestReadAgain = true
      return this.pullRequestRead
    }
    const read = async () => {
      do {
        this.pullRequestReadAgain = false
        this.pullRequestSeen(await nodeGit.pullRequestState(this.meta.cwd).catch(() => undefined))
      } while (this.pullRequestReadAgain && !this.disposed)
    }
    this.pullRequestRead = read().finally(() => {
      this.pullRequestRead = undefined
    })
    return this.pullRequestRead
  }

  /** Runs one hook on every slice: a slice that throws is logged and the others still run (a turn always ends). */
  private eachSlice(hook: keyof SessionSlice, run: (slice: SessionSlice) => void) {
    for (const slice of this.slices) {
      try {
        run(slice)
      } catch (err) {
        console.error(`Session ${this.meta.id}: a slice's ${hook} failed:`, err)
        reportError(err)
      }
    }
  }

  /** A draft is its session now, in its folder (`SessionDrafts.place`): each slice's `placed`. */
  placed() {
    this.eachSlice('placed', (slice) => slice.placed?.())
  }

  /** What the first message waits for: the branch named after the session, the setup script. */
  async beforeFirstSend() {
    await this.nameBranch()
    await this.setup
  }

  // ---- chats ---------------------------------------------------------------

  /** A `Chat` for one of its chats, reaching the session and the app through its `ChatHost` (chat-host.ts). */
  private openChat(meta: ChatMeta, stored: StoredChat): Chat {
    return new Chat(meta, stored, chatHost(this, this.manager, meta))
  }

  /** Opens a chat in the session: fresh browser, shared worktree; it becomes the active one. */
  createChat(opts: ChatOptions): Chat {
    if (openChats(this.meta).length >= MAX_OPEN_CHATS) throw new Error('Close a chat to open another.')
    const chat = this.addChat(newChatMeta(this.meta.id, nextSlot(this.meta.chats), opts), { items: [], attached: [] })
    // Errors end up in the transcript as a notice.
    // A chat made in main has no first message today (the tabs' + gives none); one would be a person's.
    void sendFirstMessage(chat, opts, { by: 'user' }).catch((err: unknown) => chat.notice('error', errorMessage(err)))
    return chat
  }

  /** Puts a new chat in the session, open and active. */
  private addChat(meta: ChatMeta, stored: StoredChat): Chat {
    this.meta.chats.push(meta)
    this.data.chats[meta.id] = stored
    const chat = this.openChat(meta, stored)
    this.chats.set(meta.id, chat)
    this.manager.register(chat)
    chat.save()
    this.briefingsChanged(chat.id)
    this.setActiveChat(chat)
    this.touch()
    return chat
  }

  /**
   * "New chat from here" and Edit: a new chat tab holding `source`'s conversation up to `itemId` (`after` keeps the
   * item, `before` leaves it out), on the same agent, model, permissions and profile, not its queue, draft or browser.
   * The files stay as they are (every chat works in the same folder); its first message says so. The agent gets the
   * conversation as its own copy where it can (`EXACT_BRANCH`, from the kept turn's `agentRef`), else as a file of
   * the context folder (the hand-over). Its own copy comes with what the source's agent started with: what that one was
   * told since may be after the cut, or before it and no longer true, so those sections are told again.
   */
  async branchChat(source: Chat, itemId: string, where: 'after' | 'before'): Promise<Chat> {
    if (openChats(this.meta).length >= MAX_OPEN_CHATS) throw new Error('Close a chat to open another.')
    const at = source.items.findIndex((i) => i.id === itemId)
    if (at === -1) throw new Error('That message is no longer in this chat.')
    const kept: TranscriptItem[] = structuredClone(source.items.slice(0, where === 'after' ? at + 1 : at))
    const { meta: from } = source
    let knowledge: StoredChat['knowledge']
    const meta = newChatMeta(this.meta.id, nextSlot(this.meta.chats), {
      provider: from.provider,
      permissionMode: from.chosenPermission ?? from.permissionMode,
      model: from.model,
      effort: from.effort,
      // Unset is off here, not the agent's default.
      fast: !!from.fast,
      profile: from.profile
    })
    if (from.profileSnapshot) meta.profileSnapshot = structuredClone(from.profileSnapshot)
    meta.name = branchName(from.name, this.meta.chats.map((c) => c.name))
    meta.autoName = false
    // Edit on the first message copies nothing: still a branch, so closing it unsent deletes it (`chatUnsentBranch`).
    meta.branch = { from: from.id, fromName: from.name, items: 0 }
    if (kept.length) {
      const last = kept.at(-1)
      const ref = last?.kind === 'turn-end' ? last.agentRef : undefined
      // The copied refs name the source's conversation: a later branch from them takes the hand-over.
      for (const item of kept) if (item.kind === 'turn-end') delete item.agentRef
      const conversation = EXACT_BRANCH[from.provider] && ref && from.providerSessionId
      const copy = conversation
        ? await forkConversation(from.provider, { conversation, upTo: ref, cwd: this.meta.cwd }).catch((err: unknown) => {
            reportError(err)
            return undefined
          })
        : undefined
      if (openChats(this.meta).length >= MAX_OPEN_CHATS) throw new Error('Close a chat to open another.')
      meta.slot = nextSlot(this.meta.chats)
      if (copy) {
        meta.providerSessionId = copy
        meta.contextUsage = from.contextUsage
        const had = source.data.knowledge
        // Its start unknown (a chat from before): it is told its whole briefing.
        if (had && had.start !== null) knowledge = { known: had.start ?? had.known, ...(had.told && { unsure: had.told }) }
        meta.branch = { from: from.id, fromName: from.name, items: kept.length, note: { kind: 'exact' } }
      } else {
        const file = handoverFile(meta.slot)
        writeContextFile(this.meta, file, handoverMarkdown(kept, from.name))
        meta.branch = { from: from.id, fromName: from.name, items: kept.length, note: { kind: 'handover', file } }
      }
    }
    return this.addChat(meta, { items: kept, attached: [], ...(knowledge && { knowledge }) })
  }

  /**
   * The chat tabs' +: the open chat nothing was said in yet (`chatEmpty`) if there is one, shown as it is (its own
   * agent, model and profile, still editable in its composer), else a new one on `opts`. `created` says which.
   */
  newChat({ captures, ...opts }: NewChatOptions): { chat: Chat; created: boolean } {
    const empty = [...this.chats.values()].find((c) => chatEmpty(c.meta, c.data))
    if (empty) this.activateChat(empty)
    const chat = empty ?? this.createChat(opts)
    if (captures?.length) this.adoptCaptures(chat, captures)
    return { chat, created: !empty }
  }

  /**
   * Closes a chat: agent, browser and downloads go; its conversation, browser data and slot are kept. A chat
   * nothing was said in (`chatEmpty`, and no `draft` in its composer, which only the renderer knows) is deleted
   * instead, so empty chats never pile up under Closed chats; so is a branch nothing was sent in yet
   * (`chatUnsentBranch`), draft or not: an Edit closed unsent is cancelled. `deleted` says which, so the renderer
   * drops the draft exactly when the chat is gone.
   */
  async closeChat(chat: Chat, draft: boolean): Promise<{ deleted: boolean }> {
    if (chat.meta.status === 'running') throw new Error('Stop the agent before closing this chat.')
    if (openChats(this.meta).length <= 1) throw new Error('The last chat of a session cannot be closed. Delete the session instead.')
    if ((!draft && chatEmpty(chat.meta, chat.data)) || chatUnsentBranch(chat.meta, chat.data)) {
      await this.deleteChat(chat.id)
      return { deleted: true }
    }
    this.retire(chat)
    chat.meta.closedAt = Date.now()
    this.briefingsChanged()
    this.touch()
    return { deleted: false }
  }

  /** Opens a closed chat again: its conversation, and a browser on its kept partition. */
  reopenChat(chatId: ChatId): Chat {
    const meta = this.meta.chats.find((c) => c.id === chatId)
    if (!meta) throw new Error('That chat no longer exists.')
    const open = this.chats.get(chatId)
    if (open) return open
    if (openChats(this.meta).length >= MAX_OPEN_CHATS) throw new Error('Close a chat to open another.')
    delete meta.closedAt
    const stored = (this.data.chats[chatId] ??= { items: [], attached: [] })
    const chat = this.openChat(meta, stored)
    this.chats.set(chatId, chat)
    this.manager.register(chat)
    this.browsers.adoptLegacy(chat.browsers)
    // Its own briefing is written when its agent starts; the others' now name it.
    this.briefingsChanged()
    this.setActiveChat(chat)
    this.touch()
    return chat
  }

  /** Removes a chat for good: conversation, browser data, slot. Findings and artifacts stay. */
  async deleteChat(chatId: ChatId) {
    const meta = this.meta.chats.find((c) => c.id === chatId)
    if (!meta) return
    const open = this.chats.get(chatId)
    if (open) {
      if (open.meta.status === 'running') throw new Error('Stop the agent before deleting this chat.')
      if (openChats(this.meta).length <= 1) throw new Error('The last chat of a session cannot be deleted. Delete the session instead.')
      this.retire(open)
    }
    this.meta.chats.splice(this.meta.chats.indexOf(meta), 1)
    delete this.data.chats[chatId]
    removeChat(this.meta.id, chatId)
    this.toolImages.sweep(Object.values(this.data.chats).map((chat) => chat.items))
    this.toolResults.sweep(Object.values(this.data.chats).flatMap((chat) => chat.items.flatMap((item) => (item.kind === 'tool' && item.page ? [item.id] : []))))
    // Its hand-over file, not yet read: a later chat on the same slot would find it.
    if (meta.branch?.note?.kind === 'handover') writeContextFile(this.meta, meta.branch.note.file, null)
    this.briefingsChanged()
    this.touch()
    // The one-message items attached to it (uploads, refs) are attached to no chat now.
    this.attachables.sweepDetached()
    this.emitArtifacts()
    if (meta.browserPartition) await clearPartition(meta.browserPartition).catch(() => {})
  }

  /** Takes an open chat out of service; the neighbouring tab takes its place on screen. */
  private retire(chat: Chat) {
    const next = this.active === chat ? neighbourChat(this.meta, chat.id, 1) : undefined
    chat.browsers.release()
    chat.dispose()
    this.chats.delete(chat.id)
    this.manager.unregister(chat.id)
    this.eachSlice('chatClosed', (slice) => slice.chatClosed?.(chat.id))
    if (next && next.id !== chat.id) {
      const neighbour = this.chats.get(next.id)
      if (neighbour) this.setActiveChat(neighbour)
    }
  }

  /** Shows this chat of the session; saved without bumping the session. */
  activateChat(chat: Chat) {
    if (this.active !== chat) {
      this.setActiveChat(chat)
      this.save()
      this.manager.events.sessions.meta({ meta: this.meta })
    } else this.manager.showChat(chat)
  }

  private setActiveChat(chat: Chat) {
    this.meta.activeChat = chat.id
    chat.meta.lastActiveAt = Date.now()
    this.manager.showChat(chat)
  }

  /**
   * Something a briefing may show changed (the session's chats, its folder, the settings): the open chats' Context tabs
   * read again. Each chat compares what its agent knows with its briefing at its next message (`Chat.news`).
   */
  briefingsChanged(except?: ChatId) {
    for (const chat of this.chats.values()) if (chat.id !== except) chat.contextChanged()
  }

  /** The user edited the URL of its environment: it works there from now on. Open browser tabs stay where they are. */
  followUrl(url: string | undefined) {
    if (url) this.meta.startUrl = url
    else delete this.meta.startUrl
    this.browsers.syncSignIns()
    this.changed()
  }

  // ---- worktree ------------------------------------------------------------

  /**
   * Puts what the separate copy has checked out, read from HEAD now (no git run), in `worktree.checkedOut`, unset when
   * it is the session's own branch: at each turn's end, before each message and after each Changes status read. Never
   * from what a status read saw: a slow one would bring back a branch left since. Saved and shown only when it moved,
   * without bumping the session. Nothing while its branch is being renamed (it is read again once the rename lands).
   * In the project folder only the briefings are told: its branch is the user's, not the session's.
   */
  syncCheckedOut() {
    if (this.renaming) return
    const head = checkedOut(this.meta.cwd)
    const moved = head !== this.head
    if (moved) this.briefingsChanged()
    // Another branch may have another Playwright config (or none), in a separate copy as in the project folder. The
    // first read is no move, but a session not looked at yet this launch looks now (before its first message).
    if (moved && this.headRead) this.checkTests()
    else this.lookForTestsOnce()
    this.headRead = true
    this.head = head
    const worktree = this.meta.worktree
    if (!worktree || !head) return
    const next = head === worktree.branch ? undefined : head
    if (next === worktree.checkedOut) return
    if (next) worktree.checkedOut = next
    else delete worktree.checkedOut
    this.changed()
  }

  // ---- tests ---------------------------------------------------------------

  /**
   * Looks for Playwright configs in the session's own folder again (`SessionMeta.tests`): the first time it is shown
   * or sent to this launch (`SessionManager.activate`, `syncCheckedOut`), at each turn's end, when the branch checked
   * out moves. Saved and shown only when they changed, without bumping the
   * session; open chats then hear of it with the next message (their "# Automated tests" names the config). One
   * folder walk at a time across sessions; a session asking again before its walk started shares it.
   */
  syncTests(): Promise<void> {
    if (this.meta.draft) return Promise.resolve()
    this.testsLooked = true
    if (this.testsQueued) return this.testsQueued
    const run = async () => {
      this.testsQueued = undefined
      if (this.disposed) return
      const tests = await detectTests(this.meta.cwd)
      if (this.disposed || JSON.stringify(tests) === JSON.stringify(this.meta.tests)) return
      if (tests) this.meta.tests = tests
      else delete this.meta.tests
      this.changed()
      this.briefingsChanged()
    }
    const done = detecting.then(run)
    this.testsQueued = done
    detecting = done.catch(() => {})
    return done
  }

  /** `checkTests` unless it ran (or was seeded) since launch. */
  lookForTestsOnce() {
    if (!this.testsLooked) this.checkTests()
  }

  /** `syncTests` in the background: a failure is reported, never an unhandled rejection. */
  checkTests() {
    this.syncTests().catch(reportError)
  }

  /**
   * The configs a new session's folder had when it was made (a draft placed, `SessionManager.create`), looked for
   * before its first message so its briefing and tabs have them at once: set without telling, the caller saves and
   * shows the session.
   */
  seedTests(tests: ProjectTests | undefined) {
    this.testsLooked = true
    if (tests) this.meta.tests = tests
    else delete this.meta.tests
  }

  /** `syncTests` ran (or was seeded) since launch. */
  private testsLooked = false
  /** This session's walk waiting in the queue, not started yet. */
  private testsQueued?: Promise<void>
  /** HEAD was read once already: a different one next is a checkout. */
  private headRead = false

  /** What the folder had checked out when last looked at. */
  private head?: string

  /** The generated branch's rename is running: HEAD may already have the new name, `worktree.branch` not yet. */
  private renaming = false

  /** Renames a generated branch after the session title, before the agent first runs. */
  private async nameBranch() {
    const worktree = this.meta.worktree
    if (!worktree?.autoNamed) return
    // Never a branch that was there before the session (it is never autoNamed either).
    if (worktree.existing) {
      delete worktree.autoNamed
      return this.touch()
    }
    worktree.autoNamed = false
    if (!getSettings().renameBranches) return this.touch()
    this.renaming = true
    try {
      const branch = await nameBranch(this.meta.cwd, this.meta.project, worktree, this.meta.title)
      if (branch) worktree.branch = branch
    } catch (err) {
      console.warn('Could not rename the branch:', err instanceof Error ? err.message : err)
    } finally {
      this.renaming = false
    }
    this.syncCheckedOut()
    this.touch()
  }

  /** Runs the project's setup script in the worktree; with `chat`, its output shows there (at creation). */
  runSetup(script: string, chat?: Chat): Promise<SetupRun> {
    const item: TranscriptItem = {
      id: randomUUID(),
      kind: 'tool',
      name: 'Setup script',
      input: { command: script },
      status: 'running',
      ts: Date.now()
    }
    chat?.upsert(item)
    this.setupScript = script
    const run = runSetupScript(script, this.meta.project, this.meta.cwd, this.meta.environment?.id, this.setupAbort.signal).then(({ ok, output }): SetupRun => {
      // Deleted meanwhile (a blank session recreated elsewhere): its transcript file is gone, keep it so.
      if (this.disposed) return { script, ok, output }
      chat?.upsert({ ...item, status: ok ? 'done' : 'error', output })
      if (!ok) chat?.notice('error', 'The setup script failed. The agent can still run; its output is on the Setup script call in this turn.')
      if (this.setup === run) this.setup = null
      return { script, ok, output }
    })
    this.setup = run
    return run
  }

  /**
   * The agent's `run_setup_script`: runs the saved script in this session's worktree exactly as a new
   * session does, or waits for the run in progress. Resolves with `running` when `timeoutMs` ends first.
   */
  async runSetupForAgent(
    timeoutMs: number,
    signal: AbortSignal,
    beforeStart?: (script: string) => Promise<void>
  ): Promise<SetupRun | { script: string; running: true }> {
    if (!this.meta.worktree) {
      throw new Error(
        'This session works in the project folder itself, not in a separate copy, and the setup script never runs there. Run the commands yourself in the shell instead if they are needed.'
      )
    }
    const saved = getSettings().projects[this.meta.project]?.setupScript?.trim()
    // A new run asks first (beforeStart throws to refuse it) and runs the script it showed; waiting on the run in progress does not.
    if (!this.setup && saved) await beforeStart?.(saved)
    const run = this.setup ?? (saved ? this.runSetup(saved) : undefined)
    if (!run) throw new Error('No setup script is saved yet: write one with set_setup_script first.')
    let timer: NodeJS.Timeout | undefined
    let onAbort = () => {}
    const result = await Promise.race([
      run,
      new Promise<null>((resolve) => {
        timer = setTimeout(() => resolve(null), timeoutMs)
        onAbort = () => resolve(null)
        signal.addEventListener('abort', onAbort, { once: true })
      })
    ])
    clearTimeout(timer)
    signal.removeEventListener('abort', onAbort)
    return result ?? { script: this.setupScript, running: true }
  }

  // ---- artifacts -----------------------------------------------------------

  /** Saves the artifacts and each chat's attachments, and sends the open chats' to the renderer (the ledger's `changed`). */
  private emitArtifacts() {
    const items = this.apps.summary()
    const itemsChanged = JSON.stringify(items) !== JSON.stringify(this.meta.appItems)
    this.meta.appItems = items
    this.save()
    if (itemsChanged) this.manager.events.sessions.meta({ meta: this.meta })
    for (const [id, chat] of Object.entries(this.data.chats) as [ChatId, StoredChat][]) this.saveChat(id, chat)
    const attached: Record<ChatId, string[]> = {}
    for (const [id, chat] of this.chats) attached[id] = chat.attached
    this.manager.events.attachables.changed({ sessionId: this.meta.id, artifacts: this.attachables.list, attached })
  }

  /** Captures saved for a new chat ("New chat"): attached to its next message, and captured in it when nothing was yet. */
  private adoptCaptures(chat: Chat, ids: string[]) {
    const found = ids.flatMap((id) => this.attachables.find(id) ?? [])
    if (!found.length) return
    for (const artifact of found) {
      if (recordsChat(artifact)) artifact.capturedIn ??= chat.id
      this.attachables.attach(chat.id, artifact.id, true)
    }
    this.emitArtifacts()
  }

  /**
   * An attachable left the ledger (`Attachables.delete`, before it leaves the drafts and its folder goes): each slice's
   * `deleted` (downloads: a running one is cancelled; uploads: a folder's unsent refs go; tests: a running batch stops).
   */
  private attachableDeleted(artifact: Attachable) {
    this.eachSlice('deleted', (slice) => slice.deleted?.(artifact))
  }

  /** The apps' items in the message being written in `from`, which this session replaces: same ids, so the draft's pills keep them. */
  takeAppItems(from: Session) {
    this.apps.take(this.active.id, from.apps.attachedTo(from.active.id))
  }

  dispose() {
    this.disposed = true
    this.setupAbort.abort()
    this.titleAbort.abort()
    for (const chat of this.chats.values()) chat.dispose()
    this.browsers.dispose()
    this.marks.dispose()
    this.eachSlice('dispose', (slice) => slice.dispose?.())
  }
}
