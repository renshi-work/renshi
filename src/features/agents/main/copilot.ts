import { statSync } from 'node:fs'
import { basename, join, resolve } from 'node:path'
import { containedPath } from '../../../main/platform'
import type {
  CopilotClient,
  CopilotSession,
  MCPServerConfig,
  MessageOptions,
  Model,
  PermissionRequest,
  PermissionRequestResult,
  ResumeSessionOptions,
  SessionEvent
} from '@microsoft/copilot-sdk'
import { APP_SERVER_TIMEOUT_S, CONNECTOR_TIMEOUT_S, chatMcpServers, type AppServer } from '../../../shared/core/app-servers'
import type { AgentCommand, BackgroundTask, PermissionMode } from '../../../shared/core/agents'
import { isNoProfile } from '../../../shared/core/no-profile'
import { fileExtension } from '../../files/shared'
import { NATIVE_IMAGE_TYPES } from '../../uploads/shared'
import { agentPermission, fitEffort, launchOptions, sessionDefaults } from '../shared'
import { copilotClient, stopCopilotClient } from './copilot-cli'
import { COPILOT_PAGES, CopilotPages, copilotWholeResult } from './copilot-pages'
import { writesAgentConfig, writesInside } from './agent-config'
import { agentCatalogs } from './catalog'
import { agentsHost } from './host'
import { PageAsking } from './page-asking'
import type { ReportedServer, Runner, RunnerChange, RunnerConnectors, RunnerHost } from './runner'
import { runnablePath, startFailure } from './status'
import type { TurnErrorCause } from './tested-versions'
import { copilotToolResult, copilotToolRow } from './tool-rows'
import { withTimeout } from '../../../shared/core/async'
import { errorMessage } from '../../../shared/core/errors'

type CopilotTask = Awaited<ReturnType<CopilotSession['rpc']['tasks']['list']>>['tasks'][number]

/**
 * What the strip lists from Copilot's `tasks.list()`: background tasks still at work. A finished background agent
 * stays `idle` (waiting for a follow-up message it may never get) and is left out; an `idle` shell is a live process
 * waiting for input, so it stays.
 */
export function copilotBackground(tasks: CopilotTask[], now = Date.now()): BackgroundTask[] {
  const live = (t: CopilotTask) => t.status === 'running' || (t.type === 'shell' && t.status === 'idle')
  return tasks
    .filter((t) => live(t) && t.executionMode !== 'sync')
    .map((t) => {
      const startedAt = Date.parse(t.startedAt) || now
      if (t.type === 'shell') return { id: t.id, kind: 'shell', description: t.description || t.command, startedAt }
      if (t.type === 'agent') return { id: t.id, kind: 'agent', description: t.displayName || t.description, startedAt, toolUseId: t.toolCallId }
      return { id: t.id, kind: 'other', description: t.description, startedAt }
    })
}

/** The app's own servers and the installed apps' connectors in Copilot's config, with their timeouts (in ms). */
export function copilotMcpServers(servers: Partial<Record<AppServer, string>>, connectors: Pick<RunnerConnectors, 'servers'>): Record<string, MCPServerConfig> {
  const config: Record<string, MCPServerConfig> = {}
  for (const [name, url] of Object.entries(servers) as Array<[AppServer, string]>) {
    const timeout = APP_SERVER_TIMEOUT_S[name]
    config[name] = { type: 'http', url, ...(timeout && { timeout: timeout * 1000 }) }
  }
  // Their Ask tools wait for the user in the app.
  // `deferTools: 'never'` (an app's server that says `always`) is in the runtime's config (generated/rpc.d.ts), not yet in
  // the SDK's own type; the SDK sends the config as it is (`toWireMcpServers`).
  for (const c of connectors.servers) config[c.name] = { type: 'http', url: c.url, timeout: CONNECTOR_TIMEOUT_S * 1000, ...(c.always && ({ deferTools: 'never' } as object)) }
  return config
}

type CopilotServer = Awaited<ReturnType<CopilotSession['rpc']['mcp']['list']>>['servers'][number]

/** Where Copilot says a server comes from; one it names no source for was given by Renshi. */
const SERVER_FROM: Record<string, ReportedServer['from']> = { user: 'user', workspace: 'project', plugin: 'plugin', managed: 'organization' }
const SERVER_STATUS: Record<string, ReportedServer['status']> = {
  connected: 'connected',
  failed: 'failed',
  'needs-auth': 'needs-sign-in',
  pending: 'connecting',
  disabled: 'off'
}

