import { spawn, type ChildProcess } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { Readable, Writable } from 'node:stream'
import {
  client,
  methods,
  ndJsonStream,
  PROTOCOL_VERSION,
  RequestError,
  type ClientConnection,
  type ContentBlock,
  type InitializeResponse,
  type LoadSessionResponse,
  type McpServer,
  type RequestPermissionRequest,
  type RequestPermissionResponse,
  type SessionConfigOption,
  type SessionNotification,
  type ToolCallStatus,
  type ToolCallUpdate
} from '@agentclientprotocol/sdk'
import { killTree, spawnable } from '../../../main/platform'
import type { ProviderId } from '../../../shared/core/agents'
import { errorMessage } from '../../../shared/core/errors'
import { fileExtension } from '../../files/shared'
import { NATIVE_IMAGE_TYPES } from '../../uploads/shared'
import { AGENT_NAMES, agentPermission, modelCapabilities, modelLabel } from '../shared'
import type { AcpAgent } from './acp-agents'
import type { AcpLaunch } from './acp-launch'
import { decide, diffInput, matchEffort, matchModel, optionOf, permissionPrompt, stopReasonText, toolOutput, toolRow, writesConfig, type AcpToolRow } from './acp-tools'
import { briefedMessage } from './briefing'
import { agentCatalogs, noteAgentModels, noteConnection } from './catalog'
import type { Runner, RunnerChange, RunnerHost, ToolResult } from './runner'

/** Thrown inside `start` when the chat was disposed meanwhile. */
class Disposed extends Error {}

/**
 * Processes of one agent start one at a time until `initialize` answers: DeepSeek's first start ever creates its
 * profile, which two processes must not do at once.
 */
const starting = new Map<ProviderId, Promise<void>>()

const INITIALIZE_TIMEOUT_MS = 60_000

const rowStatus = (status: ToolCallStatus | null | undefined): 'running' | 'done' | 'error' =>
  status === 'completed' ? 'done' : status === 'failed' ? 'error' : 'running'

/**
 * Drives an agent CLI over the Agent Client Protocol (JSON-RPC on its stdio), configured by its `AcpAgent`
 * descriptor. One process per chat serves its turns; when it exits, the next message starts a new one that resumes the
 * conversation. What the agent can do (resume, MCP servers, images, closing a session) is read from `initialize` and
 * from what it sends, never assumed.
 *
 * The briefing rides on a conversation's first message, as for Codex. Permission requests are decided
 * like Copilot's: the chat's mode, then the user (`decide`), "Allow for this chat" kept here for the process's life.
 */
export class AcpRunner implements Runner {
  private launch: AcpLaunch | null = null
  private child: ChildProcess | null = null
  private conn: ClientConnection | null = null
  private init: InitializeResponse | null = null
  private sessionId: string | null = null
  private options: SessionConfigOption[] = []
  private starting: Promise<void> | null = null
  private disposed = false
  /** The session was created in this process and has had no message yet: the next one carries the briefing. */
  private needsBriefing = false
  /** Aborted while no turn runs (and by Stop), so permission prompts still open resolve as cancelled. */
  private turn = new AbortController()
  /** A prompt is out: its updates are shown until it answers, Stop or not. */
  private prompting = false
  /** Tags this turn's transcript ids where the agent gives none. */
  private turnTag = ''
  /** This turn's tool calls: the agent's name for each and its row (a permission request names only the call). */
  private calls = new Map<string, { raw: string; row: AcpToolRow }>()
  /** The images each of this turn's calls sent so far (`callOutput`). */
  private images = new Map<string, string[]>()
  /** The assistant message being written, until a tool call or the turn's end. */
  private message: { key: string; id: string; text: string } | null = null
  private messages = 0
  /** What "Allow for this chat" covers in this process (`permissionPrompt`'s `remember`). */
  private allowed = new Set<string>()
  private stderr: string[] = []
  /** The connection this process started on: the models it offers are that one's. */
  private startedOn: string | undefined
  private toldNoImages = false
  private toldOld = false

