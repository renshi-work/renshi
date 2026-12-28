import { createHash, randomUUID } from 'node:crypto'
import { join } from 'node:path'
import type { AgentCommand, AgentQuestion, BackgroundTask, ContextUsage, PermissionMode, ProviderId, ToolImage, ToolPage, TurnUsage } from '../../shared/core/agents'
import type { ChatData, ChatMeta, ChatOptionsPatch, SessionMeta } from '../../shared/core/sessions'
import type { ContextChange, SessionContext } from '../../shared/core/context'
import type { ChatId } from '../../shared/core/ids'
import type { MessageFrom, MessagePart, PermissionRequest, QueuedMessage, TranscriptItem } from '../../shared/core/transcript'
import { chatTelemetry, type MessageOrigin } from '../../shared/core/telemetry'
import type { CausedBy, TrackArgs } from '../../shared/core/telemetry-events'
import { autoChatName, chatStarted } from '../../shared/chats'
import { VARIABLE_NAME, resolveVariable, scopeChoiceLabel, scopeEnvironmentId, type VariableAt } from '../../shared/variables'
import { AGENT_NAMES, COMMAND_PREFIX, MODELS_FROM_CHATS, activeConnection, agentSwitch, chatModel, chatPermission, fitOptions, launchOptions, modelKnown, plainSkillNames, resolvedDefaults, toolImagePlace, toolKind } from '../../features/agents/shared'
import { chatProfile, hasAppTools, isNoProfile, profileTelemetry, withLegacyTools } from '../../shared/profiles'
import { hasInlineAttachments, messageWords } from '../../shared/core/messages'
import { isUnknownPart } from '../../shared/core/newer'
import { attachableKey, attachableTitle } from '../../shared/attachables'
import * as outgoing from './outgoing'
import { fromReported, listCommands } from './commands'
import { freshenChatgptSkills, sessionSkills } from '../sessions/skills'
import { sessionContext, writeChatBriefing, writeSharedContext, writeVariables } from '../sessions/context'
import { ASK_TOOLS, agentCatalogs, awaitCatalog, refreshCatalog, causeFromWords, plusUsage, type ReportedCommand, type ReportedServer, type Runner, type RunnerHost, type ToolResult, type TurnErrorCause } from '../../features/agents/main'
import { agentFileServers, builtInTestsReason, ChatApps } from '../../features/apps/main'
import { savedConnectors } from '../../features/apps/shared'
import { ChatMcpServers } from '../../features/mcp-servers/main'
import { ChatResults } from '../../features/interactive-results/main'
import { appRepository, briefingOf, contextDir, skillsPluginDir } from '../sessions/briefing'
import { briefingChanges, briefingText, changesNote, factsOf, withChanges, withoutSecrets, type Briefing, type BriefingChange, type SectionId } from '../sessions/briefing-changes'
import { summarize } from '../../features/findings/main'
import { ChatBrowsers, extensionAsksOf } from '../../features/browsers/main'
import { agentEnv, getSettings, sessionVariableList, sessionVariables } from '../settings'
import type { ChatConnectors, ChatHost, ChatKnowledge, StoredChat } from './host'
import { skillTelemetry } from '../../shared/telemetry'
import { appLog, track } from '../telemetry'
import { queuedIds } from '../sessions/attachables'
import type { JobAsk } from '../jobs/session-jobs'
import { errorMessage } from '../../shared/core/errors'
import { NO_PROJECT_NAME, isNoProject } from '../../shared/core/no-project'
import { getProject } from '../projects/projects'
import type { TracedTurn } from '../../features/tracing/main'

type ToolItem = Extract<TranscriptItem, { kind: 'tool' }>


/** Whether the agent's process reports the commands it can run (Codex runs one `codex exec` per turn and reports none). */
const REPORTS_COMMANDS: Record<ProviderId, boolean> = { claude: true, codex: false, copilot: true, deepseek: true }

/**
 * What an agent still has of its briefing once its conversation is compacted: the system prompt of its process as it is
 * now, the one its conversation started with (a resumed Copilot is not known to read the new one), or nothing for sure,
 * as it was the first message and only the last ones are kept.
 */
const COMPACTION_KEEPS: Record<ProviderId, 'prompt' | 'start' | 'nothing'> = { claude: 'prompt', copilot: 'start', codex: 'nothing', deepseek: 'nothing' }

/** The sections that say what an agent's process loads at its start: a change there starts a new one (it resumes the conversation). */
const LOADED: ReadonlySet<SectionId> = new Set(['tools', 'skills', 'appRepository'])

/** A message that calls a command or a skill ("/renshi:login fr"): the CLI only sees it at the very start. */
const COMMAND = /^\/([\w:.-]+)(?=\s|$)/

/**
 * Commands the agent's CLI runs itself: its model never reads the message, so nothing is told with one. One too many
 * here only tells it a message later; one missing loses what it was to be told.
 */
const OWN_COMMANDS = new Set(
  'clear compact config context cost doctor effort extra-usage fast heapdump help hooks mcp memory model permissions plugin release-notes reload-plugins rename status todos usage'.split(' ')
)

/** Bursts of changes (a settings save, a turn's end) are one `context` event. */
const CONTEXT_EVENT_MS = 100

/** What the agent would be told now, and whether it takes a new process. */
interface BriefingNews {
  now: Briefing
  /** The connectors `now` names: those the next message's process has. */
  connectors: ChatConnectors
  /** Counted from what the agent knows; none before its conversation starts. */
  changes: BriefingChange[]
  restart: boolean
}

/** A briefing of which the agent has nothing left. */
const NOTHING: Briefing = { sections: [] }

/**
 * A turn on the agent's default model whose list could not be read: the window shows the CLI's words, the app log only
 * that it failed (an agent's message may hold an account or a key: `features/agents/main/catalog/CLAUDE.md`).
 */
class ModelsUnread extends Error {
  readonly logged: string
  constructor(provider: ProviderId, words?: string) {
    const failed = `Could not read ${AGENT_NAMES[provider]}’s models`
    super(words ? `${failed}: ${words}` : `${failed}.`)
    this.logged = `${failed}.`
  }
}

const union = (a: SectionId[] = [], b: SectionId[]): SectionId[] => [...new Set([...a, ...b])]

const variableIn = (briefing: Briefing, key: string) => factsOf(briefing, 'variables')?.variables.find((v) => v.key === key)

/** Whether the change of variable `key` from `known` says it has a new value: another value of a secret changes no fact. */
function tellsValue(known: Briefing, now: Briefing, key: string): boolean {
  const was = variableIn(known, key)
  const is = variableIn(now, key)
  return !!is && (!was || was.secret !== is.secret || was.value !== is.value || !!was.empty !== !!is.empty)
}

/** `known`, its variables `keys` as they are `now`: their changes are told another way. */
function sameVariables(known: Briefing, now: Briefing, keys: string[]): Briefing {
  const facts = factsOf(known, 'variables')
  if (!facts || !keys.length) return known
  const others = facts.variables.filter((v) => !keys.includes(v.key))
  const variables = [...others, ...keys.flatMap((key) => variableIn(now, key) ?? [])]
  return { sections: known.sections.map((s) => (s.id === 'variables' ? { ...s, facts: { ...facts, variables } } : s)) }
}

/**
 * The `keys` of which the agent only needs the name: secrets, once it knows the rules for them. Of another variable it
 * reads the value too.
 */
function saidByName(known: Briefing, now: Briefing, keys: string[]): string[] {
  if (factsOf(now, 'variables')?.rules.secret && !factsOf(known, 'variables')?.rules.secret) return []
  return keys.filter((key) => variableIn(now, key)?.secret)
}

/**
 * Copies the chat's profile into it (at its first message, or on load for a chat that started before snapshots):
 * editing or deleting the profile in Settings no longer reaches it. Returns whether it changed the meta.
 */
export function freezeChatProfile(meta: ChatMeta): boolean {
  if (meta.profileSnapshot) return false
  const profile = chatProfile(getSettings(), meta)
  meta.profile = profile.id
  // With the `tools` older versions read (`withLegacyTools`).
  meta.profileSnapshot = structuredClone(withLegacyTools(profile))
  return true
}

type Decision = 'allow' | 'always' | 'deny'

/** How the user answered what the agent waits on: a permission decision, or a question's answers. */
type AskResponse = Decision | { answers: string[][] }

interface PendingPermission {
  request: PermissionRequest
  resolve: (response: AskResponse) => void
}

/** What the user's answer to `request` is for: leave to use a tool, or the agent's questions (an app's keys too). */
export const waitingFor = (request: PermissionRequest): 'approval' | 'question' => (request.questions || request.appKey ? 'question' : 'approval')

/** The parts a queued message keeps: words and attachments in place (no uploads still to copy). */
type QueuedPart = QueuedMessage['parts'][number]
const queuedPart = (p: MessagePart): p is QueuedPart => !('upload' in p)

/**
 * One conversation with an agent inside a session: its agent process, the permission prompts it is
 * waiting on and its transcript. The worktree, browsers, artifacts, findings and tests belong to
 * the session; the chat drives zero or more of its browsers, one of them current (the one its
 * agent's browser tools act on). It reaches the session and the app only through its `ChatHost` (./host.ts).
 */
export class Chat implements RunnerHost {
  runner: Runner | null = null
  permissions = new Map<string, PendingPermission>()

  /** Its side of the session's browsers: the ones it drives, the current one, the agent's use of them (features/browsers). */
  readonly browsers: ChatBrowsers
  private throttled = new Map<string, NodeJS.Timeout>()
  /** Commands and skills the running agent reported (Claude), on top of those found on disk. */
  liveCommands: Omit<AgentCommand, 'insert'>[] | undefined