/**
 * Copilot's `mcp.list()` in Renshi's shape (`stopped` and `not_configured` say nothing of the server); `tools`: the counts
 * known; `leftOut`: the names Renshi keeps out of the chat. A plugin's are not listed. One of the user's own has such a name
 * only when Copilot could not say which were a plugin's (`copilotBrowserServers`): it stays, as turned off by Renshi.
 */
export function copilotReported(servers: CopilotServer[], tools: ReadonlyMap<string, number>, leftOut: readonly string[] = []): ReportedServer[] {
  const isLeftOut = (s: CopilotServer) => leftOut.includes(s.name)
  return servers.filter((s) => !(isLeftOut(s) && (s.source === 'plugin' || s.sourcePlugin))).map((s) => {
    const status = isLeftOut(s) ? 'off' : (SERVER_STATUS[s.status] ?? 'unknown')
    const count = status === 'connected' ? tools.get(s.name) : undefined
    return {
      name: s.name,
      status,
      ...(isLeftOut(s) && { offByRenshi: true as const }),
      ...(count !== undefined && { tools: count }),
      ...(s.error && { error: s.error }),
      from: SERVER_FROM[s.source ?? ''] ?? 'agent',
      ...(s.url && { url: s.url })
    }
  })
}

/** GitHub's own plugins that drive the user's real browser or computer, which they may have turned on in their Copilot. */
const GITHUB_BROWSER_PLUGINS = ['browser-use', 'computer-use']

/**
 * Those plugins' skills, all of them: `activate` and `doctor` would have the agent repair what is off. By full name, which
 * leaves a `browser-use` skill of the user's own alone.
 */
const GITHUB_BROWSER_SKILLS = ['browser-use:browser-use', 'browser-use:activate', 'browser-use:deactivate', 'browser-use:doctor', 'computer-use:computer-use']

/** How long a chat's start waits for `mcp.discover` (some 20 ms in practice): the call itself has no deadline. */
const DISCOVER_TIMEOUT_MS = 3000

/**
 * The MCP servers those plugins bring, to leave out of this session (never started, no error): found by the plugin they
 * come from, since the user may have added a server of the same name themselves, which stays. The plugins' own names when
 * Copilot cannot say, or not in time.
 */
export async function copilotBrowserServers(client: Pick<CopilotClient, 'rpc'>, cwd: string): Promise<string[]> {
  try {
    const { servers } = await withTimeout(client.rpc.mcp.discover({ workingDirectory: cwd }), DISCOVER_TIMEOUT_MS, 'Listing the MCP servers')
    return servers.filter((s) => s.sourcePlugin && GITHUB_BROWSER_PLUGINS.includes(s.sourcePlugin)).map((s) => s.name)
  } catch {
    return GITHUB_BROWSER_PLUGINS
  }
}

/** Long enough for any turn: the wait ends with the turn (idle), an abort or the runtime exiting. */
const TURN_TIMEOUT_MS = 7 * 24 * 60 * 60 * 1000

/** What Copilot says an error is about, by its `errorType` (an open list; `query` and others may be its version). */
const ERROR_CAUSE: Partial<Record<string, TurnErrorCause>> = {
  authentication: 'account',
  authorization: 'account',
  policy: 'account',
  quota: 'limit',
  rate_limit: 'limit',
  context_limit: 'limit'
}

/** The effort to ask of a model as the signed-in CLI lists it: fitted to its levels, undefined when it has none. */
export function copilotEffort(info: Model, effort: string): string | undefined {
  const efforts = info.supportedReasoningEfforts ?? []
  const takes = info.capabilities.supports?.reasoningEffort ?? efforts.length > 0
  if (!takes) return undefined
  return fitEffort({ efforts, defaultEffort: info.defaultReasoningEffort }, effort)
}

/** Thrown inside `start` when the chat was disposed meanwhile. */
class Disposed extends Error {}

/** Whether every path (relative ones against `cwd`) really lies inside one of `roots`, links resolved on both sides. */
function allInside(paths: (string | undefined)[], roots: string[], cwd: string): boolean {
  const given = paths.filter((p): p is string => !!p)
  return given.length > 0 && given.every((path) => roots.some((root) => containedPath(root, resolve(cwd, path), { real: true, allowRoot: true })))
}