  constructor(
    private host: RunnerHost,
    private agent: AcpAgent,
    private launcher: () => Promise<AcpLaunch>
  ) {
    this.turn.abort()
  }

  private get name() {
    return AGENT_NAMES[this.agent.id]
  }

  /** "DeepSeek V4 Pro" for deepseek-v4-pro: the pickers' name for the model. */
  private modelLabel(model: string): string {
    return modelLabel(agentCatalogs(), this.agent.id, model)
  }

  private modelId(value: string): string | undefined {
    return this.agent.modelId && this.launch ? this.agent.modelId(value, this.launch) : value
  }

  // ---- process -----------------------------------------------------------------

  private async start() {
    const previous = starting.get(this.agent.id) ?? Promise.resolve()
    let release!: () => void
    const mine = new Promise<void>((resolve) => (release = resolve))
    starting.set(this.agent.id, previous.then(() => mine))
    try {
      await previous
      if (this.disposed) throw new Disposed()
      this.startedOn = noteConnection(this.agent.id)
      const launch = await this.launcher()
      if (this.disposed) {
        launch.dispose()
        throw new Disposed()
      }
      this.launch = launch
      this.init = await this.spawn(launch)
      // ACP has no word for the MCP servers' state.
      this.host.setMcpServers('unknown')
      // It has read its launch files (DeepSeek's patch, with the chat's token in its URLs): they go now.
      launch.dispose()
    } finally {
      release()
    }
    await this.openSession()
  }

  /** Starts the process and says hello: its capabilities. */
  private async spawn(launch: AcpLaunch): Promise<InitializeResponse> {
    const s = spawnable(launch.command, launch.args)
    const child = spawn(s.command, s.args, {
      cwd: launch.cwd,
      env: launch.env,
      stdio: ['pipe', 'pipe', 'pipe'],
      windowsHide: true,
      windowsVerbatimArguments: s.windowsVerbatimArguments
    })
    this.child = child
    this.stderr = []
    child.stderr!.setEncoding('utf8')
    child.stderr!.on('data', (chunk: string) => {
      this.stderr.push(...chunk.split(/\r?\n/).filter((line) => line.trim()))
      if (this.stderr.length > 40) this.stderr.splice(0, this.stderr.length - 40)
    })
    child.on('exit', () => {
      if (this.child === child) this.reset()
    })
    const failed = new Promise<never>((_, reject) => {
      child.once('error', reject)
      child.once('exit', (code) => reject(new Error(this.exitMessage(code))))
    })
    failed.catch(() => {})
    const conn = client()
      .onNotification(methods.client.session.update, ({ params }) => this.onUpdate(params))
      .onRequest(methods.client.session.requestPermission, ({ params }) => this.onPermission(params))
      .connect(ndJsonStream(Writable.toWeb(child.stdin!) as WritableStream<Uint8Array>, Readable.toWeb(child.stdout!) as ReadableStream<Uint8Array>))
    this.conn = conn
    let timer: NodeJS.Timeout | undefined
    try {
      return await Promise.race([
        // fs/*, terminal/* and elicitation are not offered: the agent works on the files and shells itself.
        conn.agent.request(methods.agent.initialize, { protocolVersion: PROTOCOL_VERSION, clientCapabilities: {} }),
        failed,
        new Promise<never>((_, reject) => (timer = setTimeout(() => reject(new Error(`${this.name} did not answer when it started.`)), INITIALIZE_TIMEOUT_MS)))
      ])
    } finally {
      clearTimeout(timer)
    }
  }