  constructor(
    /** Its entry in the session's `meta.chats`. */
    readonly meta: ChatMeta,
    /** Its transcript and attachments (saved in its own file). */
    readonly data: StoredChat,
    /** Its session, the ledger, the app, its agent's process and tools, the events (sessions/chat-host.ts). */
    private host: ChatHost
  ) {
    this.fitPermission(meta.chosenPermission ?? meta.permissionMode)
    if (meta.providerSessionId) this.variableValues = sessionVariables(this.session.project, this.session.environment?.id)
    this.knownBrowser = this.hasBrowser
    this.browsers = new ChatBrowsers({
      chatId: meta.id,
      slot: () => this.meta.slot,
      hasBrowser: () => this.hasBrowser,
      running: () => this.meta.status === 'running',
      legacyPartition: () => this.meta.browserPartition,
      session: () => this.host.agent.browsers(),
      project: () => this.session.project,
      startUrl: () => this.session.startUrl,
      permissionMode: () => this.meta.permissionMode,
      settings: () => getSettings(),
      requestPermission: (toolName, input, canAlwaysAllow, signal) => this.requestPermission(toolName, input, canAlwaysAllow, signal),
      closeTools: () => this.host.agent.closeTools(),
      agentWrote: () => this.agentWrote(),
      createServer: (target) => {
        // Secret variables: typed into the page by name, and redacted from what the tools return.
        const secrets: Record<string, string> = {}
        for (const v of sessionVariableList(this.session.project, this.session.environment?.id)) if (v.secret && v.value) secrets[v.key] = v.value
        return this.host.agent.browserServer(target, secrets)
      },
      extensions: () => {
        const extensions = this.host.agent.extensions()
        return extensions && extensionAsksOf(extensions)
      },
      askCard: (toolName, input, questions, signal) => this.askQuestions(questions, signal, undefined, { toolName, input }),
      sendAsUser: (text) => this.sendAsUser(text),
      signInHandOff: (step) => track('sign_in_hand_off', { step })
    })
  }

  /** A message Renshi sends for the user from something they pressed (the sign-in hand-off's "Give back and go on"). */
  private async sendAsUser(text: string) {
    const origin: MessageOrigin = { by: 'user' }
    if (this.meta.status === 'running') return this.enqueue([{ text }], origin)
    return this.deliver([{ text }], { own: true, origin })
  }

  /** Whether the profile had a browser when last looked at (see syncProfile). */
  private knownBrowser: boolean

  /** Its dealings with the apps: their tools allowed for it, their servers down, the keys check_app asked (features/apps). */
  readonly apps = new ChatApps({
    sessionId: () => this.session.id,
    chatId: () => this.id,
    // `given`: a routine's allowance, no card shown (the app's tool is not told the user was asked: `ToolContext.asked`).
    requestPermission: (toolName, input, canAlwaysAllow, signal, page) => this.permission(toolName, input, canAlwaysAllow, signal, { page }),
    permissionMode: () => this.meta.permissionMode,
    approveJob: (toolName, ask, signal) => this.approveJob(toolName, ask, signal),
    connectors: () => (this.given?.connectors ?? this.connectors()).servers,
    running: () => this.items.flatMap((i) => (i.kind === 'tool' && i.status === 'running' ? [{ id: i.id, name: i.name, input: i.input }] : [])),
    askKeys: (appKey, title, signal) =>
      this.ask({ id: randomUUID(), sessionId: this.session.id, chatId: this.id, toolName: 'check_app', input: undefined, canAlwaysAllow: false, appKey }, signal, title),
    notice: (text) => this.notice('info', text),
    briefingsChanged: () => this.host.session.briefingsChanged('all'),
    // SDK 1.6: what the apps' pages in it tell its agent (features/interactive-results keeps it with each call).
    pageContexts: () => this.results.pendingContexts(this.pageCalls()),
    contextTold: (callIds) => {
      const before = this.results.told(callIds)
      return () => this.results.untold(before)
    }
  })

  /** The list of its MCP servers: what its agent was given and says of them (features/mcp-servers). */
  readonly mcp = new ChatMcpServers({
    provider: () => this.meta.provider,
    profile: () => this.profile,
    env: () => this.env(),
    cwd: () => this.session.cwd,
    project: () => this.session.project,
    runner: () => this.runner,
    connectors: () => this.connectors(),
    apps: () => this.host.agent.apps(this.meta.provider, this.profile, this.env()),
    agentServers: () => agentFileServers(this.meta.provider, this.env()),
    claudeAi: () => activeConnection(getSettings().connections, 'claude').def.kind === 'cli',
    background: () => this.background.length > 0,
    secrets: () => [this.mcpUrls.token, ...sessionVariableList(this.session.project, this.session.environment?.id).flatMap((v) => (v.secret && v.value ? [v.value] : []))],
    changed: () => this.host.mcpServersChanged()
  })

  /** Its calls whose MCP server ships a page: read at their start, kept with their result (features/interactive-results). */
  readonly results = new ChatResults({
    source: () => this.runner?.pages,
    connectors: () => this.apps.pages,
    store: () => this.host.session.results(),
    mark: (callId, page) => this.markPage(callId, page),
    // The chat's ids complete the event (TypeScript cannot follow an Omit put back together).
    track: (event, properties) => track(event, ...([{ ...this.telemetryIds(), ...properties }] as unknown as TrackArgs<typeof event>))
  })

  /** The turn under way as the user's traces see it (features/tracing); undefined when it is not traced. */
  private traced?: TracedTurn
  /** SDK 1.6: its latest calls shown by a page (`AgentItem.page`), for what an app's page tells the agent. */
  private pageCalls(): string[] {
    return this.items.flatMap((i) => (i.kind === 'tool' && i.page ? [i.id] : [])).slice(-50)
  }

  /**
   * SDK 1.6: an installed app's page in the chat sent the user's message (`chat.send`, on their press there): it goes out
   * as theirs, tagged "via ‹app›"; queued while the agent works.
   */
  async sendFromPage(callId: string, text: string) {
    const saved = await this.results.call(callId)
    const app = saved?.app && this.apps.pageApp(saved.app.holder)
    if (!app) throw new Error('Only an installed app’s page in this chat sends a message.')
    const from = { app, callId }
    // Pressed in the app's page: the user's, with an app's button.
    const origin: MessageOrigin = { by: 'user', via: 'app_button' }
    if (this.meta.status === 'running') return this.enqueue([{ text }], origin, from)
    return this.deliver([{ text }], { own: true, from, origin })
  }

  /** SDK 1.6: an app's page told the agent something for the next message (`chat.setContext`): the Context tab reads again. */
  async pageContext(callId: string, text: string) {
    const saved = await this.results.call(callId)
    // A preview's page is the agent's own code: it tells the agent nothing.
    if (!saved?.app || !this.apps.pageApp(saved.app.holder) || !(await this.results.setContext(callId, text)))
      throw new Error('Only an installed app’s page in this chat tells the agent.')
    this.contextChanged()
  }

  /**
   * The turn in progress, for its usage event: when it started, where its transcript items start, its tokens, and who
   * started it (`agent`: the agent began one by itself, as after background work ended; a retry is the user's).
   */
  private turn?: { start: number; from: number; usage?: TurnUsage; by: CausedBy | 'agent' }


  /** What every usage event about this chat carries: its CLI and the random ids of its session and itself. */
  telemetryIds() {
    return chatTelemetry(this.meta)
  }

  /** The conversation started: its profile is fixed from then on (see freezeChatProfile). */
  get started(): boolean {
    return chatStarted(this.meta, this.data)
  }

  private freezeProfile() {
    freezeChatProfile(this.meta)
  }

  get id(): ChatId {
    return this.meta.id
  }

  /** RunnerHost: the session's meta. */
  get session(): SessionMeta {
    return this.host.session.meta
  }

  /** RunnerHost: the chat's meta. */
  get chat(): ChatMeta {
    return this.meta
  }

  /** RunnerHost: the chat's profile: its frozen copy once started, else as settings define it now. */
  get profile() {
    return chatProfile(getSettings(), this.meta)
  }

  /** The chat's agent has the browser tools (it can drive the session's browsers): any profile, not "No profile". */
  get hasBrowser(): boolean {
    return hasAppTools(this.profile)
  }

  get mcpUrls() {
    return this.host.agent.mcpUrls()
  }

  get items(): TranscriptItem[] {
    return this.data.items
  }

  /** Ids of the artifacts that go out with the next message. */
  get attached(): string[] {
    return this.data.attached
  }

  set attached(ids: string[]) {
    this.data.attached = ids
  }

  /** The chat's live state, for the renderer. */
  state(): ChatData {
    return {
      items: this.items,
      permissions: [...this.permissions.values()].map((p) => p.request),
      attached: this.attached,
      queue: this.queue,
      queuePaused: !!this.data.queuePaused,
      background: this.background
    }
  }

  // ---- the queue -------------------------------------------------------------

  /** Messages sent while the agent worked, oldest first: one goes out at each turn's end unless the queue is paused. */
  get queue(): QueuedMessage[] {
    return (this.data.queue ??= [])
  }

  /** What the agent left running outside its tool calls (live only). */
  background: BackgroundTask[] = []

  /** "Send now" on a queued message while the agent works: Stop, then this one goes first and the queue carries on. */
  private sendNowPending = false

  /** A change the running agent could not take while it worked: the next message starts a new process with it. */
  private restartPending = false

  private emitQueue() {
    // A pause holds the messages that were waiting at the Stop; once they are gone, the next one queues as usual.
    if (!this.queue.length) this.data.queuePaused = undefined
    this.save()
    this.host.emit.queue({ sessionId: this.session.id, chatId: this.id, queue: this.queue, paused: !!this.data.queuePaused })
    this.syncQueueMeta()
  }

  /** The sidebar reads the queue off the session's meta (`ChatMeta.queued`, `queuePaused`): kept in step with it. */
  private syncQueueMeta() {
    const queued = this.queue.length || undefined
    const paused = this.data.queuePaused
    if (this.meta.queued === queued && this.meta.queuePaused === paused) return
    this.meta.queued = queued
    this.meta.queuePaused = paused
    // Not a change the session list sorts by: no touch().
    this.host.session.save()
    this.host.session.metaChanged()
  }

  private setQueuePaused(paused: boolean) {
    if (!!this.data.queuePaused === paused) return
    this.data.queuePaused = paused ? true : undefined
    this.emitQueue()
  }