/** Every file a write request touches: the one it names, where that really goes, and each of its `fileEdits` (one request may edit several). */
export function writtenPaths(request: PermissionRequest): (string | undefined)[] {
  if (request.kind !== 'write') return []
  return [request.fileName, request.resolvedPath, ...(request.fileEdits ?? []).flatMap((edit) => [edit.before?.path, edit.after?.path])]
}

/**
 * The requests Copilot runs without asking the user, like Claude Code: never one a managed policy wants a person to
 * answer; the app's own servers it was given (the settings tools ask the user themselves); everything in Full access;
 * reads inside the session folder, the app repository (with any profile, "No profile" included) or the `renshi` plugin
 * (`plugin`: its skills' references, outside the working folder and never written unasked); and in Auto-accept
 * edits (Auto included: Copilot has none) a write inside the session folder or, with a profile, the app repository,
 * except into an agent's config there (`writesAgentConfig`), every file it edits counted (`writtenPaths`). Paths are
 * judged by where they really go (`..` and links resolved, the file itself may not exist yet); a request to leave the
 * sandbox is asked unless Full access.
 */
export function approvedWithoutAsking(
  request: PermissionRequest,
  context: { mode: PermissionMode; servers: Set<string>; cwd: string; appRepository?: string; noProfile?: boolean; plugin?: string }
): boolean {
  if ('managedApprovalRequired' in request && request.managedApprovalRequired) return false
  const mode = agentPermission('copilot', context.mode)
  if (request.kind === 'mcp' && context.servers.has(request.serverName)) return true
  if (mode === 'bypass') return true
  if ('requestSandboxBypass' in request && request.requestSandboxBypass) return false
  const { cwd, appRepository, noProfile, plugin } = context
  const repository = appRepository ? [appRepository] : []
  if (request.kind === 'read') return allInside([request.path, request.resolvedPath], [cwd, ...repository, ...(plugin ? [plugin] : [])], cwd)
  if (request.kind !== 'write' || mode !== 'acceptEdits') return false
  const written = writtenPaths(request)
  if (writesAgentConfig(written, [cwd, ...repository], cwd)) return false
  return allInside(written, [cwd, ...(noProfile ? [] : repository)], cwd)
}

/**
 * What a rejected `sendAndWait` means. A turn we stopped (Stop, dispose) ends quietly with its process. Anything else
 * is an RPC that failed (model errors come as `session.error` events), whatever its wording: shown, and the process
 * forgotten so the next message starts a new one and resumes (a needless reset only costs a resume).
 */
export function copilotTurnFailure(err: unknown, aborted: boolean): { error: string | undefined; reset: boolean } {
  if (aborted) return { error: undefined, reset: false }
  return { error: errorMessage(err), reset: true }
}

/** A permission request as the prompt shows it: a familiar tool name and input. */
export function permissionPrompt(request: PermissionRequest): { name: string; input: unknown; canAlwaysAllow: boolean } {
  switch (request.kind) {
    case 'shell':
      return {
        name: 'Bash',
        input: { command: request.fullCommandText, description: request.intention },
        canAlwaysAllow: request.canOfferSessionApproval
      }
    case 'write': {
      const others = [...new Set(writtenPaths(request))].filter((path) => path && path !== request.fileName)
      return {
        name: 'Edit',
        // `changes`: every other file it writes, for what judges the request by its files (a routine's allowances).
        input: { file_path: request.fileName, diff: request.diff, description: request.intention, ...(others.length && { changes: others.map((path) => ({ path })) }) },
        canAlwaysAllow: request.canOfferSessionApproval
      }
    }
    case 'read':
      return { name: 'Read', input: { file_path: request.path, description: request.intention }, canAlwaysAllow: false }
    case 'url':
      return { name: 'WebFetch', input: { url: request.url, description: request.intention }, canAlwaysAllow: true }
    case 'mcp':
      return { name: `mcp__${request.serverName}__${request.toolName}`, input: request.args, canAlwaysAllow: true }
    case 'memory':
      return { name: 'Memory', input: { fact: request.fact, reason: request.reason }, canAlwaysAllow: false }
    case 'custom-tool':
      return { name: request.toolName, input: request.args, canAlwaysAllow: false }
    default:
      return { name: request.kind, input: request, canAlwaysAllow: false }
  }
}