  /** The conversation: resumed when the chat has one and the agent can, else a new one with the briefing. */
  private async openSession() {
    const { launch, conn, init } = this
    if (!launch || !conn || !init) throw new Error(`${this.name} did not start.`)
    const caps = init.agentCapabilities
    const servers: McpServer[] =
      launch.mcp === 'session' ? launch.servers.map((s) => ({ type: 'http', name: s.name, url: s.url, headers: [] })) : []
    if (!this.toldOld && servers.length && !caps?.mcpCapabilities?.http) {
      this.toldOld = true
      this.host.notice('error', `This version of ${this.name} is too old for Renshi: update it in Settings → Agents.`)
    }
    const previous = this.host.chat.providerSessionId
    if (previous && !(await this.reopen(previous, servers))) {
      this.host.notice('info', `${this.name} could not reopen this conversation: it continues without its earlier messages.`)
    }
    if (!this.sessionId) {
      const created = await conn.agent.request(methods.agent.session.new, { cwd: launch.cwd, mcpServers: servers })
      this.sessionId = created.sessionId
      this.needsBriefing = true
      this.options = created.configOptions ?? []
    }
    if (this.disposed) throw new Disposed()
    await this.applyModel()
    noteAgentModels(this.agent.id, this.options, (value) => this.modelId(value), this.startedOn)
  }

  /**
   * Reopens the chat's conversation in this process: `session/resume` keeps it without replaying it, `session/load`
   * replays it (outside a prompt, so nothing of it is shown). False when the agent can do neither or refuses (not
   * resumable, another folder, unknown, whatever its error code): the conversation goes on in a new session.
   */
  private async reopen(sessionId: string, servers: McpServer[]): Promise<boolean> {
    const { conn, launch, init } = this
    const caps = init?.agentCapabilities
    if (!conn || !launch || !(caps?.sessionCapabilities?.resume || caps?.loadSession)) return false
    try {
      let options: SessionConfigOption[] | null | undefined
      if (caps.sessionCapabilities?.resume) {
        const resumed = await conn.agent.request(methods.agent.session.resume, { sessionId, cwd: launch.cwd, mcpServers: servers })
        options = resumed.configOptions
      } else {
        const loaded: LoadSessionResponse | null = await conn.agent.request(methods.agent.session.load, { sessionId, cwd: launch.cwd, mcpServers: servers })
        options = loaded?.configOptions
      }
      this.sessionId = sessionId
      this.needsBriefing = false
      this.options = options ?? []
      return true
    } catch (err) {
      if (this.disposed) throw new Disposed()
      // A process that went away is not a refusal.
      if (!(err instanceof RequestError) || conn.signal.aborted) throw err
      return false
    }
  }

  /** Puts the session on the chat's model and effort, through the agent's config options (a resumed one keeps its own). */
  private async applyModel(): Promise<boolean> {
    const { launch } = this
    if (!launch) return false
    const model = optionOf(this.options, 'model')
    // On the CLI's default: the chat records the model the agent started on.
    if (model && !launch.model) {
      const current = typeof model.currentValue === 'string' ? this.modelId(model.currentValue) : undefined
      if (current) {
        launch.model = current
        this.host.adoptModel(current)
      }
    } else if (model) {
      const match = matchModel(model, launch.model, (value) => this.modelId(value))
      if (!match.found) {
        const ids = match.offered.join(', ')
        this.host.notice('error', `${this.name} does not offer the model "${launch.model}" to this account.${ids ? ` Available: ${ids}.` : ''}`)
      } else if (match.value && !(await this.setOption(model.id, match.value))) return false
    }
    return this.applyEffort()
  }

  /** Puts the session on the chat's effort, fitted to the levels the agent offers for the model (no option: it has none). */
  private async applyEffort(): Promise<boolean> {
    const { launch } = this
    if (!launch) return false
    const effort = optionOf(this.options, 'thought_level')
    // None picked: the agent's own level stays.
    if (effort && launch.effort) {
      const match = matchEffort(effort, launch.effort, modelCapabilities(agentCatalogs(), this.agent.id, launch.model).defaultEffort)
      if (match.stepped) {
        this.host.notice('info', `${this.modelLabel(launch.model)} does not take the "${launch.effort}" reasoning effort (it takes ${match.offered.join(', ')}): using "${match.stepped}".`)
      }
      if (match.value && !(await this.setOption(effort.id, match.value))) return false
    }
    return true
  }