  /**
   * Keeps a message written while the agent works. Its attachments leave the draft with it: those placed in the text
   * stay in place, the others (attached from a tab meanwhile) are put at its end.
   */
  private enqueue(parts: MessagePart[], origin: MessageOrigin, from?: MessageFrom) {
    const kept = parts.filter(queuedPart)
    const inline = new Set(kept.flatMap((p) => ('artifactId' in p ? [p.artifactId] : [])))
    // A page's message (`from`) takes none of the draft's attachments.
    const others = from ? [] : this.attached.filter((id) => !inline.has(id) && this.host.ledger.find(id))
    const message: QueuedMessage = { id: randomUUID(), parts: [...kept, ...others.map((artifactId) => ({ artifactId }))], createdAt: Date.now(), origin, ...(from && { from }) }
    if (!message.parts.some((p) => ('text' in p ? p.text.trim() : true))) throw new Error('Write a message or attach something first.')
    if (!from) this.attached.splice(0)
    this.queue.push(message)
    this.host.session.activity('sent')
    this.emitQueue()
    this.host.ledger.changed()
  }

  /** Sends the first queued message (or `id`) when the agent is free. `early`: "Stop and send" stopped the turn for it. */
  private sendQueued(id?: string, early = false) {
    if (this.meta.status === 'running') return
    const index = id ? this.queue.findIndex((m) => m.id === id) : 0
    const message = this.queue[index]
    if (!message) return
    this.queue.splice(index, 1)
    this.emitQueue()
    void this.deliver(message.parts, { queued: message, early }).catch((err: unknown) => this.turnEnded(errorMessage(err)))
  }

  resumeQueue() {
    this.setQueuePaused(false)
    this.sendQueued()
  }

  /** Sends one queued message now: at once when the agent is free, else after stopping its turn (the queue then carries on). */
  async sendQueuedNow(id: string) {
    const index = this.queue.findIndex((m) => m.id === id)
    if (index === -1) throw new Error('That message was already sent.')
    if (this.meta.status !== 'running') return this.sendQueued(id)
    const [message] = this.queue.splice(index, 1)
    this.queue.unshift(message)
    this.emitQueue()
    this.sendNowPending = true
    await this.interrupt()
  }

  removeQueued(id: string) {
    const index = this.queue.findIndex((m) => m.id === id)
    if (index === -1) return
    this.queue.splice(index, 1)
    this.emitQueue()
    // Its one-message attachments are swept now; captures stay in their tab.
    this.host.ledger.sweepDetached()
    this.host.ledger.changed()
  }

  /** New words for a queued message; it keeps only attachments it already had (taking one off frees it). */
  editQueued(id: string, parts: MessagePart[]) {
    const message = this.queue.find((m) => m.id === id)
    if (!message) throw new Error('That message was already sent.')
    const had = new Set(queuedIds(message))
    const next = parts.filter(queuedPart).filter((p) => !('artifactId' in p) || had.has(p.artifactId))
    if (!next.some((p) => ('text' in p ? p.text.trim() : true))) return this.removeQueued(id)
    // The editor shows no part only a newer Renshi knows: it stays with the message.
    message.parts = [...next, ...message.parts.filter(isUnknownPart)]
    this.emitQueue()
    this.host.ledger.sweepDetached()
    this.host.ledger.changed()
  }

  /** An artifact was deleted: queued messages lose its pill. */
  forgetArtifact(artifactId: string) {
    let changed = false
    for (const message of this.queue) {
      const parts = message.parts.filter((p) => !('artifactId' in p) || p.artifactId !== artifactId)
      if (parts.length !== message.parts.length) {
        message.parts = parts
        changed = true
      }
    }
    if (changed) this.emitQueue()
  }

  // ---- background work ---------------------------------------------------------

  setBackground(tasks: BackgroundTask[]) {
    const before = this.background
    // Kept from when Renshi first saw each one.
    this.background = tasks.map((t) => before.find((b) => b.id === t.id) ?? t)
    if (before.length === this.background.length && before.every((b, i) => b === this.background[i])) return
    this.host.emit.background({ sessionId: this.session.id, chatId: this.id, tasks: this.background })
  }

  setMcpServers(servers: ReportedServer[] | 'unknown' | null) {
    // The process ended by itself: the runner starts the next one, with the connectors there are then.
    if (!servers) this.given = undefined
    this.mcp.report(servers)
  }

  async stopBackgroundTask(id: string) {
    if (!this.runner?.stopTask) throw new Error('This agent cannot stop its background work one by one.')
    await this.runner.stopTask(id)
  }

  /** Subagents the user stopped one by one: their call ends in an error, which reads as stopped, not failed. */
  private stoppedSubagents = new Set<string>()

  async stopSubagent(toolUseId: string) {
    if (!this.runner?.stopSubagent) throw new Error('This agent cannot stop one subagent on its own.')
    this.stoppedSubagents.add(toolUseId)
    await this.runner.stopSubagent(toolUseId)
  }

  turnStarted() {
    if (this.meta.status === 'running') return
    this.stopRequested = false
    this.turn = { start: Date.now(), from: this.items.length, by: 'agent' }
    this.beginTrace(undefined, [])
    this.setStatus('running')
  }

  /** Starts the turn's trace, when its project is traced now; `words` undefined: the agent started the turn itself. */
  private beginTrace(words: string | undefined, attachments: string[]) {
    this.traced?.end('interrupted')
    const { session, meta } = this
    const { effort } = launchOptions(getSettings(), agentCatalogs(), meta)
    this.traced = this.host.app.tracer.begin({
      project: session.project,
      agent: AGENT_NAMES[meta.provider],
      ...(meta.model && { model: meta.model }),
      ...(effort && { effort }),
      chatId: meta.id,
      chatName: meta.name,
      sessionId: session.id,
      sessionName: session.title,
      projectName: isNoProject(session.project) ? NO_PROJECT_NAME : (getProject(session.project)?.name ?? session.project),
      ...(session.environment && { environmentName: session.environment.name }),
      words,
      attachments,
      // The values a trace never carries: the session's secret variables and the app's tools' token.
      secrets: [this.mcpUrls.token, ...sessionVariableList(session.project, session.environment?.id).flatMap((v) => (v.secret && v.value ? [v.value] : []))]
    })
  }

  /** The turn's trace ends with it (or with the chat, interrupted). */
  private endTrace(outcome: 'done' | 'error' | 'interrupted') {
    const traced = this.traced
    this.traced = undefined
    traced?.end(outcome)
  }

  /** Saves the transcript and attachments (debounced). */
  save() {
    this.host.session.saveChat(this.data)
  }

  // ---- what the agent knows (docs/adr/0010) --------------------------------------

  /** The briefing this agent process last read: its system prompt, or its conversation's first message. */
  private launched?: Briefing

  /** The briefing as it was when this agent process loaded its skills, connectors and folders (`LOADED`). */
  private loaded?: Briefing

  briefing(): string {
    this.launched = this.briefingNow(this.connectors())
    return briefingText(this.launched)
  }

  briefingDelivered() {
    this.setKnowledge({ known: this.launched ?? this.briefingNow(this.connectors()) })
  }

  /**
   * The agent's conversation was compacted: the notes since its start may be gone, for Codex the briefing too, so the
   * next message says again what it no longer has (`COMPACTION_KEEPS`).
   */
  compacted() {
    const { knowledge } = this.data
    if (!knowledge) return
    const keeps = COMPACTION_KEEPS[this.meta.provider]
    const start = knowledge.start === null ? NOTHING : knowledge.start
    const left = keeps === 'nothing' ? NOTHING : ((keeps === 'prompt' && this.launched) || start)
    if (left) this.setKnowledge({ ...knowledge, left })
  }

  /** Writes `.context` and the skills plugin for the agent about to start. A chat with "No profile" gets no plugin (its briefing is only what the user set up). */
  prepareContext(): { plugin?: string } {
    if (!isNoProfile(this.profile)) freshenChatgptSkills()
    const shared = writeSharedContext(this.session)
    this.loaded = this.briefingNow(this.given?.connectors ?? this.connectors())
    this.writeBriefing(this.data.knowledge?.known ?? this.briefingNow(this.connectors()))
    return isNoProfile(this.profile) ? {} : shared
  }

  private briefingNow({ servers }: ChatConnectors): Briefing {
    return briefingOf(this.session, this.meta, this.host.session.folder(), servers)
  }

  private writeBriefing(briefing: Briefing) {
    writeChatBriefing(this.session, this.meta, briefingText(briefing))
  }

  /** Saved with the chat, and mirrored in the context folder. Undefined: no conversation holds it. */
  private setKnowledge(knowledge: ChatKnowledge | undefined) {
    const { known } = this.data.knowledge ?? {}
    this.data.knowledge = knowledge
    this.save()
    const { meta } = this
    if (knowledge && (meta.briefingHash !== undefined || meta.briefingStale !== undefined)) {
      delete meta.briefingHash
      delete meta.briefingStale
      this.host.session.save()
    }
    if (knowledge && knowledge.known !== known) {
      try {
        writeVariables(this.session)
        this.writeBriefing(knowledge.known)
      } catch (err) {
        // A file open elsewhere, a full disk: they are written again at the next change and the next process.
        appLog.error('main', `Could not write the context folder: ${errorMessage(err)}`)
      }
    }
    this.contextChanged()
  }

  /**
   * A chat from before Renshi kept what its agent knows: its meta has a hash of the briefing it got, taken without the
   * project folder's live facts. The same now: the agent knows this one.
   */
  private adoptLegacyBriefing() {
    if (this.data.knowledge || !this.meta.providerSessionId || !this.knowsLegacyBriefing()) return
    this.setKnowledge({ known: this.briefingNow(this.connectors()), start: null })
  }

  private knowsLegacyBriefing(): boolean {
    const { briefingHash } = this.meta
    if (!briefingHash) return false
    const briefing = briefingText(briefingOf(this.session, this.meta, { peers: [] }, this.connectors().servers))
    return createHash('sha256').update(briefing).digest('hex') === briefingHash
  }

  /**
   * The briefing the next message goes with, against what the agent knows. It names the connectors the agent's process
   * will have: the ones it was given, unless a new one starts. So one that a sign-in changed while a dev server runs in
   * the background is told with the process that has it, not before.
   */
  private news(): BriefingNews {
    const { knowledge } = this.data
    const read = (connectors: ChatConnectors) => {
      const now = this.briefingNow(connectors)
      return { now, connectors, changes: knowledge ? briefingChanges(knowledge.known, now, knowledge.unsure) : [] }
    }
    const current = this.connectors()
    const restart = this.needsNewProcess(current)
    if (restart || !this.given) return { ...read(current), restart }
    const news = read(this.given.connectors)
    // Against what the process loaded, not what its agent was told: a message that failed takes no second new process.
    const loads = !!this.loaded && briefingChanges(this.loaded, news.now).some((c) => LOADED.has(c.section))
    return loads ? { ...read(current), restart: true } : { ...news, restart }
  }