/** What "Allow for this chat" remembers, for this agent process only (never `approve-permanently`). */
function sessionApproval(request: PermissionRequest): PermissionRequestResult {
  switch (request.kind) {
    case 'shell':
      return {
        kind: 'approve-for-session',
        approval: { kind: 'commands', commandIdentifiers: request.commands.map((c) => c.identifier) }
      }
    case 'write':
      return { kind: 'approve-for-session', approval: { kind: 'write' } }
    case 'mcp':
      return { kind: 'approve-for-session', approval: { kind: 'mcp', serverName: request.serverName, toolName: request.toolName } }
    case 'url':
      try {
        return { kind: 'approve-for-session', domain: new URL(request.url).hostname }
      } catch {
        return { kind: 'approve-once' }
      }
    default:
      return { kind: 'approve-once' }
  }
}

/**
 * Drives the GitHub Copilot CLI installed on this machine through the Copilot SDK, signed in
 * with the account `copilot login` saved (a Copilot seat). One CLI process per chat serves its
 * turns; when it exits, the next message starts a new one that resumes the conversation.
 *
 * The user's Copilot setup stays in effect (`~/.copilot` MCP servers, instructions, skills,
 * plugins but GitHub's browser ones, and the project's `.mcp.json` / `.github` files through config discovery); the app's
 * MCP servers, briefing and skills are added on top. Like Claude Code, Copilot pauses for
 * approval: the chat's permission mode decides what is asked.
 */
export class CopilotRunner implements Runner {
  private client: CopilotClient | null = null
  private session: CopilotSession | null = null
  private starting: Promise<CopilotSession> | null = null
  private disposed = false
  /** Aborted at the end of each turn, so permission prompts still open resolve as "deny". */
  private turn = new AbortController()
  private streaming = new Map<string, string>()
  private turnError: { message: string; cause?: TurnErrorCause } | undefined
  private models: Model[] | undefined
  /** The model this process runs, to check what images it takes. */
  private model = ''
  /** "This model takes no images" was said once for this process. */
  private toldNoVision = false
  /** The app's MCP servers this process was given (see chatMcpServers): their tools run without Copilot's prompt. */
  private servers = new Set<string>()
  /** Subagents by their agent id: the call that started each (its row shows their calls). */
  private subagents = new Map<string, string>()
  /** Calls that started a subagent whose agent id is not known yet, oldest first. */
  private unclaimed: string[] = []
  /** A turn Copilot started by itself (a background task's follow-up), until it goes idle. */
  private selfTurn = false
  /** GitHub's browser servers, which this process was started without (`copilotBrowserServers`). */
  private leftOut: string[] = []
  /** How many tools each connected MCP server of the user's has, asked once per connection. */
  private toolCounts = new Map<string, number>()
  private serversRead: Promise<void> | undefined
  private serversChanged = false
  /** Asks before a page's tool call, which Copilot runs without asking anyone. */
  private asking = new PageAsking({
    provider: 'copilot',
    mode: () => this.host.chat.permissionMode,
    requestPermission: (...args) => this.host.requestPermission(...args)
  })
  /** The pages its MCP servers ship (features/interactive-results). */
  readonly pages = new CopilotPages({
    session: () => this.session,
    own: (server) => this.servers.has(server),
    allows: (server, tool, args) => this.asking.allows(server, tool, args)
  })

  constructor(private host: RunnerHost) {}

