import { createHash, randomUUID } from 'node:crypto'
import { join } from 'node:path'
import type { AgentCommand, AgentQuestion, BackgroundTask, ContextUsage, PermissionMode, ProviderId, TurnUsage } from '../../shared/core/agents'
import type { ChatData, ChatMeta, ChatOptionsPatch, SessionMeta } from '../../shared/core/sessions'
import type { ChatId } from '../../shared/core/ids'
import type { MessagePart, PermissionRequest, QueuedMessage, TranscriptItem } from '../../shared/core/transcript'
import { autoChatName, chatStarted } from '../../shared/chats'
import { VARIABLE_NAME, resolveVariable, scopeChoiceLabel, scopeEnvironmentId, type VariableAt } from '../../shared/variables'
import { COMMAND_PREFIX, activeConnection, agentSwitch, chatModel, chatPermission, fitOptions, launchOptions, sessionDefaults, toolKind } from '../../features/agents/shared'
import { chatProfile, hasAppTools, isNoProfile, profileTelemetry, withLegacyTools } from '../../shared/profiles'
import { hasInlineAttachments, messageWords } from '../../shared/core/messages'
import { attachableKey, attachableTitle } from '../../shared/attachables'
import * as outgoing from './outgoing'
import { fromReported, listCommands } from './commands'
import { sessionContext, writeSessionContext } from '../sessions/context'
import { ASK_TOOLS, agentCatalogs, causeFromWords, plusUsage, type ReportedCommand, type ReportedServer, type Runner, type RunnerHost, type ToolResult, type TurnErrorCause } from '../../features/agents/main'
import { agentFileServers, ChatApps } from '../../features/apps/main'
import { ChatMcpServers } from '../../features/mcp-servers/main'
import { appRepository, chatBriefing, contextDir, skillsPluginDir, type FolderFacts } from '../sessions/briefing'
import { summarize } from '../../features/findings/main'
import { ChatBrowsers } from '../../features/browsers/main'
import { agentEnv, getSettings, sessionVariableList, sessionVariables } from '../settings'
import type { ChatConnectors, ChatHost, StoredChat } from './host'
import { skillTelemetry } from '../../shared/telemetry'
import { appLog, track } from '../telemetry'
import { queuedIds } from '../sessions/attachables'
import { errorMessage } from '../../shared/core/errors'

type ToolItem = Extract<TranscriptItem, { kind: 'tool' }>


/** Whether the agent's process reports the commands it can run (Codex runs one `codex exec` per turn and reports none). */
const REPORTS_COMMANDS: Record<ProviderId, boolean> = { claude: true, codex: false, copilot: true, deepseek: true }

/**
 * Where the briefing goes: the system prompt, so a stale one needs a new process (it resumes the
 * conversation), or the message, so Codex and the ACP agents get an update note on the next one (features/agents/main/briefing.ts).
 */
const BRIEFING_IN: Record<ProviderId, 'system-prompt' | 'message'> = { claude: 'system-prompt', codex: 'message', copilot: 'system-prompt', deepseek: 'message' }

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