  /** What the last message told, put back when its turn ends with no sign that the agent got it (`takeBack`). */
  private told?: { before?: ChatKnowledge; after?: ChatKnowledge; sections: SectionId[]; values?: Record<string, string> }

  /** The session's variable values when the last message went out, in memory: a chat opened again starts from the ones there are. */
  private variableValues?: Record<string, string>

  /**
   * The Catch-up notes of the briefing and the variables for the message going out, known from here on, and the thread's
   * line on what the user's settings changed. A message that starts the conversation only names the variables: the runner
   * gives it the briefing (`briefingDelivered`). `resumed`: the variables the user just entered (`outgoing.resumeNote`).
   */
  private catchUp({ now, changes }: BriefingNews, resumed?: VariableAt[]): string[] {
    const before = this.data.knowledge
    const values = sessionVariables(this.session.project, this.session.environment?.id)
    const valuesBefore = this.variableValues
    this.variableValues = values
    const set = outgoing.changedVariables(valuesBefore, values)
    const entered = resumed && this.enteredVariables(resumed)
    const setNote = (names: string[]) => (entered ? outgoing.resumeNote(entered, this.environmentLabel(), valuesBefore, values) : outgoing.variablesSetNote(names))
    if (!this.meta.providerSessionId) return [setNote(set)]
    if (!before) {
      const after: ChatKnowledge = { known: now, start: null }
      this.told = { after, sections: [], values: valuesBefore }
      this.setKnowledge(after)
      return [outgoing.newBriefingNote(briefingText(now)), setNote(set)]
    }
    const { known, left, unsure } = before
    const lost = left?.sections.length === 0
    const sections = changes.map((c) => c.section)
    const start = before.start === undefined && sections.length ? known : before.start
    const all = union(before.told, sections)
    const after: ChatKnowledge =
      sections.length || left
        ? {
            known: lost ? now : withChanges(known, now, changes),
            ...(start !== undefined && { start: start && withoutSecrets(start, now) }),
            ...(all.length && { told: all })
          }
        : before
    this.told = { before, after, sections, values: valuesBefore }
    if (after !== before) this.setKnowledge(after)

    const enteredKeys = entered?.filter((v) => v.used).map((v) => v.key) ?? []
    const settings = entered ? briefingChanges(sameVariables(known, now, enteredKeys), now) : changes
    const lines = new Set([...settings.flatMap((c) => c.line ?? []), ...(set.some((key) => !enteredKeys.includes(key)) ? ['variables'] : [])])
    if (lines.size) this.upsert({ id: randomUUID(), kind: 'notice', level: 'info', told: true, text: `Updated for the agent: ${[...lines].join(', ')}`, ts: Date.now() })

    if (lost) return [setNote(set), outgoing.briefingAgainNote(briefingText(now))]
    const from = left ?? known
    const said = entered ? sameVariables(from, now, saidByName(from, now, [...enteredKeys, ...set])) : from
    return [setNote(set.filter((key) => !tellsValue(from, now, key))), changesNote(said === known ? changes : briefingChanges(said, now, unsure))]
  }

  /**
   * The turn ended (failed or stopped) and the agent did nothing in it: it may not have the message, so what that one
   * told goes with the next one too, even if the user put it back as it was meanwhile (it may have it after all). Said
   * twice does no harm; never said does.
   */
  private takeBack() {
    const { told } = this
    this.told = undefined
    const from = this.turn?.from ?? this.items.length
    const reached = this.items.slice(from).some((i) => i.kind === 'assistant' || i.kind === 'tool')
    // What the apps' pages said went with it too (`ChatApps.contextNote`): it waits for the next message again.
    if (!reached) this.apps.takeBackContext()
    if (!told || reached) return
    this.variableValues = told.values
    // Another one since: a new conversation began with the briefing, or the agent compacted this one.
    if (this.data.knowledge !== told.after || told.after === told.before) return
    const { before, sections } = told
    this.setKnowledge(
      before && { ...before, ...(sections.length && { told: union(before.told, sections), unsure: union(before.unsure, sections) }) }
    )
  }

  /** What the chat's agent knows, or will start with, and what goes with the next message (the Context tab). */
  context(): SessionContext {
    const { knowledge } = this.data
    const started = !!knowledge || !!this.meta.providerSessionId
    const news = this.news()
    return sessionContext(this.session, this.meta, knowledge?.known ?? news.now, { started, pending: started ? this.pending(news) : [] })
  }

  private pending({ now, changes }: BriefingNews): ContextChange[] {
    const { knowledge } = this.data
    if (!knowledge) return this.knowsLegacyBriefing() ? [] : [{ label: 'Instructions' }]
    // SDK 1.6: what the apps' pages in the chat tell the agent with the next message.
    const pending = [...changes.flatMap((c) => c.pending), ...this.apps.pendingContext()]
    const set = outgoing.changedVariables(this.variableValues, sessionVariables(this.session.project, this.session.environment?.id))
    const secrets = set.filter((key) => !tellsValue(knowledge.known, now, key))
    if (!secrets.length) return pending
    const variables = pending.find((c) => c.label === 'Variables')
    const detail = [...new Set([...(variables?.detail?.split(', ') ?? []), ...secrets])].join(', ')
    return [...pending.filter((c) => c !== variables), { label: 'Variables', detail }]
  }

  private contextTimer?: NodeJS.Timeout

  /** What the agent knows, or what goes with its next message, may have changed: the Context tab reads again. */
  contextChanged() {
    this.contextTimer ??= setTimeout(() => {
      this.contextTimer = undefined
      this.host.emit.context({ sessionId: this.session.id, chatId: this.id })
    }, CONTEXT_EVENT_MS)
  }

  // ---- Profile and approvals ------------------------------------------------

  /**
   * The agent of a chat that has not started was edited in Settings (or deleted, so the default stands in): without the
   * browser tools it lets go of its browsers. A started chat runs with its frozen copy, which never changes.
   */
  syncProfile() {
    if (this.meta.status === 'running') return
    const hasBrowser = this.hasBrowser
    // The other chats' briefings say whether this one has a browser.
    if (hasBrowser !== this.knownBrowser) this.host.session.briefingsChanged('others')
    this.knownBrowser = hasBrowser
    if (!hasBrowser && this.browsers.driven().length) this.browsers.release()
  }

  async approve(toolName: string, details: unknown, signal: AbortSignal): Promise<boolean> {
    return (await this.requestPermission(toolName, details, false, signal)) !== 'deny'
  }

  /** "Allow for this chat" on a run of the project's code: its own agent's changes are not asked about again until Renshi quits. */
  private projectCodeAllowed = false

  /** The agent changed files (an edit or shell call ended, its browser tools saved a file it named). */
  agentWrote() {
    this.host.session.writes().wrote(this.id)
  }

  /**
   * Before one of Renshi's tools runs the project's code (run_tests, list_test_cases, run_setup_script): in Ask first and
   * Auto-accept edits, asks once after an agent changed files in the working folder (any chat working there, in any
   * mode), since the agent could not run what was written unasked otherwise. Allow covers every change so far;
   * "Allow for this chat" also skips this chat's own agent's later changes, never another chat's. Auto and Full access
   * never ask. False when the user denies.
   */
  approveProjectCode(toolName: string, details: unknown, signal: AbortSignal): Promise<boolean> {
    return this.askAfterChanges((again) => this.requestPermission(toolName, details, true, signal, { again }))
  }

  /** `ask`: the card; `again` when this chat's own agent changed files since (a routine's Allow does not cover them). */
  private async askAfterChanges(ask: (again: boolean) => Promise<Decision>): Promise<boolean> {
    const mode = this.meta.permissionMode
    if (mode === 'auto' || mode === 'bypass') return true
    const writes = this.host.session.writes()
    const upTo = writes.unallowed(this.projectCodeAllowed ? this.id : undefined)
    if (!upTo) return true
    // What a routine's runs may do covers their own agent's changes: another chat's are asked about.
    const decision = await ask(writes.unallowed(this.id) > 0)
    if (decision === 'deny') return false
    writes.allowed(upTo)
    if (decision === 'always') this.projectCodeAllowed = true
    return true
  }

  /** "Allow for this chat" on a run on another environment, by its id: the folder's changes it covers (`FolderWrites`). Until Renshi quits. */
  private environmentsAllowed = new Map<string, number>()

  /**
   * Before a command an agent's call runs for the session (`SessionJobs.start`): on the session's own environment, the
   * rule of `approveProjectCode`. On another, the command gets values this session does not have and acts on another site:
   * a card that names it, in every mode but Full access, whatever an agent changed. "Allow for this chat" then holds for
   * that environment only, and (in Ask first and Auto-accept edits) until another chat's agent changes files. Such an
   * Allow says nothing of the session's own environment. False when the user denies.
   */
  async approveJob(toolName: string, { title, environment }: JobAsk, signal: AbortSignal): Promise<boolean> {
    if (signal.aborted) return false
    const job = { title, ...(environment && { environment: environment.name }) }
    const ask = (again = false) => this.requestPermission(toolName, undefined, true, signal, { again, job })
    if (!environment) return this.askAfterChanges(ask)
    const mode = this.meta.permissionMode
    if (mode === 'bypass') return true
    const upTo = this.host.session.writes().unallowed(this.id)
    const covered = this.environmentsAllowed.get(environment.id)
    if (covered !== undefined && (mode === 'auto' || upTo <= covered)) return true
    const decision = await ask()
    if (decision === 'deny') return false
    if (decision === 'always' || covered !== undefined) this.environmentsAllowed.set(environment.id, upTo)
    return true
  }

  // ---- RunnerHost ----------------------------------------------------------