  private async start(): Promise<CopilotSession> {
    const { session: meta, chat } = this.host
    const executable = await runnablePath('copilot')
    if (this.disposed) throw new Disposed()
    if (!executable) throw new Error('The GitHub Copilot CLI is not installed on this machine.')
    const settings = agentsHost().settings()
    // Writes `.context` (briefing, skills); the skills folder is added to Copilot's own.
    this.host.prepareContext()
    // "No profile": no app servers or skills, the briefing only what the user set up, and still the app repository (read).
    const bare = isNoProfile(this.host.profile)
    const appRepo = this.host.appRepository()

    // The runtime's flag for servers' pages; the session asks for them too (`COPILOT_PAGES`).
    const client = copilotClient(executable, { ...this.host.env(), [COPILOT_PAGES.env]: 'true' }, meta.cwd)
    // Set before starting, so a dispose meanwhile stops it; each await below also checks.
    this.client = client
    const abandoned = async () => {
      if (!this.disposed) return
      await stopCopilotClient(client)
      throw new Disposed()
    }
    try {
      await client.start()
    } catch (err) {
      throw new Error(await startFailure('copilot', errorMessage(err)), { cause: err })
    }
    await abandoned()

    const { model, effort } = launchOptions(settings, agentCatalogs(), chat)
    this.model = model
    this.toldNoVision = false
    const reasoningEffort = await this.supportedEffort(client, model, chat.effort || sessionDefaults(settings, 'copilot').effort, effort)
    await abandoned()

    // The app's own servers this chat's profile gets and the installed apps' connectors, then the user's own connector
    // to the same service, when they picked the app's, given again under its name with no tools: off for this session.
    const connectors = this.host.connectors()
    const servers = copilotMcpServers(chatMcpServers(this.host.profile, this.host.mcpUrls), connectors)
    this.servers = new Set(Object.keys(servers))
    for (const own of connectors.exclude) {
      if (!servers[own.name] && own.config) servers[own.name] = { ...(own.config as unknown as MCPServerConfig), tools: [] }
    }
    const disabledServers = await copilotBrowserServers(client, meta.cwd)
    this.leftOut = disabledServers
    await abandoned()
    const briefing = this.host.briefing()
    const options: ResumeSessionOptions = {
      clientName: 'Renshi',
      workingDirectory: meta.cwd,
      model,
      inference: reasoningEffort ? { reasoningEffort } : undefined,
      // ~/.copilot, the project's .mcp.json / .github/mcp.json and skill folders; explicit servers win.
      enableConfigDiscovery: true,
      // The CLI's own system prompt and guardrails, then the app's briefing. Passed again on resume, empty included: the
      // runtime takes it, but whether the model of a resumed session then reads it is not known. Nothing relies on it.
      systemMessage: { mode: 'append', content: briefing },
      // The app's skills: the `renshi` plugin's, in Renshi's data folder (core's sessions/context.ts).
      skills: { ...(!bare && { directories: [join(this.host.skillsPluginDir(), 'skills')] }), disabledSkills: GITHUB_BROWSER_SKILLS },
      filesystem: appRepo ? { additionalDirectories: [appRepo] } : undefined,
      // GitHub's own browser and computer-use plugins are off here: agents use Renshi's browsers.
      mcp: { servers, disabledServers, enableApps: true },
      permissions: { onRequest: (request) => this.decide(request) },
      // Its ask_user tool: one question, its choices, a typed answer when allowed.
      interaction: { onUserInputRequest: async (request) => {
        const choices = request.choices ?? []
        const answers = await this.host.askQuestions(
          [{ question: request.question, options: choices.map((label) => ({ label })), freeform: request.allowFreeform !== false || !choices.length }],
          this.turn.signal
        )
        const answer = answers?.[0]?.[0]
        if (!answer) return { answer: 'The user skipped this question without answering. Carry on with your best judgment.', wasFreeform: true }
        return { answer, wasFreeform: !choices.includes(answer) }
      } },
      events: { streaming: true, onEvent: (event) => this.handle(event) }
    }
    const session = chat.providerSessionId
      ? await client.resumeSession(chat.providerSessionId, options)
      : await client.createSession(options)
    if (this.disposed) {
      await session.disconnect().catch(() => {})
      await abandoned()
    }
    this.session = session
    // Another id than the saved one: a conversation that starts (a resume it refuses throws).
    const starts = chat.providerSessionId !== session.sessionId
    this.host.setProviderSessionId(session.sessionId)
    if (starts) this.host.briefingDelivered()
    void this.listSkills(session)
    this.host.setMcpServers('unknown')
    void this.readMcpServers()
    return session
  }

  /** The chat's `effort` fitted to the model as this CLI lists it; `known`: fitted to the list Renshi has, when this one does not say. */
  private async supportedEffort(client: CopilotClient, model: string, effort: string, known: string | undefined): Promise<string | undefined> {
    try {
      this.models ??= await client.listModels()
    } catch {
      return known
    }
    const info = this.models.find((m) => m.id === model)
    if (!info) {
      const ids = this.models.map((m) => m.id).join(', ')
      this.host.notice('error', `Copilot does not offer the model "${model}" to this account.${ids ? ` Available: ${ids}.` : ''}`)
      return known
    }
    const used = copilotEffort(info, effort)
    if (used && used !== effort) {
      this.host.notice('info', `${info.name || model} does not take the "${effort}" reasoning effort (it takes ${info.supportedReasoningEfforts?.join(', ')}): using "${used}".`)
    }
    return used
  }