  private async setOption(configId: string, value: string): Promise<boolean> {
    if (!this.conn || !this.sessionId) return false
    try {
      const { configOptions } = await this.conn.agent.request(methods.agent.session.setConfigOption, { sessionId: this.sessionId, configId, value })
      this.options = configOptions
      return true
    } catch (err) {
      console.warn(`${this.name} refused ${configId} = ${value}:`, errorMessage(err))
      return false
    }
  }

  private exitMessage(code: number | null): string {
    const tail = this.stderr.slice(-6).join('\n')
    return `${this.name} stopped unexpectedly${code !== null ? ` (exit code ${code})` : ''}.${tail ? `\n${tail}` : ''}`
  }

  /** Forgets the process (it exited or failed to start): the next message starts a new one and resumes. */
  private reset() {
    const { conn, child, launch } = this
    this.conn = null
    this.child = null
    this.launch = null
    this.init = null
    this.sessionId = null
    this.options = []
    this.allowed.clear()
    this.turn.abort()
    this.host.setMcpServers(null)
    conn?.close()
    if (child) killTree(child)
    launch?.dispose()
  }

  // ---- turns -------------------------------------------------------------------

  async send(text: string, images: string[] = []) {
    if (!this.sessionId) {
      this.starting ??= this.start().finally(() => (this.starting = null))
      try {
        await this.starting
      } catch (err) {
        if (this.disposed || err instanceof Disposed) return
        this.reset()
        throw err
      }
    }
    if (this.disposed) return
    const { conn, sessionId } = this
    if (!conn || !sessionId) throw new Error(`${this.name} did not start.`)
    const prompt: ContentBlock[] = [{ type: 'text', text: briefedMessage(this.host, text, this.needsBriefing) }, ...this.imageBlocks(images)]
    if (this.needsBriefing) {
      // Saved only now: a process that ends before its first message leaves nothing to resume without the briefing.
      this.needsBriefing = false
      this.host.setProviderSessionId(sessionId)
      this.host.briefingDelivered()
    }
    const turn = new AbortController()
    this.turn = turn
    this.turnTag = randomUUID().slice(0, 8)
    this.calls.clear()
    this.message = null
    this.prompting = true
    void this.runTurn(conn, sessionId, prompt, turn)
  }

  /** The images as image blocks when the agent takes them for this model; else their paths only (named in the text). */
  private imageBlocks(images: string[]): ContentBlock[] {
    if (!images.length) return []
    if (!this.init?.agentCapabilities?.promptCapabilities?.image) {
      if (!this.toldNoImages) this.host.notice('info', `${this.launch ? this.modelLabel(this.launch.model) : 'This model'} does not take images: ${this.name} gets their paths only.`)
      this.toldNoImages = true
      return []
    }
    return images.flatMap((path): ContentBlock[] => {
      const mimeType = NATIVE_IMAGE_TYPES[fileExtension(path)]
      if (!mimeType) return []
      try {
        return [{ type: 'image', mimeType, data: readFileSync(path).toString('base64') }]
      } catch {
        return []
      }
    })
  }

  private async runTurn(conn: ClientConnection, sessionId: string, prompt: ContentBlock[], turn: AbortController) {
    let error: string | undefined
    try {
      const { stopReason } = await conn.agent.request(methods.agent.session.prompt, { sessionId, prompt })
      error = stopReasonText(stopReason, this.name)
    } catch (err) {
      if (conn.signal.aborted) {
        // The process went away mid-turn: its last words, then a new process at the next message.
        const child = this.child
        if (child && child.exitCode === null) await new Promise((resolve) => setTimeout(resolve, 500))
        error = this.exitMessage(child?.exitCode ?? null)
        if (this.conn === conn) this.reset()
      } else {
        const message = errorMessage(err).replace(/^Internal error:\s*/i, '').replace(/^turn failed:\s*/i, '')
        error = this.agent.errorText?.(message, this.launch ?? undefined) ?? message
      }
    } finally {
      turn.abort()
      this.prompting = false
      this.images.clear()
      if (!this.disposed) {
        this.closeMessage()
        this.host.turnEnded(error)
      }
    }
  }