  upsert(item: TranscriptItem, opts?: { throttle?: boolean }) {
    const index = this.items.findIndex((i) => i.id === item.id)
    const existing = this.items[index]
    if (!existing) {
      this.write(item, opts)
      // The agent's own call (a subagent's has no page here): its server may ship one.
      if (item.kind === 'tool' && item.status === 'running' && !item.parent) this.results.started(item)
      return
    }
    if (existing.kind === 'tool' && item.kind === 'tool') {
      // A running call's row again (Codex's output so far), or the chat's own change to it.
      return this.write(this.ended(existing, { status: item.status, output: item.output, call: { name: item.name, input: item.input } }), opts)
    }
    this.write({ ...item, ts: existing.ts }, opts)
  }

  toolEnded(id: string, result: ToolResult) {
    const existing = this.items.find((i) => i.id === id)
    // A shell command may have written even when it failed; a failed edit wrote nothing.
    const kind = toolKind(result.call?.name || (existing?.kind === 'tool' ? existing.name : ''))
    if (kind === 'shell' || (kind === 'edit' && result.status === 'done')) this.agentWrote()
    void this.results.ended(id, { result: result.whole, output: result.output, error: result.status === 'error' })
    if (existing?.kind === 'tool') {
      const kept = this.keptImages(result, { name: result.call?.name || existing.name, parent: existing.parent })
      return this.write({ ...this.ended(existing, { ...result, ...kept }), ...(kept.images && { images: kept.images }) })
    }
    const { output, images } = this.keptImages(result, { name: result.call?.name ?? '', parent: result.parent })
    this.write({
      id,
      kind: 'tool',
      name: result.call?.name ?? '',
      input: result.call?.input,
      status: result.status,
      ...(output !== undefined && { output }),
      ...(images && { images }),
      ts: Date.now(),
      ...(result.parent && { parent: result.parent })
    })
  }

  /** A result's output and the images its row keeps; where none shows (a file it read), an empty output says there was one. */
  private keptImages(result: ToolResult, call: { name: string; parent?: string }): { output?: string; images?: ToolImage[] } {
    if (!result.images?.length) return { output: result.output }
    if (toolImagePlace(call) === 'none') return { output: result.output || '[image]' }
    return { output: result.output, images: this.host.session.keepToolImages(result.images) }
  }

  /** A call's row gets its page, or loses it. */
  private markPage(callId: string, page: ToolPage | undefined) {
    const existing = this.items.find((i) => i.id === callId)
    if (existing?.kind !== 'tool' || (existing.page?.server === page?.server && existing.page?.title === page?.title)) return
    const { page: _old, ...row } = existing
    this.write(page ? { ...row, page } : row)
  }

  toolInBackground(id: string) {
    const existing = this.items.find((i) => i.id === id)
    if (existing?.kind === 'tool') return this.write({ ...existing, background: true })
    this.write({ id, kind: 'tool', name: '', input: undefined, status: 'running', ts: Date.now(), background: true })
  }

  /** A tool row with a new status and output; name and input kept unless given. A call of an app's own tool that ended gets what it gave the person. */
  private ended(existing: ToolItem, result: { status: ToolItem['status']; output?: string; call?: { name: string; input: unknown } }): ToolItem {
    const name = result.call?.name || existing.name
    const app = existing.app ?? (result.status === 'done' && existing.status !== 'done' ? this.apps.takeAnswer(name, result.call?.input ?? existing.input) : undefined)
    return {
      ...existing,
      ...(app && { app }),
      status: result.status,
      output: result.output ?? existing.output,
      name: result.call?.name || existing.name,
      input: result.call?.input ?? existing.input,
      // A call that ends in an error once the user pressed Stop was cut off ("interrupted"), not failed.
      ...(existing.stopped || (result.status === 'error' && existing.status === 'running' && (this.stopRequested || this.stoppedSubagents.has(existing.id)))
        ? { stopped: true as const }
        : {})
    }
  }

  /** Puts an item in the transcript (in place of the one with its id), saves it and tells the window. */
  private write(item: TranscriptItem, opts?: { throttle?: boolean }) {
    const items = this.items
    const index = items.findIndex((i) => i.id === item.id)
    if (index === -1) items.push(item)
    else items[index] = item
    this.save()
    this.traced?.item(item)

    if (!opts?.throttle) {
      const timer = this.throttled.get(item.id)
      if (timer) clearTimeout(timer)
      this.throttled.delete(item.id)
      this.host.emit.item({ sessionId: this.session.id, chatId: this.id, item })
    } else if (!this.throttled.has(item.id)) {
      this.throttled.set(
        item.id,
        setTimeout(() => {
          this.throttled.delete(item.id)
          const latest = this.items.find((i) => i.id === item.id)
          if (latest) this.host.emit.item({ sessionId: this.session.id, chatId: this.id, item: latest })
        }, 60)
      )
    }
  }

  notice(level: 'info' | 'error', text: string) {
    this.upsert({ id: randomUUID(), kind: 'notice', level, text, ts: Date.now() })
  }

  /** The agent's own id of the conversation's last message (Claude Code), put on the next `turn-end` for branches. */
  private agentRef?: string

  conversationAt(ref: string) {
    this.agentRef = ref
  }

  adoptModel(model: string) {
    if (this.meta.model || !model) return
    this.meta.model = model
    this.touch()
  }

  setProviderSessionId(id: string) {
    if (this.meta.providerSessionId === id) return
    this.meta.providerSessionId = id
    this.touch()
  }

  setContextUsage(usage: ContextUsage) {
    const last = this.meta.contextUsage
    if (last?.used === usage.used && last.window === usage.window) return
    this.meta.contextUsage = usage
    // Not a change the session list sorts by: no touch().
    this.host.session.save()
    this.host.session.metaChanged()
  }

  addUsage(usage: TurnUsage, totals?: TurnUsage & { conversation: string }) {
    if (this.turn) this.turn.usage = this.turn.usage ? plusUsage(this.turn.usage, usage) : usage
    this.traced?.usage(usage)
    // Saved with the chat at the turn's end (touch).
    if (totals) this.meta.usageTotals = totals
  }

  /**
   * `message_sent`, once a message is in the transcript: who sent it and with what (`origin`), whether it starts the
   * session (no chat of it had a message) or this chat, whether it waited in the queue and "Stop and send" sent it,
   * how many items went with it. Never its words.
   */
  private trackSent(origin: MessageOrigin, sent: { startsChat: boolean; queued: boolean; early: boolean; attachments: number }) {
    track('message_sent', {
      ...this.telemetryIds(),
      by: origin.by,
      sent_via: origin.via,
      starts_session: sent.startsChat && !this.host.session.othersStarted(),
      starts_chat: sent.startsChat,
      queued: sent.queued,
      sent_early: sent.early,
      attachment_count: sent.attachments
    })
  }

  /** The usage event of a turn that ended: how long, how many tool calls, how it ended, its tokens. Never content. */
  /** `cause`: what a failed turn's error is about, a fixed word (`TurnErrorCause`), never its text. */
  private trackTurn(outcome: 'done' | 'error' | 'interrupted', cause?: TurnErrorCause | 'unknown') {
    const turn = this.turn
    this.turn = undefined
    this.endTrace(outcome)
    if (!turn) return
    const { meta } = this
    const { def } = activeConnection(getSettings().connections, meta.provider)
    const usage = turn.usage
    track('agent_turn_ended', {
      ...this.telemetryIds(),
      by: turn.by,
      cli_version: this.host.agent.version(meta.provider),
      model: meta.model,
      effort: launchOptions(getSettings(), agentCatalogs(), meta).effort,
      permissions: meta.permissionMode,
      ...profileTelemetry(this.profile),
      connection: def.id,
      connection_kind: def.kind,
      outcome,
      error_cause: cause,
      duration_s: Math.round((Date.now() - turn.start) / 1000),
      tool_calls: this.items.slice(turn.from).filter((i) => i.kind === 'tool').length,
      input_tokens: usage?.inputTokens,
      output_tokens: usage?.outputTokens,
      cache_read_tokens: usage?.cacheReadTokens,
      cache_write_tokens: usage?.cacheWriteTokens,
      cost_usd: usage?.costUsd === undefined ? undefined : Math.round(usage.costUsd * 10000) / 10000
    })
  }

  /** The session's variables (values included) the current agent process was started with (`createRunner`). */
  private runnerVariables?: string

  /** Renshi's own included (RENSHI_APP_URL follows the environment's URL). */
  private variablesNow(): string {
    const { project, environment, cwd } = this.session
    return JSON.stringify(sessionVariableList(project, environment?.id, cwd).map((v) => [v.key, v.value]))
  }

  /** The connectors the current agent process was given, and the user's apps then. Unset once it ended by itself. */
  private given?: { connectors: ChatConnectors; apps: string }

  /**
   * What the user decides of the apps, with a version of each, and the ones being built in this session; and whether the
   * built-in test tools stand in for the Testing app here (they and its server trade places).
   */
  private appsNow(): string {
    const { apps, appPreviews } = getSettings()
    return JSON.stringify([
      apps.map((a) => [a.id, a.app, a.name, a.updatedAt, a.keys?.length, Object.entries(savedConnectors(a) ?? {}).map(([name, { agents, off }]) => [name, agents, off])]),
      Object.entries(appPreviews ?? {}).filter(([, preview]) => preview.sessionId === this.session.id),
      !!builtInTestsReason(this.session.project)
    ])
  }

  /** The agent's connection (method, fields, keys) the current agent process was started with, as a digest. */
  private runnerConnection?: string

  /**
   * The mode `chose` as the chat's agent and model run it now (`permissionMode`, which every gate reads), the choice
   * kept. Also on load and before each process: a chat saved by an older Renshi may hold a mode its agent lacks (Codex
   * in Auto-accept edits), and a model may lose or gain Auto.
   */
  private fitPermission(chose: PermissionMode) {
    const { meta } = this
    Object.assign(meta, chatPermission(agentCatalogs(), meta.provider, chatModel(getSettings(), meta), chose))
  }

  /** `connectors`: the ones the chat's agent gets now. */
  private createRunner(connectors: ChatConnectors): Runner {
    const mode = this.meta.permissionMode
    this.fitPermission(this.meta.chosenPermission ?? mode)
    if (this.meta.permissionMode !== mode) this.touch()
    this.runnerVariables = this.variablesNow()
    this.runnerConnection = this.host.agent.connection(this.meta.provider)
    this.given = { connectors, apps: this.appsNow() }
    this.mcp.started(connectors)
    return this.host.agent.createRunner(this.meta.provider, this)
  }