  private async decide(request: PermissionRequest): Promise<PermissionRequestResult> {
    const { cwd } = this.host.session
    const noProfile = isNoProfile(this.host.profile)
    const plugin = noProfile ? undefined : this.host.skillsPluginDir()
    const context = { mode: this.host.chat.permissionMode, servers: this.servers, cwd, appRepository: this.host.appRepository(), noProfile, plugin }
    if (approvedWithoutAsking(request, context)) return { kind: 'approve-once' }
    // Between turns nobody waits for an answer (the prompt would never be closed): deny, as at a turn's end.
    if (this.turn.signal.aborted) return { kind: 'reject', feedback: 'No turn is running, so the user cannot approve this action.' }
    const prompt = permissionPrompt(request)
    // A write to an agent's config or the plugin is allowed once: "Allow for this chat" would approve every later write without asking.
    const written = writtenPaths(request)
    const config = writesAgentConfig(written, [cwd, ...(context.appRepository ? [context.appRepository] : [])], cwd) || writesInside(written, plugin, cwd)
    const decision = await this.host.requestPermission(prompt.name, prompt.input, prompt.canAlwaysAllow && !config, this.turn.signal)
    if (decision === 'deny') return { kind: 'reject', feedback: 'The user denied this action.' }
    return decision === 'always' ? sessionApproval(request) : { kind: 'approve-once' }
  }

  /** The session's skills for the composer's "/" menu. */
  private async listSkills(session: CopilotSession) {
    try {
      const { skills } = await session.rpc.skills.list()
      if (this.disposed || session !== this.session) return
      const commands: Omit<AgentCommand, 'insert'>[] = skills
        .filter((s) => s.enabled && s.userInvocable)
        .map((s) => ({
          name: s.commandName ?? s.name,
          description: s.description,
          argumentHint: s.argumentHint,
          kind: 'skill',
          source: s.pluginName || s.pluginId ? 'plugin' : sourceOf(String(s.source))
        }))
      this.host.setCommands(commands)
    } catch {
      /* an older runtime: the disk scan (commands.ts) stays */
    }
  }

  /** Its MCP servers' state, told to the chat. Changes that come while it is read (one event per server) make one more read. */
  private readMcpServers(): Promise<void> {
    this.serversChanged = true
    this.serversRead ??= (async () => {
      while (this.serversChanged) {
        this.serversChanged = false
        await this.readMcpServersOnce()
      }
    })().finally(() => (this.serversRead = undefined))
    return this.serversRead
  }

  private async readMcpServersOnce() {
    const session = this.session
    if (!session) return
    try {
      const { servers } = await session.rpc.mcp.list()
      const connected = servers.filter((s) => s.status === 'connected')
      for (const name of this.toolCounts.keys()) if (!connected.some((s) => s.name === name)) this.toolCounts.delete(name)
      // Renshi counts its own servers' tools itself.
      await Promise.all(
        connected
          .filter((s) => !this.toolCounts.has(s.name) && !this.servers.has(s.name))
          .map(async (s) => {
            const tools = await session.rpc.mcp.listTools({ serverName: s.name }).catch(() => undefined)
            if (tools) this.toolCounts.set(s.name, tools.tools.length)
          })
      )
      if (session === this.session) this.host.setMcpServers(copilotReported(servers, this.toolCounts, this.leftOut))
    } catch {
      // An older runtime.
      if (session === this.session) this.host.setMcpServers('unknown')
    }
  }

  async checkMcpServers(reconnect: boolean) {
    const session = this.session
    if (!session) return
    if (reconnect) {
      const servers = await session.rpc.mcp.list().then((l) => l.servers, () => [])
      // One that needs a sign-in is only read again: a restart does not read it (the sign-in itself connects it).
      await Promise.all(servers.filter((s) => s.status === 'failed').map((s) => session.rpc.mcp.restartServer({ serverName: s.name }).catch(() => {})))
    }
    this.toolCounts.clear()
    await this.readMcpServers()
  }

  async signInMcpServer(name: string) {
    if (!this.session) throw new Error('Copilot is not running.')
    const { authorizationUrl } = await this.session.rpc.mcp.oauth.login({ serverName: name, clientName: 'Renshi' })
    if (!authorizationUrl) await this.readMcpServers()
    return authorizationUrl ?? ''
  }

  private finishStreaming() {
    for (const [id, text] of this.streaming) {
      this.host.upsert({ id, kind: 'assistant', text, ts: Date.now(), streaming: false })
    }
    this.streaming.clear()
  }