  private closeMessage() {
    const message = this.message
    this.message = null
    if (message) this.host.upsert({ id: message.id, kind: 'assistant', text: message.text, ts: Date.now(), streaming: false })
  }

  private onUpdate({ sessionId, update }: SessionNotification) {
    if (this.disposed || sessionId !== this.sessionId) return
    // Outside a prompt: a replayed conversation, or nothing anyone waits for.
    const live = this.prompting
    switch (update.sessionUpdate) {
      case 'agent_message_chunk': {
        if (!live || update.content.type !== 'text') return
        const key = update.messageId ?? `m${this.messages}`
        if (this.message?.key !== key) {
          this.closeMessage()
          this.messages++
          this.message = { key, id: update.messageId ?? `${this.turnTag}-${key}`, text: '' }
        }
        this.message.text += update.content.text
        if (this.message.text.trim()) this.host.upsert({ id: this.message.id, kind: 'assistant', text: this.message.text, ts: Date.now(), streaming: true }, { throttle: true })
        return
      }
      case 'tool_call': {
        if (!live) return
        this.closeMessage()
        const raw = update.name || update.title
        const row = this.row(update)
        this.calls.set(update.toolCallId, { raw, row })
        const status = rowStatus(update.status)
        if (status === 'running') this.host.upsert({ id: update.toolCallId, kind: 'tool', name: row.name, input: row.input, status, ts: Date.now() })
        else this.host.toolEnded(update.toolCallId, { status, ...this.callOutput(update), call: { name: row.name, input: row.input } })
        if (row.background) this.host.toolInBackground(update.toolCallId)
        return
      }
      case 'tool_call_update': {
        if (!live) return
        const call = this.calls.get(update.toolCallId)
        // A title or input sent later (agents that fill them in as the call goes) renames the row.
        const row = update.title || update.rawInput !== undefined
          ? this.row({ ...update, title: update.title ?? call?.raw ?? '', rawInput: update.rawInput ?? call?.row.input })
          : call?.row
        if (row && row !== call?.row) this.calls.set(update.toolCallId, { raw: update.name || update.title || call?.raw || '', row })
        const input = diffInput(row?.input, update.content) ?? (row !== call?.row ? row?.input : undefined)
        // An empty name or no input keeps what the row shows.
        const name = row && row !== call?.row ? row.name : ''
        const status = update.status ? rowStatus(update.status) : 'running'
        const { output, images } = this.callOutput(update)
        if (status === 'running') this.host.upsert({ id: update.toolCallId, kind: 'tool', name, input, status, ...(output !== undefined && { output }), ts: Date.now() })
        else this.host.toolEnded(update.toolCallId, { status, output, images, ...((name || input !== undefined) && { call: { name, input } }) })
        return
      }
      case 'usage_update':
        if (update.size > 0) this.host.setContextUsage({ used: update.used, window: update.size })
        return
      case 'config_option_update':
        this.options = update.configOptions
        return
      case 'available_commands_update':
        this.host.setCommands(
          update.availableCommands.map((c) => ({ name: c.name, description: c.description, argumentHint: c.input?.hint, kind: 'command', source: 'builtin' }))
        )
        return
      default:
        // Thoughts, plans, the session's title, a replayed user message: not shown.
        return
    }
  }

  /** A call's output in this update, with the images of its latest update that had any: the last one may not repeat them. */
  private callOutput(update: Pick<ToolCallUpdate, 'toolCallId' | 'content' | 'rawOutput'>): Pick<ToolResult, 'output' | 'images'> {
    const { output, images } = toolOutput(update)
    if (images) this.images.set(update.toolCallId, images)
    return { output, images: this.images.get(update.toolCallId) }
  }

  /** The row of a tool call as the agent describes it (in `tool_call`, a later `tool_call_update`, or a permission request). */
  private row(call: Pick<ToolCallUpdate, 'name' | 'kind' | 'rawInput' | 'locations'> & { title: string }): AcpToolRow {
    return toolRow(
      { title: call.title, name: call.name, kind: call.kind ?? undefined, rawInput: call.rawInput, locations: call.locations ?? undefined },
      this.agent.toolNames
    )
  }