  env(): Record<string, string> {
    const { session } = this
    return agentEnv(session.project, session.environment?.id, session.cwd)
  }

  appRepository(): string | undefined {
    return appRepository(this.session)
  }

  skillsPluginDir(): string {
    return skillsPluginDir(this.session)
  }

  connectors(): ChatConnectors {
    return this.host.agent.connectors(this.meta.provider, this.profile, this.env())
  }

  setCommands(commands: Omit<AgentCommand, 'insert'>[]) {
    this.liveCommands = commands
  }

  reportCommands(commands: ReportedCommand[]) {
    this.setCommands(fromReported(commands))
  }

  commands(): Promise<AgentCommand[]> {
    const { session, meta } = this
    const live = REPORTS_COMMANDS[meta.provider] ? this.liveCommands : undefined
    const env = agentEnv(session.project, session.environment?.id, session.cwd)
    return listCommands(meta.provider, session.cwd, session.project, env, live, isNoProfile(this.profile) ? undefined : sessionSkills(session, { icons: true }))
  }

  /** A failed turn's error, with what its agent's version may have to do with it (`ChatAgentHost.errorNote`). */
  private turnError(error: string, cause?: TurnErrorCause) {
    const note = this.host.agent.errorNote(this.meta.provider, error, cause)
    this.upsert({ id: randomUUID(), kind: 'notice', level: 'error', text: error, ts: Date.now(), ...(note && { note }) })
  }

  /** `logged`: what the app log keeps of the error, when the window's words must stay out of it (an agent's own message). */
  turnEnded(runnerError?: string, cause?: TurnErrorCause, logged = runnerError) {
    if (this.meta.status !== 'running') {
      // The agent's process ended between turns (Claude Code's CLI ends after its last result): that turn is closed.
      this.stopRequested = false
      if (runnerError) {
        appLog.error('agent', `${this.meta.provider}: ${logged}`)
        this.turnError(runnerError, cause)
        this.host.session.activity('stopped')
        this.setStatus('error')
      }
      return
    }
    // Stopped by the user: the agent reports the cut as an error ("error during execution"), which it is not.
    const stopped = this.stopRequested
    const error = stopped ? undefined : runnerError
    if (stopped || error) this.takeBack()
    this.told = undefined
    this.apps.contextSettled()
    // It never came to a conversation: the next message starts one, with the briefing.
    if (!this.meta.providerSessionId && this.data.knowledge) this.setKnowledge(undefined)
    this.browsers.stopUsing()
    this.host.session.turnEnded()
    this.denyAllPermissions()
    for (const item of this.items) {
      if (item.kind === 'tool' && item.status === 'running') {
        this.toolEnded(item.id, { status: 'error', output: item.output ?? 'Did not finish.' })
      }
    }
    this.stopRequested = false
    if (error) {
      appLog.error('agent', `${this.meta.provider}: ${logged}`)
      this.turnError(error, cause)
    }
    this.upsert({ id: randomUUID(), kind: 'turn-end', ts: Date.now(), ...(stopped ? { stopped: true as const } : {}), ...(this.agentRef ? { agentRef: this.agentRef } : {}) })
    this.trackTurn(stopped ? 'interrupted' : error ? 'error' : 'done', error ? (cause ?? causeFromWords(error) ?? 'unknown') : undefined)
    const sendNow = this.sendNowPending
    this.sendNowPending = false
    // Stop or an error pauses the queue: nothing goes out by itself after "stop" (Send now carries on).
    if ((stopped && !sendNow) || error) {
      if (this.queue.length) this.setQueuePaused(true)
    } else if (sendNow) this.setQueuePaused(false)
    const next = !this.data.queuePaused && this.queue.length > 0
    if (!this.host.app.onScreen() && !next) this.meta.unread = true
    this.host.session.activity('stopped')
    this.setStatus(error ? 'error' : 'idle')
    this.contextChanged()
    const said = error ? `Stopped with an error: ${error}` : summarize(this.meta.counts)
    if (next) {
      this.host.app.wentOn(said)
      return this.sendQueued(undefined, sendNow)
    }
    this.host.app.notify('finish', said)
  }

  /**
   * In a routine's run, what the user allowed for the routine is not asked again. The agent hears "once" each time: its
   * own "always" is wider than what the routine keeps (Copilot's for an edit is every later one, anywhere).
   * `again`: asked even so.
   */
  async requestPermission(
    toolName: string,
    input: unknown,
    canAlwaysAllow: boolean,
    signal: AbortSignal,
    options: { again?: boolean; page?: string; job?: PermissionRequest['job'] } = {}
  ): Promise<Decision> {
    const decision = await this.permission(toolName, input, canAlwaysAllow, signal, options)
    return decision === 'given' ? 'allow' : decision
  }

  /** `requestPermission`, with `given` when a routine's allowance answered and no card was shown. */
  private async permission(
    toolName: string,
    input: unknown,
    canAlwaysAllow: boolean,
    signal: AbortSignal,
    { again = false, page, job }: { again?: boolean; page?: string; job?: PermissionRequest['job'] } = {}
  ): Promise<Decision | 'given'> {
    // A command on another environment acts on another site: what a routine was allowed never covers it.
    const ofRoutine = canAlwaysAllow && !job?.environment ? this.host.app.allowance(toolName, input) : undefined
    if (ofRoutine === 'given' && !again) return 'given'
    const request: PermissionRequest = {
      id: randomUUID(),
      sessionId: this.session.id,
      chatId: this.id,
      toolName,
      input,
      canAlwaysAllow: canAlwaysAllow && ofRoutine !== 'never',
      ...(page && { page }),
      ...(job && { job })
    }
    const answer = await this.ask(request, signal, `Needs your approval to use ${toolName}.`)
    if (typeof answer !== 'string') return 'deny'
    if (answer !== 'always' || !ofRoutine) return answer
    this.host.app.allow(toolName, input)
    return 'allow'
  }

  /**
   * The agent's questions in the composer's card, answered with labels (null: skipped, or aborted). `card`: a tool of
   * Renshi's asks with a card of its own drawn from `input` (an `ExtensionAsk`), answered the same way.
   */
  async askQuestions(questions: AgentQuestion[], signal: AbortSignal, toolUseId?: string, card?: { toolName: string; input: unknown }): Promise<string[][] | null> {
    const usable = questions.filter((q) => q.question.trim())
    if (!usable.length) return null
    // A card's tool keeps its own row: the answers are its result.
    const tool = card ? undefined : (toolUseId ?? this.items.findLast((i) => i.kind === 'tool' && i.status === 'running' && ASK_TOOLS.has(i.name))?.id)
    const request: PermissionRequest = {
      id: randomUUID(),
      sessionId: this.session.id,
      chatId: this.id,
      toolName: card?.toolName ?? 'AskUserQuestion',
      input: card?.input,
      canAlwaysAllow: false,
      questions: usable
    }
    const first = usable[0].question
    const response = await this.ask(request, signal, usable.length > 1 ? `Asks you ${usable.length} questions.` : first)
    const answers = typeof response === 'object' && 'answers' in response ? response.answers : null
    // The row of the call that asked keeps the answers (the agent's own copy of them is in its result).
    const item = tool ? this.items.find((i) => i.id === tool) : undefined
    if (item?.kind === 'tool') {
      const input = item.input && typeof item.input === 'object' ? item.input : {}
      this.upsert({ ...item, input: { ...input, questions: usable, renshiAnswers: answers ?? 'skipped' } })
    }
    return answers
  }

  /** Something the agent waits on the user for (a permission, questions): one at a time in the composer's card. */
  private ask(request: PermissionRequest, signal: AbortSignal, notification: string): Promise<AskResponse> {
    return new Promise((resolve) => {
      const finish = (response: AskResponse) => {
        if (!this.permissions.delete(request.id)) return
        this.host.emit.permissionResolved({ sessionId: this.session.id, chatId: this.id, requestId: request.id })
        this.syncWaiting()
        resolve(response)
      }
      this.permissions.set(request.id, { request, resolve: finish })
      signal.addEventListener('abort', () => finish('deny'), { once: true })
      this.host.emit.permission({ sessionId: this.session.id, chatId: this.id, request })
      this.syncWaiting()
      this.host.app.notify('approval', notification)
    })
  }

  // ---- lifecycle -----------------------------------------------------------

  denyAllPermissions() {
    for (const p of [...this.permissions.values()]) p.resolve('deny')
  }

  /** `waiting` and `waitingFor` from the pending requests: the first one is the composer's card. */
  private syncWaiting() {
    const first = this.permissions.values().next().value?.request
    const waiting = !!first
    const what = first && waitingFor(first)
    if (!!this.meta.waiting === waiting && this.meta.waitingFor === what) return
    // The agent asks: the session's activity moves (not when one more request joins the ones waiting).
    if (waiting && !this.meta.waiting) this.host.session.activity('asked')
    this.meta.waiting = waiting
    this.meta.waitingFor = what
    this.touch()
  }

  setStatus(status: ChatMeta['status']) {
    // The timer of the sidebar's "Working 12m": from the turn's start, kept while it runs.
    if (status !== 'running') this.meta.turnStartedAt = undefined
    else if (this.meta.status !== 'running' || !this.meta.turnStartedAt) this.meta.turnStartedAt = Date.now()
    this.meta.status = status
    this.touch()
    this.host.app.activityChanged()
  }

  /** The chat's meta changed: saved with the session's, which the renderer receives. */
  touch() {
    this.host.session.touch()
  }

  /**
   * Sends a message: its text with the attachments where the user put them (`parts`), then every
   * other attached item (the browser's Reply, or one attached while the message was written).
   * Each artifact is numbered: "[Attachment 2: login.png]" in the text, "# Attachment 2 · …" on
   * its section after it.
   */
  async send(parts: MessagePart[], origin: MessageOrigin) {
    const { place } = this.host.session
    if (place) return this.sendFirst(place, parts, origin)
    // While the agent works the message waits its turn (the queue is Renshi's own, the same for every agent).
    if (this.meta.status === 'running') return this.enqueue(parts, origin)
    return this.deliver(parts, { origin })
  }