  /** The call that started the subagent `agentId` (the first started one not claimed yet, the first time it is seen). */
  private parentOf(agentId: string): string | undefined {
    if (!this.subagents.has(agentId) && this.unclaimed.length) this.subagents.set(agentId, this.unclaimed.shift()!)
    return this.subagents.get(agentId)
  }

  /** A subagent's event: its calls go under the row of the call that started it; its words reach the agent as its report. */
  private handleSubagent(event: SessionEvent, agentId: string) {
    const parent = this.parentOf(agentId)
    if (!parent) return
    if (event.type === 'tool.execution_start') {
      const { name, input } = copilotToolRow(event.data)
      this.host.upsert({ id: event.data.toolCallId, kind: 'tool', name, input, status: 'running', ts: Date.now(), parent })
    } else if (event.type === 'tool.execution_complete') {
      this.host.toolEnded(event.data.toolCallId, copilotToolResult(event.data, parent))
    }
  }

  /** What runs in the background now (tasks.list), after Copilot said it changed. */
  private async listBackground(session: CopilotSession) {
    try {
      const { tasks } = await session.rpc.tasks.list()
      if (this.disposed || session !== this.session) return
      this.host.setBackground(copilotBackground(tasks))
    } catch {
      /* an older runtime: no strip */
    }
  }

  async stopTask(id: string) {
    if (!this.session) throw new Error('The agent is no longer running that task.')
    await this.session.rpc.tasks.cancel({ id })
  }

  async update(change: RunnerChange): Promise<boolean> {
    // Every request is decided with the chat's mode at that moment (`decide`); a model or effort needs a new process.
    return !change.model && !change.options
  }

  private handle(event: SessionEvent) {
    if (this.disposed) return
    if (event.type === 'subagent.started') {
      if (event.agentId) this.subagents.set(event.agentId, event.data.toolCallId)
      else this.unclaimed.push(event.data.toolCallId)
      return
    }
    if ('agentId' in event && event.agentId) return this.handleSubagent(event, event.agentId)
    switch (event.type) {
      case 'session.background_tasks_changed':
        if (this.session) void this.listBackground(this.session)
        break
      case 'assistant.turn_start':
        // A turn nobody sent a message for: Copilot follows up on background work that ended.
        if (this.host.chat.status !== 'running' && this.turn.signal.aborted) {
          this.selfTurn = true
          this.turn = new AbortController()
          this.host.turnStarted()
        }
        break
      case 'session.idle':
        if (this.selfTurn) {
          this.selfTurn = false
          this.turn.abort()
          this.finishStreaming()
          this.host.turnEnded()
        }
        break
      case 'assistant.message_delta': {
        const text = (this.streaming.get(event.data.messageId) ?? '') + event.data.deltaContent
        this.streaming.set(event.data.messageId, text)
        this.host.upsert({ id: event.data.messageId, kind: 'assistant', text, ts: Date.now(), streaming: true }, { throttle: true })
        break
      }
      case 'assistant.message': {
        const { messageId, content } = event.data
        const streamed = this.streaming.has(messageId)
        this.streaming.delete(messageId)
        if (content.trim() || streamed) {
          this.host.upsert({ id: messageId, kind: 'assistant', text: content, ts: Date.now(), streaming: false })
        }
        break
      }
      case 'tool.execution_start': {
        this.finishStreaming()
        const { name, input } = copilotToolRow(event.data)
        // Before its row: the chat asks at once whether its server ships a page.
        this.pages.started(event.data)
        this.host.upsert({ id: event.data.toolCallId, kind: 'tool', name, input, status: 'running', ts: Date.now() })
        break
      }
      case 'tool.execution_complete': {
        const whole = copilotWholeResult(event.data)
        this.host.toolEnded(event.data.toolCallId, { ...copilotToolResult(event.data), ...(whole && { whole }) })
        break
      }
      case 'assistant.usage': {
        // One model call (the main agent's, a subagent's or a compaction): the turn adds them up. Its `cost` is
        // GitHub's premium-request multiplier, not money, so it is left out.
        const { inputTokens, outputTokens, cacheReadTokens, cacheWriteTokens } = event.data
        this.host.addUsage({
          inputTokens: inputTokens ?? 0,
          outputTokens: outputTokens ?? 0,
          cacheReadTokens: cacheReadTokens ?? 0,
          cacheWriteTokens: cacheWriteTokens ?? 0
        })
        break
      }
      case 'session.usage_info': {
        const { currentTokens, tokenLimit } = event.data
        if (typeof currentTokens === 'number' && typeof tokenLimit === 'number' && tokenLimit > 0) {
          this.host.setContextUsage({ used: currentTokens, window: tokenLimit })
        }
        break
      }
      case 'session.compaction_complete':
        // Sent for one that failed too: the conversation is as it was.
        if (!event.data.success) break
        this.host.compacted()
        this.host.notice('info', 'The conversation was compacted to free up context.')
        break
      case 'session.error':
        // The CLI's own words (an expired login, a policy that disables the CLI, a rate limit…).
        this.turnError = { message: event.data.message, cause: ERROR_CAUSE[event.data.errorType] }
        break
      case 'session.mcp_server_status_changed':
        void this.readMcpServers()
        break
      case 'session.skills_loaded':
        if (this.session) void this.listSkills(this.session)
        break
    }
  }