/** How the user answered what the agent waits on: a permission decision, or a question's answers. */
type AskResponse = 'allow' | 'always' | 'deny' | { answers: string[][] }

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
      }
    })
  }

  /** Whether the profile had a browser when last looked at (see syncProfile). */
  private knownBrowser: boolean

  /** Its dealings with the apps: the connector tools allowed for it, the connectors down, the keys check_app asked (features/apps). */
  readonly apps = new ChatApps({
    requestPermission: (toolName, input, canAlwaysAllow, signal) => this.requestPermission(toolName, input, canAlwaysAllow, signal),
    askKeys: (appKey, title, signal) =>
      this.ask({ id: randomUUID(), sessionId: this.session.id, chatId: this.id, toolName: 'check_app', input: undefined, canAlwaysAllow: false, appKey }, signal, title),
    notice: (text) => this.notice('info', text),
    briefingsChanged: () => this.host.session.briefingsChanged('all')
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

  /** The turn in progress, for its usage event: when it started, where its transcript items start, its tokens. */
  private turn?: { start: number; from: number; usage?: TurnUsage }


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
  private enqueue(parts: MessagePart[]) {
    const kept = parts.filter(queuedPart)
    const inline = new Set(kept.flatMap((p) => ('artifactId' in p ? [p.artifactId] : [])))
    const others = this.attached.filter((id) => !inline.has(id) && this.host.ledger.find(id))
    const message: QueuedMessage = { id: randomUUID(), parts: [...kept, ...others.map((artifactId) => ({ artifactId }))], createdAt: Date.now() }
    if (!message.parts.some((p) => ('text' in p ? p.text.trim() : true))) throw new Error('Write a message or attach something first.')
    this.attached.splice(0)
    this.queue.push(message)
    this.host.session.activity('sent')
    this.emitQueue()
    this.host.ledger.changed()
  }

  /** Sends the first queued message (or `id`) when the agent is free. */
  private sendQueued(id?: string) {
    if (this.meta.status === 'running') return
    const index = id ? this.queue.findIndex((m) => m.id === id) : 0
    const message = this.queue[index]
    if (!message) return
    this.queue.splice(index, 1)
    this.emitQueue()
    void this.deliver(message.parts, { queued: message }).catch((err: unknown) => this.turnEnded(errorMessage(err)))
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
    message.parts = next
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
    this.turn = { start: Date.now(), from: this.items.length }
    this.setStatus('running')
  }

  /** Saves the transcript and attachments (debounced). */
  save() {
    this.host.session.saveChat(this.data)
  }

  briefing(): string {
    return chatBriefing(this.session, this.meta, this.folderFacts(), this.connectors().servers)
  }

  /** The session's folder now, for the briefing: its branch and, in the project folder, who else works there. */
  folderFacts(): FolderFacts {
    return this.host.session.folder()
  }

  /** Writes `.context` and the skills plugin for the agent about to start. A chat with "No profile" gets no plugin (its briefing is only what the user set up). */
  prepareContext(): { plugin?: string } {
    const context = writeSessionContext(this.session, this.meta, this.folderFacts(), this.connectors().servers)
    return isNoProfile(this.profile) ? {} : context
  }

  /**
   * The briefing may have changed (another chat opened or closed, the project's settings changed). Claude's
   * and Copilot's system prompt is fixed for the life of its process, so the next message starts a new one that resumes
   * the conversation; Codex only reads the briefing on its first turn, so the next message carries an update note
   * (features/agents/main/codex.ts). Either only when `briefingChanged()` finds the text really differs.
   */
  markBriefingStale() {
    if (this.meta.briefingStale) return
    this.meta.briefingStale = true
    this.host.session.save()
  }

  /**
   * Marked stale and the briefing differs from the one the agent last got. Compared without the project folder's live
   * facts (its branch, the sessions working there), which reach the agent as a note instead (`folderNote`). A stale
   * mark that changed nothing is cleared here.
   */
  briefingChanged(): boolean {
    if (!this.meta.briefingStale) return false
    if (this.briefingHashNow() !== this.meta.briefingHash) return true
    this.briefingDelivered()
    return false
  }

  /** The agent got the current briefing (a new process, Codex's first turn or update note). */
  briefingDelivered() {
    const hash = this.briefingHashNow()
    if (!this.meta.briefingStale && this.meta.briefingHash === hash) return
    this.meta.briefingStale = false
    this.meta.briefingHash = hash
    this.host.session.save()
  }

  private briefingHashNow(connectors: Parameters<typeof chatBriefing>[3] = this.connectors().servers): string {
    return createHash('sha256').update(chatBriefing(this.session, this.meta, { peers: [] }, connectors)).digest('hex')
  }

  /** What the next agent start gives the agent, and what is in the context folder (Context tab). */
  context() {
    return sessionContext(this.session, this.meta, this.folderFacts(), this.connectors().servers)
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
  async approveProjectCode(toolName: string, details: unknown, signal: AbortSignal): Promise<boolean> {
    const mode = this.meta.permissionMode
    if (mode === 'auto' || mode === 'bypass') return true
    const writes = this.host.session.writes()
    const upTo = writes.unallowed(this.projectCodeAllowed ? this.id : undefined)
    if (!upTo) return true
    const decision = await this.requestPermission(toolName, details, true, signal)
    if (decision === 'deny') return false
    writes.allowed(upTo)
    if (decision === 'always') this.projectCodeAllowed = true
    return true
  }

  // ---- RunnerHost ----------------------------------------------------------

  upsert(item: TranscriptItem, opts?: { throttle?: boolean }) {
    const index = this.items.findIndex((i) => i.id === item.id)
    const existing = this.items[index]
    if (!existing) return this.write(item, opts)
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
    if (existing?.kind === 'tool') return this.write(this.ended(existing, result))
    this.write({
      id,
      kind: 'tool',
      name: result.call?.name ?? '',
      input: result.call?.input,
      status: result.status,
      ...(result.output !== undefined && { output: result.output }),
      ts: Date.now(),
      ...(result.parent && { parent: result.parent })
    })
  }

  toolInBackground(id: string) {
    const existing = this.items.find((i) => i.id === id)
    if (existing?.kind === 'tool') return this.write({ ...existing, background: true })
    this.write({ id, kind: 'tool', name: '', input: undefined, status: 'running', ts: Date.now(), background: true })
  }

  /** A tool row with a new status and output; name and input kept unless given. */
  private ended(existing: ToolItem, result: { status: ToolItem['status']; output?: string; call?: { name: string; input: unknown } }): ToolItem {
    return {
      ...existing,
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
    // Saved with the chat at the turn's end (touch).
    if (totals) this.meta.usageTotals = totals
  }

  /** The usage event of a turn that ended: how long, how many tool calls, how it ended, its tokens. Never content. */
  /** `cause`: what a failed turn's error is about, a fixed word (`TurnErrorCause`), never its text. */
  private trackTurn(outcome: 'done' | 'error' | 'interrupted', cause?: TurnErrorCause | 'unknown') {
    const turn = this.turn
    this.turn = undefined
    if (!turn) return
    const { meta } = this
    const { def } = activeConnection(getSettings().connections, meta.provider)
    const usage = turn.usage
    track('agent_turn_ended', {
      agent: meta.provider,
      agent_version: this.host.agent.version(meta.provider),
      model: meta.model,
      effort: launchOptions(getSettings(), agentCatalogs(), meta).effort,
      permissions: meta.permissionMode,
      profile: profileTelemetry(this.profile),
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

  private variablesNow(): string {
    return JSON.stringify(sessionVariables(this.session.project, this.session.environment?.id))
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

  private createRunner(): Runner {
    const mode = this.meta.permissionMode
    this.fitPermission(this.meta.chosenPermission ?? mode)
    if (this.meta.permissionMode !== mode) this.touch()
    this.runnerVariables = this.variablesNow()
    this.runnerConnection = this.host.agent.connection(this.meta.provider)
    this.mcp.started(this.connectors())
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
    return listCommands(meta.provider, session.cwd, session.project, env, live, !isNoProfile(this.profile))
  }

  /** A failed turn's error, with what its agent's version may have to do with it (`ChatAgentHost.errorNote`). */
  private turnError(error: string, cause?: TurnErrorCause) {
    const note = this.host.agent.errorNote(this.meta.provider, error, cause)
    this.upsert({ id: randomUUID(), kind: 'notice', level: 'error', text: error, ts: Date.now(), ...(note && { note }) })
  }

  turnEnded(runnerError?: string, cause?: TurnErrorCause) {
    if (this.meta.status !== 'running') {
      // The agent's process ended between turns (Claude Code's CLI ends after its last result): that turn is closed.
      this.stopRequested = false
      if (runnerError) {
        appLog.error('agent', `${this.meta.provider}: ${runnerError}`)
        this.turnError(runnerError, cause)
        this.host.session.activity('stopped')
        this.setStatus('error')
      }
      return
    }
    // Stopped by the user: the agent reports the cut as an error ("error during execution"), which it is not.
    const stopped = this.stopRequested
    const error = stopped ? undefined : runnerError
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
      appLog.error('agent', `${this.meta.provider}: ${error}`)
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
    if (next) return this.sendQueued()
    this.host.app.notify('finish', error ? `Stopped with an error: ${error}` : summarize(this.meta.counts))
  }

  requestPermission(
    toolName: string,
    input: unknown,
    canAlwaysAllow: boolean,
    signal: AbortSignal
  ): Promise<'allow' | 'always' | 'deny'> {
    const request: PermissionRequest = { id: randomUUID(), sessionId: this.session.id, chatId: this.id, toolName, input, canAlwaysAllow }
    return this.ask(request, signal, `Needs your approval to use ${toolName}.`).then((r) => (typeof r === 'string' ? r : 'deny'))
  }

  async askQuestions(questions: AgentQuestion[], signal: AbortSignal, toolUseId?: string): Promise<string[][] | null> {
    const usable = questions.filter((q) => q.question.trim())
    if (!usable.length) return null
    const tool = toolUseId ?? this.items.findLast((i) => i.kind === 'tool' && i.status === 'running' && ASK_TOOLS.has(i.name))?.id
    const request: PermissionRequest = {
      id: randomUUID(),
      sessionId: this.session.id,
      chatId: this.id,
      toolName: 'AskUserQuestion',
      input: undefined,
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
  async send(parts: MessagePart[]) {
    const { place } = this.host.session
    if (place) return this.sendFirst(place, parts)
    // While the agent works the message waits its turn (the queue is Renshi's own, the same for every agent).
    if (this.meta.status === 'running') return this.enqueue(parts)
    return this.deliver(parts)
  }

  /**
   * The first message of a draft: shown at once, then the session is made for it (its rows come under it), then it goes
   * out like any other. When the session cannot be made the chat is empty again, the attachments are back on its next
   * message and the error is the caller's; from there on the message is in the chat, and an error a notice of its turn.
   */
  private async sendFirst(place: NonNullable<ChatHost['session']['place']>, written: MessagePart[]) {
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
    return this.deliver(parts, { own: true, itemId })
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
   * `resumed`: no message, the variables the user entered (`continueWithVariables`).
   */
  private async deliver(parts: MessagePart[], { queued, own = !!queued, itemId, resumed }: { queued?: QueuedMessage; own?: boolean; itemId?: string; resumed?: VariableAt[] } = {}) {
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
    this.turn = { start: Date.now(), from: this.items.length }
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
              parts: hasInlineAttachments(parts) ? parts : undefined
            }
      )
      opened = true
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
      const skill = skillTelemetry(text, COMMAND_PREFIX[this.meta.provider], getSettings().skills)
      if (skill) track('skill_used', { skill, agent: this.meta.provider })
      await this.host.session.beforeFirstSend()
      // What was just picked is on the agent before the message is.
      await this.applying
      if (this.needsNewProcess()) this.restartAgent()
      // Stopped while the setup script was still running: the message never goes out.
      if (this.stopRequested) return this.turnEnded()
      // A new process is briefed with the folder as it is now: nothing to report.
      const fresh = !this.runner
      if (!this.runner) this.runner = this.createRunner()
      // The Catch-up notes, in this order (each one updates what the next message compares against).
      const notes = [this.branchNote(), this.variablesSetNote(resumed), this.browsers.note(), this.folderNote(fresh), this.host.session.sliceNotes()]
      const { prompt, images } = outgoing.outgoingMessage({ parts, attachables: artifacts, appTools: hasAppTools(this.profile), notes })
      reachedAgent = true
      await this.runner.send(prompt, images)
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
      this.turnEnded(message, reachedAgent ? undefined : 'renshi')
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

  /** The session's variable values when the last message went out (in memory: the first message after a launch only takes a baseline). */
  private variableValues?: Record<string, string>

  /**
   * The variables Catch-up note (`outgoing.variablesSetNote`, or `resumeNote` with what the user just entered), and
   * the values the next one compares against.
   */
  private variablesSetNote(resumed?: VariableAt[]): string {
    const now = sessionVariables(this.session.project, this.session.environment?.id)
    const before = this.variableValues
    this.variableValues = now
    if (!resumed) return outgoing.variablesSetNote(before, now)
    const { project, environment } = this.session
    const settings = getSettings()
    const entered = resumed.map(({ key, scope }) => {
      const value = resolveVariable(settings, project, environment?.id ?? '', key)
      return { key, place: scopeChoiceLabel(scope, settings.projects[project]), used: 'from' in value && value.from === scope }
    })
    const here = environment && scopeChoiceLabel(`env:${environment.id}`, settings.projects[project])
    return outgoing.resumeNote(entered, here, before, now)
  }

  /** The folder as the agent last heard of it (briefing or note), in memory. */
  private folderSeen?: FolderFacts

  /**
   * The folder's Catch-up note (`outgoing.folderNote`), and the facts the next one compares against. The
   * briefing only says how things were when the agent started, and these changes never restart it. `fresh`: a new
   * process, briefed just now.
   */
  private folderNote(fresh: boolean): string {
    const now = this.folderFacts()
    const before = fresh ? undefined : this.folderSeen
    this.folderSeen = now
    return outgoing.folderNote(before, now, this.session.worktree ? 'worktree' : 'folder')
  }

  /**
   * Whether the next message needs a new agent process (it resumes the conversation). Each check runs, whatever the
   * others say: `briefingChanged` clears a stale mark that changed nothing.
   */
  private needsNewProcess(): boolean {
    // What the agent could not take while it worked.
    const pending = this.restartPending
    // A new process reads the current briefing (and reports it delivered). Codex and DeepSeek get an update note instead.
    const briefing = BRIEFING_IN[this.meta.provider] === 'system-prompt' && this.briefingChanged() && !this.checkWaits()
    // Every agent (Codex included) gets the variables as its process's environment, and the briefing only names
    // secrets, so a value the user just entered changes no briefing: a new process resumes with it (its Playwright
    // connection then gets the new secrets too). The Catch-up note tells the agent which ones were set.
    const variables = !!this.runner && this.runnerVariables !== this.variablesNow()
    // Another connection or key in Settings → Agents: a new process signs in with it and resumes.
    const connection = !!this.runner && this.runnerConnection !== this.host.agent.connection(this.meta.provider)
    // A sign-in changed which connectors it is to have, or the files of its own servers changed (features/mcp-servers).
    const servers = !!this.runner && this.mcp.needsRestart()
    return pending || briefing || variables || connection || servers
  }

  /**
   * The briefing changed only in the connectors a check of the MCP servers chose, and the agent has work in the
   * background: the new process waits for that work (`ChatMcpServers.needsRestart`). Any other change of it does not.
   */
  private checkWaits(): boolean {
    const before = this.background.length > 0 && this.mcp.beforeCheck()
    return !!before && this.briefingHashNow(before.servers) === this.meta.briefingHash
  }

  /** Set by Stop until the turn ends, so the turn's `turn-end` says the user stopped it (and a message not sent yet stays unsent). */
  private stopRequested = false

  async interrupt() {
    if (this.meta.status !== 'running') return
    track('agent_stopped', { agent: this.meta.provider })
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
    const before = { model: meta.model, effort: meta.effort, fast: meta.fast, permissionMode: meta.permissionMode }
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
    // Clearing the model or effort means the app's default, never the CLI's.
    if (options.model !== undefined) meta.model = options.model || sessionDefaults(getSettings(), meta.provider).model
    if (options.effort !== undefined) meta.effort = options.effort || sessionDefaults(getSettings(), meta.provider).effort
    if (options.fast !== undefined) meta.fast = options.fast || undefined
    // The model decides which effort, Fast and Auto it takes. The pickers fit the same way, and say what changed.
    if (options.model !== undefined || options.effort !== undefined || options.fast !== undefined) {
      const effort = meta.effort || sessionDefaults(getSettings(), meta.provider).effort
      const fitted = fitOptions(agentCatalogs(), { provider: meta.provider, model: chatModel(getSettings(), meta), effort, fast: !!meta.fast })
      meta.effort = fitted.effort
      meta.fast = fitted.fast || undefined
    }
    this.fitPermission(options.permissionMode ?? meta.chosenPermission ?? meta.permissionMode)
    const profile = options.profile && options.profile !== this.profile.id ? options.profile : undefined
    if (profile) this.setProfile(profile)
    this.touch()
    // The agent and the profile decide the servers.
    if (profile || options.provider) this.host.mcpServersChanged()
    const change = {
      model: meta.model !== before.model,
      permissionMode: meta.permissionMode !== before.permissionMode,
      options: meta.effort !== before.effort || !!meta.fast !== !!before.fast,
      restart: profile !== undefined || options.provider !== undefined
    }
    this.applying = Promise.all([this.applying, this.applyToAgent(change)])
    return !!profile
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
  }

  /** A chat still called "Chat n" takes its name from its first message (the keys of the app items it carries first), as sessions do. */
  private adoptName(text: string, keys: string[]) {
    const { meta } = this
    if (!meta.autoName || meta.name !== autoChatName(meta.slot)) return
    meta.name = autoChatName(meta.slot, { keys, prompt: text })
  }

  dispose() {
    this.denyAllPermissions()
    this.restartAgent()
    for (const t of this.throttled.values()) clearTimeout(t)
    // Its browsers stay with the session (closing the chat releases them first: Session.retire).
    this.host.agent.closeTools()
    this.browsers.stopUsing()
  }
}