  /**
   * The first message of a draft: shown at once, then the session is made for it (its rows come under it), then it goes
   * out like any other. When the session cannot be made the chat is empty again, the attachments are back on its next
   * message and the error is the caller's; from there on the message is in the chat, and an error a notice of its turn.
   */
  private async sendFirst(place: NonNullable<ChatHost['session']['place']>, written: MessagePart[], origin: MessageOrigin) {
    if (this.meta.status === 'running') throw new Error('This message is already being sent.')
    const inline = new Set(written.flatMap((p) => ('artifactId' in p ? [p.artifactId] : [])))
    const parts: MessagePart[] = [...written, ...this.attached.filter((id) => !inline.has(id)).map((artifactId) => ({ artifactId }))]
    const artifacts = [...new Set(parts.flatMap((p) => ('artifactId' in p ? [p.artifactId] : [])))].flatMap((id) => this.host.ledger.find(id) ?? [])
    const text = messageWords(parts)
    if (!text && !artifacts.length) throw new Error('Write a message or attach something first.')
    const taken = this.attached.splice(0)
    const itemId = randomUUID()
    this.stopRequested = false
    this.setStatus('running')
    this.write({ id: itemId, kind: 'user', text, ts: Date.now(), artifacts: artifacts.length ? artifacts : undefined, parts: hasInlineAttachments(parts) ? parts : undefined })
    if (taken.length) this.host.ledger.changed()
    try {
      await place(text || artifacts.map(attachableTitle).join(', '), parts)
    } catch (err) {
      this.items.splice(0)
      this.attached.unshift(...taken.filter((id) => !this.attached.includes(id)))
      this.setStatus('idle')
      this.host.ledger.changed()
      this.host.emit.state({ sessionId: this.session.id, chatId: this.id, state: this.state() })
      throw err
    }
    return this.deliver(parts, { own: true, itemId, origin })
  }

  /**
   * The user entered variables the agent asked for (saved already): the agent carries on as after a message, in a new
   * process when a value changed, with a "Set: A, B" notice in the message's place. Names and scopes only, never a value. The
   * draft and the queue stay as they are. While the agent works nothing goes out: the next message's note names them.
   */
  async continueWithVariables(entered: VariableAt[]) {
    const valid = entered.filter(({ key, scope }) => VARIABLE_NAME.test(key) && (scope === 'global' || scope === 'project' || !!scopeEnvironmentId(scope)))
    const set = [...new Map(valid.map((v) => [`${v.scope} ${v.key}`, v])).values()]
    if (!set.length) throw new Error('No variable to continue with.')
    if (this.meta.status === 'running') return
    return this.deliver([], { own: true, resumed: set })
  }

  /**
   * `queued`: a message from the queue, which carries its own attachments (the draft's stay for the draft). Whatever
   * throws before the user's item is written gives the message back: a queued one goes first in the queue again (the
   * error pauses it), a direct one gets its attachments back and rejects, so the composer keeps the draft. `own`: only the attachments in `parts` go,
   * the draft's stay. `itemId`: the message is in the transcript already (`sendFirst`), so no error gives it back.
   * `resumed`: no message, the variables the user entered (`continueWithVariables`). `origin` (a queued one's own):
   * who sent it and with what, counted as `message_sent` once it is in the transcript; none for a retry. `early`: a
   * queued one "Stop and send" stopped the turn for.
   */
  private async deliver(
    parts: MessagePart[],
    {
      queued,
      own = !!queued,
      itemId,
      resumed,
      origin = queued?.origin,
      early = false,
      from = queued?.from
    }: { queued?: QueuedMessage; own?: boolean; itemId?: string; resumed?: VariableAt[]; origin?: MessageOrigin; early?: boolean; from?: MessageFrom } = {}
  ) {
    // A Stop while its session was being made counts.
    if (!itemId) this.stopRequested = false
    const inline = [...new Set(parts.flatMap((p) => ('artifactId' in p ? [p.artifactId] : [])))]
    const ids = own ? inline : [...inline, ...this.attached.filter((id) => !inline.includes(id))]
    const known = ids.flatMap((id) => this.host.ledger.find(id) ?? [])
    const text = messageWords(parts)
    if (!text && !known.length && !resumed && !itemId) {
      if (queued) return this.sendQueued()
      throw new Error('Write a message or attach something first.')
    }
    const taken = own ? [] : this.attached.splice(0)
    const statusBefore = this.meta.status
    /** The turn's opening item is in the transcript (the user's message, or the resumed notice). */
    let opened = !!itemId
    let reachedAgent = false
    // Before its own item is written (a draft's first message is in the transcript already: `itemId`).
    const startsChat = !this.items.slice(this.meta.branch?.items ?? 0).some((i) => i.kind === 'user' && i.id !== itemId)
    const by = origin?.by ?? 'user'
    this.turn = { start: Date.now(), from: this.items.length, by }
    this.setStatus('running')
    try {
      const artifacts = known
      this.host.session.beforeSend(artifacts)
      this.upsert(
        resumed
          ? { id: randomUUID(), kind: 'notice', level: 'info', resumed: true, text: `Set: ${[...new Set(resumed.map((v) => v.key))].join(', ')}`, ts: Date.now() }
          : {
              id: itemId ?? randomUUID(),
              kind: 'user',
              text,
              ts: Date.now(),
              artifacts: artifacts.length ? artifacts : undefined,
              parts: hasInlineAttachments(parts) ? parts : undefined,
              ...(from && { from })
            }
      )
      opened = true
      this.beginTrace(resumed ? undefined : text, artifacts.map(attachableTitle))
      if (origin && !resumed) this.trackSent(origin, { startsChat, queued: !!queued, early, attachments: artifacts.length })
      this.host.session.activity('sent')
      this.host.ledger.markSent(known)
      if (ids.length) this.host.ledger.changed()
      this.host.ledger.sweepDetached()
      if (!resumed) {
        // A message of attachments only is named after them.
        const words = text || artifacts.map(attachableTitle).join(', ')
        this.host.session.adoptTitle(words)
        this.adoptName(words, artifacts.flatMap((a) => attachableKey(a) ?? []))
      }
      this.freezeProfile()
      this.meta.lastActiveAt = Date.now()
      // Shows the session's new activity (and a settled one back in the list).
      this.touch()
      const skills = sessionSkills(this.session)
      const skill = skillTelemetry(text, COMMAND_PREFIX[this.meta.provider], skills)
      if (skill) track('skill_used', { ...this.telemetryIds(), skill, by })
      await this.host.session.beforeFirstSend()
      // What was just picked is on the agent before the message is.
      await this.applying
      await this.resolveModel()
      this.adoptLegacyBriefing()
      const news = this.news()
      if (news.restart) this.restartAgent()
      // Stopped while the setup script was still running: the message never goes out.
      if (this.stopRequested) return this.turnEnded()
      if (!this.runner) this.runner = this.createRunner(news.connectors)
      this.given ??= { connectors: news.connectors, apps: this.appsNow() }
      const command = COMMAND_PREFIX[this.meta.provider] === '/' ? COMMAND.exec(text)?.[1] : undefined
      // The Catch-up notes, in this order (each one updates what the next message compares against).
      const notes = command && OWN_COMMANDS.has(command) ? [] : [this.branchNote(), ...this.catchUp(news, resumed), this.browsers.note(), this.apps.contextNote(), this.host.session.sliceNotes()]
      // The servers this process has: an app item's set names the one that reads the rest.
      const servers = this.given.connectors.servers.map(({ installationId, server, name }) => ({ installationId, server, name }))
      const { prompt, images } = outgoing.outgoingMessage({ parts, attachables: artifacts, appTools: hasAppTools(this.profile), servers, provider: this.meta.provider, notes, command: !!command })
      reachedAgent = true
      await this.runner.send(plainSkillNames(this.meta.provider, prompt, skills.appSkills.map((s) => s.name)), images)
    } catch (err) {
      const message = errorMessage(err)
      if (!opened && !queued) {
        // Nothing went out: the draft keeps its words and pills, the chat its state.
        this.attached.unshift(...taken.filter((id) => !this.attached.includes(id)))
        if (taken.length) this.host.ledger.changed()
        this.turn = undefined
        this.setStatus(statusBefore)
        throw err
      }
      if (!opened && queued) {
        this.queue.unshift(queued)
        this.emitQueue()
      }
      this.turnEnded(message, reachedAgent ? undefined : 'renshi', err instanceof ModelsUnread ? err.logged : message)
    }
  }

  /** A branched chat's first message says where its conversation comes from (`outgoing.branchNote`), once. */
  private branchNote(): string {
    const branch = this.meta.branch
    const note = branch?.note
    if (!branch || !note) return ''
    delete branch.note
    this.host.session.save()
    return outgoing.branchNote(branch.fromName, note.kind === 'handover' ? join(contextDir(this.session), note.file) : undefined)
  }

  /**
   * Sends a message of the transcript again as a new turn (Retry on a stopped or failed turn): its words and the
   * attachments still in the session, in place. Queued while the agent works; the draft's attachments stay in the draft.
   */
  async retry(itemId: string) {
    const item = this.items.find((i) => i.id === itemId)
    if (item?.kind !== 'user') throw new Error('That message is no longer in this chat.')
    const inline = new Set((item.parts ?? []).flatMap((p) => ('artifactId' in p ? [p.artifactId] : [])))
    const parts: QueuedPart[] = [
      ...(item.parts ?? [{ text: item.text }]),
      ...(item.artifacts ?? []).filter((a) => !inline.has(a.id)).map((a) => ({ artifactId: a.id }))
    ].filter((p) => !('artifactId' in p) || !!this.host.ledger.find(p.artifactId))
    if (!parts.some((p) => ('text' in p ? p.text.trim() : true))) throw new Error('Nothing of that message is left to send.')
    if (this.meta.status !== 'running') return this.deliver(parts, { own: true })
    this.queue.push({ id: randomUUID(), parts, createdAt: Date.now() })
    this.host.session.activity('sent')
    this.emitQueue()
    this.host.ledger.changed()
  }