  async send(text: string, images: string[] = []) {
    if (!this.session) {
      this.starting ??= this.start().finally(() => (this.starting = null))
      try {
        await this.starting
      } catch (err) {
        // Disposed while starting: start stopped what it had created.
        if (this.disposed) return
        await this.reset()
        throw err
      }
    }
    if (this.disposed) return
    const session = this.session
    if (!session) throw new Error('Copilot did not start.')
    // A message sent while a turn runs is queued by the runtime; each gets its own controller.
    const turn = new AbortController()
    this.turn = turn
    this.turnError = undefined
    void this.runTurn(session, text, this.imageAttachments(images), turn)
  }

  /**
   * The images as file attachments, those the model takes: its vision types and count, per
   * `listModels()`. A model without vision gets none (the message names their paths) and a notice once.
   */
  private imageAttachments(images: string[]): NonNullable<MessageOptions['attachments']> {
    if (!images.length) return []
    const info = this.models?.find((m) => m.id === this.model)
    if (info?.capabilities.supports?.vision === false) {
      if (!this.toldNoVision) this.host.notice('info', `${info.name || this.model} does not take images: Copilot gets their paths only.`)
      this.toldNoVision = true
      return []
    }
    const vision = info?.capabilities.limits?.vision
    const types = vision?.supported_media_types?.length ? new Set(vision.supported_media_types) : null
    return images
      .filter((path) => {
        const type = NATIVE_IMAGE_TYPES[fileExtension(path)]
        if (!type || (types && !types.has(type))) return false
        try {
          return !vision?.max_prompt_image_size || statSync(path).size <= vision.max_prompt_image_size
        } catch {
          return false
        }
      })
      .slice(0, vision?.max_prompt_images || undefined)
      .map((path) => ({ type: 'file' as const, path, displayName: basename(path) }))
  }

  private async runTurn(session: CopilotSession, text: string, attachments: NonNullable<MessageOptions['attachments']>, turn: AbortController) {
    let error: string | undefined
    try {
      await session.sendAndWait({ prompt: text, ...(attachments.length && { attachments }) }, TURN_TIMEOUT_MS)
    } catch (err) {
      const failure = copilotTurnFailure(err, turn.signal.aborted)
      error = failure.error
      if (failure.reset) await this.reset()
    } finally {
      turn.abort()
      if (!this.disposed) {
        void this.readMcpServers()
        this.finishStreaming()
        this.host.turnEnded(this.turnError?.message ?? error, this.turnError?.cause)
      }
    }
  }

  /** Forgets the process (it exited or failed to start): the next message starts a new one and resumes. */
  private async reset() {
    const client = this.client
    this.session = null
    this.client = null
    this.subagents.clear()
    this.unclaimed = []
    this.toolCounts.clear()
    this.pages.reset()
    this.asking.reset()
    this.host.setBackground([])
    this.host.setMcpServers(null)
    if (client) await stopCopilotClient(client)
  }

  async interrupt() {
    this.turn.abort()
    await this.session?.abort().catch(() => {})
  }

  dispose() {
    this.disposed = true
    this.turn.abort()
    this.asking.reset()
    const { session, client } = this
    this.session = null
    this.client = null
    this.host.setMcpServers(null)
    void (async () => {
      await session?.disconnect().catch(() => {})
      if (client) await stopCopilotClient(client)
    })()
  }
}

function sourceOf(source: string): AgentCommand['source'] {
  if (/project|repo|workspace/i.test(source)) return 'project'
  if (/user|personal|home/i.test(source)) return 'user'
  if (/plugin/i.test(source)) return 'plugin'
  if (/builtin|bundled/i.test(source)) return 'builtin'
  return 'other'
}