  /** One of the app's servers or connectors this process was given (by the name the agent gives it): their tools ask the user themselves. */
  private ownTool(raw: string): boolean {
    const server = /^mcp__(.+?)__/.exec(raw)?.[1]
    const named = (name: string) => this.agent.serverName?.(name) ?? name
    return !!server && !!this.launch?.servers.some((s) => named(s.name) === server)
  }

  private async onPermission(params: RequestPermissionRequest): Promise<RequestPermissionResponse> {
    const pick = (kind: 'allow' | 'reject'): RequestPermissionResponse => {
      // Once only: "Allow for this chat" is kept here, never as the agent's own lasting grant.
      const option = params.options.find((o) => o.kind === `${kind}_once`) ?? params.options.find((o) => o.kind.startsWith(kind))
      return option ? { outcome: { outcome: 'selected', optionId: option.optionId } } : { outcome: { outcome: 'cancelled' } }
    }
    const { toolCall } = params
    const known = this.calls.get(toolCall.toolCallId)
    const raw = known?.raw ?? (toolCall.name || toolCall.title || 'tool')
    const row = known?.row ?? this.row({ ...toolCall, title: raw })
    const prompt = permissionPrompt(row, raw)
    const signal = this.turn.signal
    const facts = {
      mode: agentPermission(this.agent.id, this.host.chat.permissionMode),
      ownTool: this.ownTool(raw),
      readRoots: this.launch?.readRoots ?? [],
      roots: this.launch?.roots ?? [],
      cwd: this.host.session.cwd,
      turnRunning: !signal.aborted,
      remembered: this.allowed.has(prompt.remember),
      plugin: this.launch?.skillsDir && dirname(this.launch.skillsDir)
    }
    const decision = decide(row, facts)
    if (decision !== 'ask') return pick(decision)
    // An edit to an agent's config or the plugin is allowed once: "Allow for this chat" would approve the next unasked.
    const answer = await this.host.requestPermission(prompt.name, prompt.input, !writesConfig(row, facts), signal)
    if (signal.aborted) return { outcome: { outcome: 'cancelled' } }
    if (answer === 'always') this.allowed.add(prompt.remember)
    return pick(answer === 'deny' ? 'reject' : 'allow')
  }

  async interrupt() {
    const { conn, sessionId } = this
    this.turn.abort()
    if (conn && sessionId) await conn.agent.notify(methods.agent.session.cancel, { sessionId }).catch(() => {})
  }

  async update(change: RunnerChange): Promise<boolean> {
    const { launch } = this
    // Nothing running: the next process starts with the chat's settings. One being prepared may have read the old ones.
    if (!launch) return !this.starting
    if (change.permissionMode) {
      // Live when the mode's variables stay the same; `decide` reads the mode each time.
      const next = this.agent.env({ ...launch, permissionMode: this.host.chat.permissionMode })
      if (JSON.stringify(next) !== JSON.stringify(launch.agentVariables)) return false
    }
    if (change.model && this.agent.restartOn?.model) return false
    if (change.model || change.options) {
      launch.model = this.host.chat.model || launch.model
      launch.effort = this.host.chat.effort || launch.effort
      // Before the session opens, opening it applies them (`openSession`).
      if (!this.sessionId) return true
      return change.model ? this.applyModel() : this.applyEffort()
    }
    return true
  }

  dispose() {
    this.disposed = true
    this.turn.abort()
    this.host.setMcpServers(null)
    const { conn, child, launch, sessionId, init } = this
    this.conn = null
    this.child = null
    this.launch = null
    this.sessionId = null
    void (async () => {
      if (conn && sessionId && init?.agentCapabilities?.sessionCapabilities?.close) {
        await Promise.race([
          conn.agent.request(methods.agent.session.close, { sessionId }).catch(() => {}),
          new Promise((resolve) => setTimeout(resolve, 2000))
        ])
      }
      conn?.close()
      child?.stdin?.end()
      if (child) setTimeout(() => killTree(child), 3000).unref()
      launch?.dispose()
    })()
  }
}