  /**
   * A message made elsewhere than the message box (an app's Ask agent, `apps.ask`): only its own `parts` go, the draft's
   * words and attachments stay in the draft. Queued while the agent works, like any message. Not for a session still
   * being made (a draft): its first message is the message box's.
   */
  async sendOwn(parts: MessagePart[]) {
    if (this.host.session.place) throw new Error('This session has not started yet: write in its message box.')
    const own = parts.filter(queuedPart).filter((p) => !('artifactId' in p) || !!this.host.ledger.find(p.artifactId))
    if (!own.some((p) => ('text' in p ? p.text.trim() : true))) throw new Error('Write a message or attach something first.')
    if (this.meta.status !== 'running') return this.deliver(own, { own: true })
    this.queue.push({ id: randomUUID(), parts: own, createdAt: Date.now() })
    this.host.session.activity('sent')
    this.emitQueue()
    this.host.ledger.changed()
  }

  /** What the user just entered, for `outgoing.resumeNote`. */
  private enteredVariables(resumed: VariableAt[]): outgoing.EnteredVariable[] {
    const { project, environment } = this.session
    const settings = getSettings()
    return resumed.map(({ key, scope }) => {
      const value = resolveVariable(settings, project, environment?.id ?? '', key)
      return { key, place: scopeChoiceLabel(scope, settings.projects[project]), used: 'from' in value && value.from === scope }
    })
  }

  private environmentLabel(): string | undefined {
    const { project, environment } = this.session
    return environment && scopeChoiceLabel(`env:${environment.id}`, getSettings().projects[project])
  }

  /** Whether the next message needs a new agent process (it resumes the conversation) for what only a process can take. */
  private needsNewProcess(connectors: ChatConnectors): boolean {
    // What the agent could not take while it worked.
    if (this.restartPending) return true
    if (!this.runner) return false
    // Every agent (Codex included) gets the variables as its process's environment, and its Playwright connection the
    // secrets. Another connection or key in Settings → Agents: a new process signs in with it.
    if (this.runnerVariables !== this.variablesNow() || this.runnerConnection !== this.host.agent.connection(this.meta.provider)) return true
    // A sign-in changed which connectors it is to have, or the files of its own servers changed (features/mcp-servers).
    if (this.mcp.needsRestart()) return true
    // The user's apps changed, and with them the connectors.
    return !!this.given && this.given.apps !== this.appsNow() && JSON.stringify(this.given.connectors.servers) !== JSON.stringify(connectors.servers)
  }

  /** Set by Stop until the turn ends, so the turn's `turn-end` says the user stopped it (and a message not sent yet stays unsent). */
  private stopRequested = false

  async interrupt() {
    if (this.meta.status !== 'running') return
    track('agent_stopped', this.telemetryIds())
    this.stopRequested = true
    this.denyAllPermissions()
    // Not sent yet (setup script): the turn ends in `deliver` once it sees the flag.
    if (!this.runner) return
    await this.runner.interrupt()
  }

  /** Drops the agent process: the next message starts a new one that resumes the conversation. Its background work ends with it. */
  restartAgent() {
    this.runner?.dispose()
    this.runner = null
    this.restartPending = false
    this.given = undefined
    this.launched = undefined
    this.loaded = undefined
    this.mcp.cleared()
    this.setBackground([])
  }

  /**
   * Changes the agent, its model and options, the permissions or the profile, as far as the model and agent have them
   * (`applyToAgent` gives them to the agent). True when it switched the chat to another profile.
   */
  configure(options: ChatOptionsPatch): boolean {
    const { meta } = this
    if (meta.status === 'running' && (options.profile !== undefined || options.provider !== undefined)) {
      throw new Error('Stop the agent before changing its profile or agent.')
    }
    const before = { provider: meta.provider, model: meta.model, effort: meta.effort, fast: meta.fast, permissionMode: meta.permissionMode }
    if (options.profile && options.profile !== this.profile.id && this.started) {
      throw new Error('A chat keeps the profile it started with. Start a new chat for another profile.')
    }
    if (options.provider && options.provider !== meta.provider) {
      if (meta.providerSessionId) throw new Error('The agent cannot change after the conversation has started.')
      const defaults = agentSwitch(getSettings(), options.provider, agentCatalogs())
      meta.provider = options.provider
      this.liveCommands = undefined
      meta.model = defaults.model
      meta.effort = defaults.effort
      meta.fast = defaults.fast || undefined
    }
    // Clearing the model or effort means the agent's default: the one picked, else the CLI's once read.
    const defaults = () => resolvedDefaults(getSettings(), meta.provider, agentCatalogs())
    if (options.model !== undefined) meta.model = options.model || defaults().model
    if (options.effort !== undefined) meta.effort = options.effort || defaults().effort
    if (options.fast !== undefined) meta.fast = options.fast || undefined
    // The model decides which effort, Fast and Auto it takes. The pickers fit the same way, and say what changed.
    if (options.model !== undefined || options.effort !== undefined || options.fast !== undefined) {
      const effort = meta.effort || defaults().effort
      // A chat on its agent's default (no model yet) is fitted to the model it will run: the one its picker shows.
      const model = chatModel(getSettings(), { provider: meta.provider, model: meta.model || defaults().model })
      const fitted = fitOptions(agentCatalogs(), { provider: meta.provider, model, effort, fast: !!meta.fast })
      meta.effort = fitted.effort
      meta.fast = fitted.fast || undefined
    }
    this.fitPermission(options.permissionMode ?? meta.chosenPermission ?? meta.permissionMode)
    const profile = options.profile && options.profile !== this.profile.id ? options.profile : undefined
    if (profile) this.setProfile(profile)
    this.touch()
    // The agent and the profile decide the servers, and what the chat will start with.
    if (profile || options.provider) {
      this.host.mcpServersChanged()
      this.contextChanged()
    }
    // The other chats' briefings name this one's agent.
    if (meta.provider !== before.provider) this.host.session.briefingsChanged('others')
    const change = {
      model: meta.model !== before.model,
      permissionMode: meta.permissionMode !== before.permissionMode,
      options: meta.effort !== before.effort || !!meta.fast !== !!before.fast,
      restart: profile !== undefined || options.provider !== undefined
    }
    this.applying = Promise.all([this.applying, this.applyToAgent(change)])
    return !!profile
  }

  /**
   * A chat on its agent's default model when none was picked (`model` empty: a routine, an agent's tool, a message sent
   * before the list came) takes the CLI's default once its list is read; no runner is given an empty model. An agent
   * whose models only a chat tells (DeepSeek) picks its own. A read that fails ends the turn in the agent's words.
   */
  private async resolveModel() {
    const { provider } = this.meta
    if (MODELS_FROM_CHATS[provider]) return
    const picked = chatModel(getSettings(), this.meta)
    // A model no list describes while its agent's list is loading: that list says what it takes before it starts. A
    // failed or read list is the answer already (undescribed: no effort or Fast).
    if (picked && agentCatalogs()[provider].state === 'loading' && !modelKnown(agentCatalogs(), provider, picked)) await awaitCatalog(provider)
    if (picked) return
    await refreshCatalog(provider)
    const catalog = agentCatalogs()[provider]
    const { model, effort } = resolvedDefaults(getSettings(), provider, agentCatalogs())
    if (!model) throw new ModelsUnread(provider, catalog.error)
    // No process has the chat yet (or it restarts for the model): set, not configured.
    const fitted = fitOptions(agentCatalogs(), { provider, model: chatModel(getSettings(), { provider, model }), effort: this.meta.effort || effort, fast: !!this.meta.fast })
    Object.assign(this.meta, { model, effort: fitted.effort, fast: fitted.fast || undefined })
    this.fitPermission(this.meta.chosenPermission ?? this.meta.permissionMode)
    this.touch()
  }

  /** Settles once every change so far is on the agent process, or waits for a new one. */
  private applying: Promise<unknown> = Promise.resolve()

  /**
   * Gives the agent process the new settings: on the live process when the agent can (it keeps its background work and,
   * mid-turn, "stop asking me" applies now), else the next message starts a new process with them (resuming the
   * conversation). A running turn is never cut for this.
   */
  private async applyToAgent(change: { model: boolean; permissionMode: boolean; options: boolean; restart: boolean }) {
    if (!change.model && !change.permissionMode && !change.options && !change.restart) return
    const runner = this.runner
    const live = !change.restart && !!runner?.update && (await runner.update({ model: change.model, permissionMode: change.permissionMode, options: change.options }).catch(() => false))
    if (live || runner !== this.runner) return
    if (this.meta.status === 'running') this.restartPending = true
    else this.restartAgent()
  }

  /**
   * Another profile, before the first message (no agent has read a briefing yet). Switched to "No profile" (no browser),
   * the browser goes.
   */
  private setProfile(profile: string) {
    const hadBrowser = this.hasBrowser
    this.meta.profile = profile
    this.knownBrowser = this.hasBrowser
    // The other chats' briefings say whether this one has a browser.
    if (hadBrowser !== this.hasBrowser) this.host.session.briefingsChanged('others')
    if (hadBrowser && !this.hasBrowser) this.browsers.release()
  }

  setUnread(unread: boolean) {
    if (!!this.meta.unread === unread) return
    this.meta.unread = unread
    this.touch()
  }

  /** Names the chat; from now on the name no longer follows its first message. */
  rename(name: string) {
    const trimmed = name.replace(/\s+/g, ' ').trim()
    if (!trimmed) return
    this.meta.autoName = false
    if (trimmed === this.meta.name) return this.touch()
    this.meta.name = trimmed
    this.touch()
    this.host.session.briefingsChanged('all')
  }

  /** A chat still called "Chat n" takes its name from its first message (the keys of the app items it carries first), as sessions do. */
  private adoptName(text: string, keys: string[]) {
    const { meta } = this
    if (!meta.autoName || meta.name !== autoChatName(meta.slot)) return
    meta.name = autoChatName(meta.slot, { keys, prompt: text })
    this.host.session.briefingsChanged('others')
  }

  dispose() {
    // A turn still under way when the chat goes (closed, the window closed, quit) ends there.
    this.endTrace('interrupted')
    this.denyAllPermissions()
    this.restartAgent()
    for (const t of this.throttled.values()) clearTimeout(t)
    clearTimeout(this.contextTimer)
    // Its browsers stay with the session (closing the chat releases them first: Session.retire).
    this.host.agent.closeTools()
    this.browsers.stopUsing()
  }
}
