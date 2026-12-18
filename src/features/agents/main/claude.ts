import { spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import {
  query,
  type CanUseTool,
  type HookInput,
  type HookJSONOutput,
  type ModelUsage,
  type Options,
  type PermissionMode as ClaudePermissionMode,
  type Query,
  type SDKAssistantMessageError,
  type SDKMessage,
  type SDKUserMessage,
  type SlashCommand
} from '@anthropic-ai/claude-agent-sdk'
import { cmdShimTarget, gitBashPath, isWindows, spawnable } from '../../../main/platform'
import { APP_SERVER_TIMEOUT_S, APP_TOOL, CONNECTOR_TIMEOUT_S, chatMcpServers, type AppServer } from '../../../shared/core/app-servers'
import type { AgentQuestion, BackgroundTask, PermissionMode, TurnUsage } from '../../../shared/core/agents'
import { CLAUDE_IMAGE_MAX_SIDE } from '../../uploads/shared'
import { imageForAgent } from '../../uploads/main'
import { launchOptions } from '../shared'
import { commandNamesConfig, writesAgentConfig, writesInside } from './agent-config'
import { agentCatalogs } from './catalog'
import { CLAUDE_POLL_MS, CLAUDE_SETTLE_MS, claudeReported, claudeSignInUrl } from './claude-mcp'
import { CLAUDE_PAGES, ClaudePages, claudeServerKey, wholeResult } from './claude-pages'
import { claudeConnection } from './connections'
import { agentsHost } from './host'
import { writeKeyFile, type KeyFile } from './key-file'
import { resultContent, type Runner, type RunnerChange, type RunnerConnectors, type RunnerHost } from './runner'
import { runnablePath, startFailure } from './status'
import type { TurnErrorCause } from './tested-versions'
import { appToolRowName } from './tool-rows'
import { turnShare } from './usage'

export { claudeServerKey }

/**
 * The app's own servers and the installed apps' connectors in Claude Code's config, with their timeouts (in ms). The
 * browser and report tools load up front, the settings tools and connectors are deferred until the agent looks for
 * them. Without a `timeout` Claude Code drops an HTTP server's call after 60 s with no response, and with it the
 * question the tool was asking the user.
 */
export function claudeMcpServers(servers: Partial<Record<AppServer, string>>, connectors: Pick<RunnerConnectors, 'servers'>): NonNullable<Options['mcpServers']> {
  const config: NonNullable<Options['mcpServers']> = {}
  for (const [name, url] of Object.entries(servers) as Array<[AppServer, string]>) {
    const timeout = APP_SERVER_TIMEOUT_S[name]
    config[name] = { type: 'http', url, ...(timeout && { timeout: timeout * 1000 }), ...(name !== 'settings' && { alwaysLoad: true }) }
  }
  for (const c of connectors.servers) config[c.name] = { type: 'http', url: c.url, timeout: CONNECTOR_TIMEOUT_S * 1000, ...(c.always && { alwaysLoad: true }) }
  return config
}

/**
 * Anthropic's own skills for driving a browser or the desktop, which Claude Code syncs from the user's claude.ai account.
 * Their tools do not exist in Renshi, so the agent would go looking for them instead of Renshi's browser. Full names: a
 * bare one would also hide a skill of the user's own called the same.
 */
export const ANTHROPIC_BROWSER_SKILLS = ['anthropic-skills:chrome-browser', 'anthropic-skills:built-in-browser', 'anthropic-skills:computer-use']

/** Claude Code's mode for each of the chat's permission modes. */
const CLAUDE_PERMISSION: Record<PermissionMode, ClaudePermissionMode> = {
  ask: 'default',
  acceptEdits: 'acceptEdits',
  auto: 'auto',
  bypass: 'bypassPermissions'
}

/**
 * How to start the Claude Code found at `path`. The SDK spawns it without a shell, which Node
 * refuses for a `.cmd` on Windows (an npm install): the shim's own target is used when it can
 * be read (an `.exe`, or a `.js` the SDK runs with node), else the shim runs through cmd.exe.
 */
export function claudeLaunch(path: string): Pick<Options, 'pathToClaudeCodeExecutable' | 'spawnClaudeCodeProcess'> {
  if (!isWindows || !/\.(cmd|bat)$/i.test(path)) return { pathToClaudeCodeExecutable: path }
  const target = cmdShimTarget(path)
  if (target && /\.(exe|js|mjs)$/i.test(target)) return { pathToClaudeCodeExecutable: target }
  return {
    pathToClaudeCodeExecutable: path,
    spawnClaudeCodeProcess: ({ command, args, cwd, env, signal }) => {
      const s = spawnable(command, args)
      return spawn(s.command, s.args, {
        cwd,
        env,
        signal,
        stdio: ['pipe', 'pipe', 'pipe'],
        windowsHide: true,
        windowsVerbatimArguments: s.windowsVerbatimArguments
      })
    }
  }
}

/** The agent's environment; on Windows with Git Bash's path, which Claude Code needs there, unless the user set it. */
export async function claudeEnv(env: Record<string, string>): Promise<Record<string, string>> {
  if (!isWindows || env.CLAUDE_CODE_GIT_BASH_PATH) return env
  const bash = await gitBashPath()
  return bash ? { ...env, CLAUDE_CODE_GIT_BASH_PATH: bash } : env
}

/** What Claude Code says a failed reply is about; undefined: it may be its version. */
const ERROR_CAUSE: Record<SDKAssistantMessageError, TurnErrorCause | undefined> = {
  authentication_failed: 'account',
  oauth_org_not_allowed: 'account',
  account_on_hold: 'account',
  verification_required: 'account',
  billing_error: 'account',
  cloud_credential_error: 'account',
  // The account or connection does not have it.
  model_not_found: 'account',
  rate_limit: 'limit',
  max_output_tokens: 'limit',
  overloaded: 'service',
  server_error: 'service',
  invalid_request: undefined,
  unknown: undefined
}

/** Claude Code's task types, as the background strip groups them. */
const TASK_KINDS: Record<string, BackgroundTask['kind']> = { local_bash: 'shell', local_agent: 'agent' }

/** AskUserQuestion's questions in Renshi's shape (the tool's input is checked by Claude Code; this only reads it). */
function askedQuestions(input: Record<string, unknown>): AgentQuestion[] {
  const str = (v: unknown) => (typeof v === 'string' ? v : undefined)
  const questions = Array.isArray(input.questions) ? (input.questions as Array<Record<string, unknown>>) : []
  return questions.flatMap((q) => {
    const question = str(q?.question)
    if (!question) return []
    const options = (Array.isArray(q.options) ? (q.options as Array<Record<string, unknown>>) : []).flatMap((o) => {
      const label = str(o?.label)
      return label ? [{ label, description: str(o.description) }] : []
    })
    return [{ question, header: str(q.header), multiSelect: !!q.multiSelect, options }]
  })
}

/**
 * Claude Code's permission callback: the app's own tools go through (those that change something ask the user
 * themselves), AskUserQuestion is answered in the composer's card in every permission mode, anything else is asked.
 */
export function claudeCanUseTool(deps: {
  ownTool: (toolName: string) => boolean
  askQuestions: RunnerHost['askQuestions']
  requestPermission: RunnerHost['requestPermission']
  /** The server whose page asked for this call (`ClaudePages.askedBy`), when a page did. */
  askedByPage?: (toolName: string, input: unknown) => string | undefined
}): CanUseTool {
  return async (toolName, input, { signal, suggestions, toolUseID }) => {
    if (deps.ownTool(toolName)) return { behavior: 'allow', updatedInput: input }
    if (toolName === 'AskUserQuestion') {
      // A question, not an approval: asked in every permission mode, answered in the composer's card.
      const questions = askedQuestions(input)
      const answers = await deps.askQuestions(questions, signal, toolUseID)
      if (!answers) return { behavior: 'deny', message: 'The user skipped your questions without answering. Carry on with your best judgment, and say what you assumed.' }
      const byQuestion: Record<string, string> = {}
      questions.forEach((q, i) => (byQuestion[q.question] = (answers[i] ?? []).join(', ')))
      return { behavior: 'allow', updatedInput: { ...input, answers: byQuestion } }
    }
    const page = deps.askedByPage?.(toolName, input)
    const decision = await deps.requestPermission(toolName, input, !!suggestions?.length, signal, page ? { page } : undefined)
    if (decision === 'deny') return { behavior: 'deny', message: 'The user denied this action.' }
    return {
      behavior: 'allow',
      updatedInput: input,
      // "Always" lasts for this agent process only: a suggestion saved to .claude/settings.local.json
      // would also apply to the other chats sharing the worktree.
      updatedPermissions: decision === 'always' ? suggestions?.map((s) => ({ ...s, destination: 'session' as const })) : undefined
    }
  }
}

/** Claude Code's tools that write files, and those that run a command (PowerShell: on Windows when enabled), which its `PreToolUse` hook checks. */
const FILE_WRITE_TOOLS = ['Write', 'Edit', 'MultiEdit', 'NotebookEdit']
const COMMAND_TOOLS = ['Bash', 'PowerShell', 'Monitor']
const GUARDED_TOOLS = [...FILE_WRITE_TOOLS, ...COMMAND_TOOLS].join('|')

const ask = (permissionDecisionReason: string): HookJSONOutput => ({
  hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'ask', permissionDecisionReason }
})

/**
 * Claude Code's `PreToolUse` hook on its file and command tools: a write to an agent's config inside the working folders
 * (`AGENT_CONFIG_PATHS`) is asked through `canUseTool` in every mode but Full access, Auto-accept edits included (that
 * mode approves edits, and file commands like `cp`, before the callback is asked). Claude Code protects its own config,
 * not the others' (a Codex chat's hooks, Copilot's `.github/mcp.json`). So is any write into the `renshi` plugin (`plugin`),
 * a working directory so its references read unasked, and any command that names one of them (`commandNamesConfig`: by
 * the letters, so reading them asks too, running git does not). Anything else is left to the permission mode.
 */
export function claudeConfigGuard(input: HookInput, context: { mode: PermissionMode; cwd: string; roots: string[]; plugin?: string }): HookJSONOutput {
  if (input.hook_event_name !== 'PreToolUse' || context.mode === 'bypass') return {}
  const toolInput = (input.tool_input ?? {}) as { file_path?: unknown; notebook_path?: unknown; command?: unknown }
  if (COMMAND_TOOLS.includes(input.tool_name)) {
    if (typeof toolInput.command !== 'string' || !commandNamesConfig(toolInput.command, context.plugin)) return {}
    return ask('This command names a file that configures an agent (its hooks, servers, settings or instructions), so the user approves it.')
  }
  if (!FILE_WRITE_TOOLS.includes(input.tool_name)) return {}
  const paths = [toolInput.file_path, toolInput.notebook_path].map((p) => (typeof p === 'string' ? p : undefined))
  if (!writesAgentConfig(paths, context.roots, context.cwd) && !writesInside(paths, context.plugin, context.cwd)) return {}
  return ask('This file configures an agent (its hooks, servers, settings or instructions), so the user approves each change.')
}

/** An async queue the SDK reads user messages from, so one process serves many turns. */
class InputChannel implements AsyncIterable<SDKUserMessage> {
  private queue: SDKUserMessage[] = []
  private waiting: ((r: IteratorResult<SDKUserMessage>) => void) | null = null
  private closed = false

  push(message: SDKUserMessage) {
    if (this.waiting) {
      this.waiting({ value: message, done: false })
      this.waiting = null
    } else {
      this.queue.push(message)
    }
  }

  close() {
    this.closed = true
    this.waiting?.({ value: undefined as never, done: true })
    this.waiting = null
  }

  [Symbol.asyncIterator](): AsyncIterator<SDKUserMessage> {
    return {
      next: () => {
        const next = this.queue.shift()
        if (next) return Promise.resolve({ value: next, done: false })
        if (this.closed) return Promise.resolve({ value: undefined as never, done: true })
        return new Promise((resolve) => (this.waiting = resolve))
      }
    }
  }
}

/**
 * The message's images as base64 blocks, the way Claude Code takes a pasted image: each at most
 * CLAUDE_IMAGE_MAX_SIDE, its media type from its bytes. One after the other, since scaling runs on
 * the main process. Images that cannot be sent so are left out (the message names their paths anyway).
 */
async function imageBlocks(paths: string[]) {
  const blocks = []
  for (const path of paths) {
    const image = await imageForAgent(path, CLAUDE_IMAGE_MAX_SIDE).catch(() => null)
    if (image) blocks.push({ type: 'image' as const, source: { type: 'base64' as const, media_type: image.mediaType, data: image.data.toString('base64') } })
  }
  return blocks
}

/**
 * Drives the Claude Code CLI installed on this machine through the Agent SDK.
 * Authentication is the connection set in Settings → Agents: whatever the CLI is
 * signed in with, or an API key, cloud or gateway passed in its environment.
 */
export class ClaudeRunner implements Runner {
  private input = new InputChannel()
  private abort = new AbortController()
  private q: Query | null = null
  private streamingId: string | null = null
  private streamingText = ''
  private disposed = false
  private stderrTail = ''
  /** What the turn's last reported error is about (`ERROR_CAUSE`), until its result. */
  private errorCause: TurnErrorCause | undefined
  /** The commands were asked for in this agent process. */
  private listedCommands = false
  /** Commands bound to Claude Code's terminal UI (exit, statusline…), hidden from the composer. */
  private terminalCommands = new Set<string>()
  /** Main-loop model of the last reply and its context window (known after a turn's result). */
  private model: string | undefined
  private contextWindow: number | undefined
  private lastUsed = 0
  /** This process's running totals at its last result (each result reports totals since the process started). */
  private usageFrom: TurnUsage | undefined
  /** The app's MCP servers this agent process was given (see chatMcpServers), its apps' connectors included. */
  private servers: string[] = []
  /** The apps' connectors among them (they ask the user themselves, apps/connector.ts). */
  private connectorNames = new Set<string>()
  /** Auto mode was asked for and Claude Code said it runs in another mode (told once per process). */
  private autoRefused = false
  /** `update` is changing the model or mode: the modes Claude Code passes through meanwhile say nothing about Auto. */
  private updating = 0
  /** The process was started able to bypass permissions (a later switch to Full access needs a new one otherwise). */
  private canBypass = false
  /** Background tasks this process started: the call that started each, and what it is. */
  private tasks = new Map<string, { toolUseId?: string; description: string }>()
  /** A background task ended while no turn ran: the agent may start one by itself to report it. */
  private selfTurnArmed = false
  /** The connection's key this process reads through `apiKeyHelper`, removed when it ends. */
  private keyFile: KeyFile | undefined
  /** What this process said it does (`system/init`'s `capabilities`). */
  private capabilities = new Set<string>()
  /** The pages its MCP servers ship (features/interactive-results). */
  readonly pages = new ClaudePages({
    query: () => this.q,
    capabilities: () => this.capabilities,
    own: (server) => this.servers.includes(server)
  })

  constructor(private host: RunnerHost) {
    this.contextWindow = host.chat.contextUsage?.window
  }

  private async start() {
    const { session, chat } = this.host
    const executable = await runnablePath('claude')
    if (!executable) throw new Error('Claude Code is not installed on this machine.')
    // "No profile": no app servers or skills, the briefing only what the user set up, and still the app repository.
    const appRepo = this.host.appRepository()
    // The app's skills for this project come as a plugin, in Renshi's data folder (core's sessions/context.ts).
    const { plugin } = this.host.prepareContext()
    // The app's own servers this chat's profile gets.
    const servers = chatMcpServers(this.host.profile, this.host.mcpUrls)
    // The installed apps' connectors this agent uses (deferred, like the settings tools); its own connector to the
    // same service is left out of this process when the user picked the app's (the app's Tools tab).
    const connectors = this.host.connectors()
    this.servers = [...Object.keys(servers), ...connectors.servers.map((c) => c.name)]
    this.connectorNames = new Set(connectors.servers.map((c) => c.name))
    const mcpServers = claudeMcpServers(servers, connectors)

    // Claude Code records a conversation's system prompt at its first request: a resumed one ignores this one until it is
    // compacted, and takes it then (clouds and accounts without that recording: at once).
    const briefing = this.host.briefing()
    // The connection picked in Settings → Agents: the CLI's login, an API key, a cloud or a gateway. A key goes
    // through a helper reading a file outside the working folders, so the agent's Bash never inherits it.
    const connection = claudeConnection(this.host.env())
    this.keyFile?.dispose()
    this.keyFile = connection.key ? writeKeyFile(agentsHost().keysFolder, 'claude-key', connection.key) : undefined
    const run = this.runOptions()
    const options: Options = {
      cwd: session.cwd,
      // The app's own source, when it lives elsewhere: the agent may read it (see the prompt). The plugin: its skills'
      // references read without a prompt (writes there ask: the hook below).
      additionalDirectories: appRepo || plugin ? [appRepo, plugin].filter((d): d is string => !!d) : undefined,
      ...claudeLaunch(executable),
      resume: chat.providerSessionId,
      model: run.model,
      effort: run.effort,
      // Flag-tier settings win over the user's own Claude Code settings (a `skillOverrides` of theirs stays, beside ours).
      settings: {
        fastMode: run.fast,
        skillOverrides: Object.fromEntries(ANTHROPIC_BROWSER_SKILLS.map((name) => [name, 'off' as const])),
        ...(this.keyFile && { apiKeyHelper: this.keyFile.command })
      },
      // Never Claude in Chrome, the user's real browser, even when their setup turns it on: agents here use Renshi's browsers.
      extraArgs: { 'no-chrome': null },
      // It tells the user's MCP servers it shows their pages (`CLAUDE_PAGES`).
      env: await claudeEnv({ ...connection.env, [CLAUDE_PAGES.env]: '1' }),
      abortController: this.abort,
      includePartialMessages: true,
      systemPrompt: { type: 'preset', preset: 'claude_code', append: briefing || undefined },
      settingSources: ['user', 'project', 'local'],
      plugins: plugin ? [{ type: 'local', path: plugin, skipMcpDiscovery: true }] : undefined,
      // Added on top of the MCP servers and connectors the user already has in
      // Claude Code (settingSources above), which stay available to the agent.
      mcpServers,
      mcpServersDelivery: 'initialize',
      // The chat's own browser and report tools never prompt; the user's
      // connectors follow the chat's permission mode.
      allowedTools: this.servers.map((name) => `mcp__${name}`),
      disallowedTools: connectors.exclude.length ? connectors.exclude.map((own) => `mcp__${claudeServerKey(own.name)}`) : undefined,
      permissionMode: CLAUDE_PERMISSION[chat.permissionMode],
      allowDangerouslySkipPermissions: chat.permissionMode === 'bypass',
      // Stop ends the turn and spares background work: the strip above the composer stops each task (stopTask).
      perTaskStopAffordance: true,
      // Writes to an agent's config, and commands naming it, ask whatever the mode but Full access (read at each call: the mode may change).
      hooks: {
        PreToolUse: [
          {
            matcher: GUARDED_TOOLS,
            hooks: [async (input) => claudeConfigGuard(input, { mode: this.host.chat.permissionMode, cwd: session.cwd, roots: [session.cwd, ...(appRepo ? [appRepo] : [])], plugin })]
          }
        ]
      },
      canUseTool: claudeCanUseTool({
        ownTool: (toolName) => this.ownTool(toolName),
        askQuestions: (questions, signal, toolUseId) => this.host.askQuestions(questions, signal, toolUseId),
        requestPermission: (toolName, input, canAlwaysAllow, signal, asker) => this.host.requestPermission(toolName, input, canAlwaysAllow, signal, asker),
        askedByPage: (toolName, input) => this.pages.askedBy(toolName, input)
      }),
      stderr: (data) => {
        this.stderrTail = (this.stderrTail + data).slice(-2000)
      }
    }

    this.usageFrom = undefined
    this.canBypass = chat.permissionMode === 'bypass'
    // Background work belongs to a process: a new one starts with none.
    this.tasks.clear()
    this.host.setBackground([])
    this.capabilities = new Set()
    this.pages.reset()
    this.q = query({ prompt: this.input, options })
    this.host.setMcpServers('unknown')
    void this.pump(this.q)
  }

  /** The chat's model (one its connection can serve), and its effort and Fast fitted to it. */
  private runOptions() {
    const { effort, ...run } = launchOptions(agentsHost().settings(), agentCatalogs(), this.host.chat)
    return { ...run, effort: effort as Options['effort'] }
  }

  private async pump(q: Query) {
    let error: string | undefined
    try {
      for await (const message of q) this.handle(message)
    } catch (caught) {
      const err = caught as { message?: string } | null | undefined
      // Only Stop's fallback and dispose abort the process: neither is an error to show.
      if (!this.disposed && !this.abort.signal.aborted) {
        const tail = this.stderrTail.trim()
        error = await startFailure('claude', `${err?.message ?? String(err)}${tail ? `\n${tail}` : ''}`)
      }
    } finally {
      this.q = null
      // The CLI process ended: its key file goes with it.
      this.keyFile?.dispose()
      this.keyFile = undefined
      if (!this.disposed) {
        this.host.setMcpServers(null)
        this.finishStreaming()
        // The CLI process ended: the next message starts a new one and resumes.
        this.host.turnEnded(error ?? undefined, this.errorCause)
        this.errorCause = undefined
      }
    }
  }

  private finishStreaming(finalText?: string) {
    if (!this.streamingId) return
    this.host.upsert({
      id: this.streamingId,
      kind: 'assistant',
      text: finalText ?? this.streamingText,
      ts: Date.now(),
      streaming: false
    })
    this.streamingId = null
    this.streamingText = ''
  }

  private handle(message: SDKMessage) {
    switch (message.type) {
      case 'system': {
        if (message.subtype === 'init') {
          // Another id than the one resumed, or none to resume: a conversation that starts, with this process's briefing
          // (also after Claude Code's own /clear).
          const starts = this.host.chat.providerSessionId !== message.session_id
          this.host.setProviderSessionId(message.session_id)
          if (starts) this.host.briefingDelivered()
          this.terminalCommands = new Set(message.terminal_slash_commands ?? [])
          this.capabilities = new Set(message.capabilities ?? [])
          this.checkAutoMode(message.permissionMode)
          if (!this.listedCommands && this.q) {
            this.listedCommands = true
            this.q
              .supportedCommands()
              .then((commands) => this.reportCommands(commands))
              .catch(() => {})
          }
          const failed = message.mcp_servers.filter(
            (s) => s.status === 'failed' && s.name !== 'settings' && !this.connectorNames.has(s.name) && this.servers.includes(s.name)
          )
          // Which connectors the user's Claude Code has of its own (a claude.ai Linear…), once they settled.
          this.noteOwnServers()
          void this.readMcpServers()
          if (failed.length) {
            this.host.notice(
              'error',
              failed.some((s) => s.name === 'playwright') ? 'The browser tools failed to connect to the agent.' : "The app's tools failed to connect to the agent."
            )
          }
        } else if (message.subtype === 'commands_changed') {
          this.reportCommands(message.commands)
        } else if (message.subtype === 'local_command_output') {
          // Output of a command Claude Code runs itself (e.g. /context, /cost).
          if (message.content.trim()) {
            this.finishStreaming()
            this.host.upsert({ id: randomUUID(), kind: 'assistant', text: message.content, ts: Date.now() })
          }
        } else if (message.subtype === 'status') {
          this.checkAutoMode(message.permissionMode)
        } else if (message.subtype === 'task_started') {
          this.tasks.set(message.task_id, { toolUseId: message.tool_use_id, description: message.description })
          if (message.is_backgrounded && message.tool_use_id && !message.ambient) this.host.toolInBackground(message.tool_use_id)
        } else if (message.subtype === 'task_updated') {
          const toolUseId = this.tasks.get(message.task_id)?.toolUseId
          if (message.patch.is_backgrounded && toolUseId) this.host.toolInBackground(toolUseId)
        } else if (message.subtype === 'background_tasks_changed') {
          this.host.setBackground(
            message.tasks
              .filter((t) => !t.ambient)
              .map((t) => ({
                id: t.task_id,
                kind: TASK_KINDS[t.task_type] ?? 'other',
                description: t.description,
                startedAt: Date.now(),
                toolUseId: this.tasks.get(t.task_id)?.toolUseId
              }))
          )
        } else if (message.subtype === 'task_notification') {
          // Between turns the transcript says it ended; the agent may then start a turn by itself to report on it.
          if (this.host.chat.status !== 'running' && !message.ambient && !message.skip_transcript) {
            const what = this.tasks.get(message.task_id)?.description || message.summary
            this.host.notice('info', `${what} ${message.status === 'completed' ? 'finished' : message.status}`)
            this.selfTurnArmed = true
          }
        } else if (message.subtype === 'compact_boundary') {
          const { post_tokens: after } = message.compact_metadata
          if (after !== undefined && this.contextWindow) this.host.setContextUsage({ used: after, window: this.contextWindow })
          this.host.compacted()
          this.host.notice('info', 'The conversation was compacted to free up context.')
        }
        break
      }
      case 'stream_event': {
        if (message.parent_tool_use_id) break
        this.agentActive()
        const event = message.event
        if (event.type === 'content_block_start' && event.content_block.type === 'text') {
          this.finishStreaming()
          this.streamingId = randomUUID()
          this.streamingText = ''
        } else if (event.type === 'content_block_delta' && event.delta.type === 'text_delta' && this.streamingId) {
          this.streamingText += event.delta.text
          this.host.upsert(
            { id: this.streamingId, kind: 'assistant', text: this.streamingText, ts: Date.now(), streaming: true },
            { throttle: true }
          )
        }
        break
      }
      case 'assistant': {
        // A subagent's calls: kept under the row of the call that started it (its words reach the agent as its report).
        if (message.parent_tool_use_id) {
          for (const block of message.message.content) {
            if (block.type !== 'tool_use') continue
            this.host.upsert({
              id: block.id,
              kind: 'tool',
              name: appToolRowName(block.name),
              input: block.input,
              status: 'running',
              ts: Date.now(),
              parent: message.parent_tool_use_id
            })
          }
          break
        }
        this.agentActive()
        this.host.conversationAt(message.uuid)
        if (message.error) {
          this.errorCause = ERROR_CAUSE[message.error]
          this.host.notice('error', `Claude reported an error: ${message.error}`)
        }
        this.trackUsage(message.message)
        for (const block of message.message.content) {
          if (block.type === 'text') {
            if (!block.text.trim()) continue
            if (this.streamingId) this.finishStreaming(block.text)
            else this.host.upsert({ id: randomUUID(), kind: 'assistant', text: block.text, ts: Date.now() })
          } else if (block.type === 'tool_use') {
            this.finishStreaming()
            this.host.upsert({
              id: block.id,
              kind: 'tool',
              name: appToolRowName(block.name),
              input: block.input,
              status: 'running',
              ts: Date.now()
            })
          }
        }
        break
      }
      case 'user': {
        const parent = message.parent_tool_use_id ?? undefined
        const content = message.message.content
        if (!parent && message.uuid) this.host.conversationAt(message.uuid)
        if (!Array.isArray(content)) break
        const results = content.flatMap((block) => (block.type === 'tool_result' ? [block] : []))
        // The whole result, for the page its server may ship: it reports one, for a message of one result.
        const whole = results.length === 1 ? wholeResult(message.tool_use_result) : undefined
        for (const block of results) {
          this.host.toolEnded(block.tool_use_id, {
            status: block.is_error ? 'error' : 'done',
            ...resultContent(block.content),
            ...(parent && { parent }),
            ...(whole && { whole })
          })
        }
        break
      }
      case 'result': {
        this.finishStreaming()
        this.readContextWindow(message.modelUsage)
        this.reportUsage(message.modelUsage, message.total_cost_usd)
        void this.readMcpServers()
        const cause = this.errorCause
        this.errorCause = undefined
        if (message.subtype === 'success') {
          this.host.turnEnded(message.is_error ? message.result || 'The turn ended with an error.' : undefined, cause)
        } else {
          // A limit on turns or cost is the user's own.
          this.host.turnEnded(`The turn stopped early (${message.subtype.replace(/_/g, ' ')}).`, message.subtype === 'error_during_execution' ? cause : 'limit')
        }
        break
      }
      case 'rate_limit_event': {
        if (message.rate_limit_info.status === 'rejected') {
          this.errorCause = 'limit'
          const resets = message.rate_limit_info.resetsAt
          this.host.notice(
            'error',
            `Your Claude plan's usage limit was reached${resets ? `; it resets at ${new Date(resets * 1000).toLocaleTimeString()}` : ''}.`
          )
        }
        break
      }
    }
  }

  /** The agent speaks while no turn runs: it started one by itself (a background task it waited on ended). */
  private agentActive() {
    if (this.host.chat.status === 'running' || !this.selfTurnArmed) return
    this.selfTurnArmed = false
    this.host.turnStarted()
  }

  async stopTask(id: string) {
    if (!this.q) throw new Error('The agent is no longer running that task.')
    await this.q.stopTask(id)
  }

  async stopSubagent(toolUseId: string) {
    // Every subagent is a task from its start (task_started), in the foreground too.
    const task = [...this.tasks].find(([, t]) => t.toolUseId === toolUseId)?.[0]
    if (!task) throw new Error('That subagent already finished.')
    await this.stopTask(task)
  }

  /**
   * All of it on the live process, so background work goes on. Anything Claude Code refuses (an older one, a mode the
   * account lacks) rejects, and the chat starts a new process instead. Each step reads the chat as it is by then: the
   * last of two changes made at once wins.
   */
  async update(change: RunnerChange): Promise<boolean> {
    const q = this.q
    if (!q) return false
    const { chat } = this.host
    // Full access needs a process started with it.
    if (change.permissionMode && chat.permissionMode === 'bypass' && !this.canBypass) return false
    const setMode = async () => {
      this.autoRefused = false
      await q.setPermissionMode(CLAUDE_PERMISSION[chat.permissionMode])
    }
    // Auto is refused on a model without it: entered after the model changed, left before.
    const toAuto = chat.permissionMode === 'auto'
    this.updating++
    try {
      if (change.permissionMode && !toAuto) await setMode()
      if (change.model) await q.setModel(this.runOptions().model)
      if (change.model || change.options) {
        const { effort, fast } = this.runOptions()
        // With a new model too: the process may have started on one without levels. Null clears the effort it had.
        await q.applyFlagSettings({ effortLevel: effort ?? null, fastMode: fast })
      }
      if (change.permissionMode && toAuto) await setMode()
    } finally {
      this.updating--
    }
    return true
  }

  /** A tool of one of the app's servers this agent was given: allowed without the SDK's prompt (those that change something ask the user themselves). */
  private ownTool(toolName: string): boolean {
    const server = APP_TOOL.exec(toolName)?.[1] ?? /^mcp__(.+?)__/.exec(toolName)?.[1]
    return !!server && this.servers.includes(server) && (APP_TOOL.test(toolName) || this.connectorNames.has(server))
  }

  /**
   * The servers the user's Claude Code connects by itself, for the apps' Tools tab and the next chats' choice. Read a
   * little after start, when the remote ones (claude.ai's connectors) had time to connect.
   */
  private noteOwnServers() {
    const q = this.q
    if (!q) return
    setTimeout(() => {
      if (this.q !== q || this.disposed) return
      q.mcpServerStatus()
        .then((statuses) => agentsHost().noteClaudeServers(statuses, new Set(this.servers)))
        .catch(() => {})
    }, 8_000)
  }

  /**
   * Its MCP servers' state, told to the chat; asked again while one is still connecting, for a while. `note`: once they
   * settled, also told to the apps (`noteClaudeServers`), whose choice of a connector depends on it.
   */
  private async readMcpServers(note = false) {
    const q = this.q
    const until = Date.now() + CLAUDE_SETTLE_MS
    while (q && this.q === q && !this.disposed) {
      const statuses = await q.mcpServerStatus().catch(() => undefined)
      if (this.q !== q || this.disposed) return
      if (!statuses) return this.host.setMcpServers('unknown')
      const pending = statuses.some((s) => s.status === 'pending')
      const wait = pending && Date.now() < until
      this.host.setMcpServers(claudeReported(statuses, wait))
      if (!pending && note) agentsHost().noteClaudeServers(statuses, new Set(this.servers))
      if (!wait) return
      await new Promise((resolve) => setTimeout(resolve, CLAUDE_POLL_MS))
    }
  }

  async checkMcpServers(reconnect: boolean) {
    const q = this.q
    if (!q) return
    if (reconnect) {
      const before = await q.mcpServerStatus().catch(() => [])
      // A refusal says nothing more than the status read after it.
      await Promise.all(before.filter((s) => s.status === 'failed' || s.status === 'needs-auth').map((s) => q.reconnectMcpServer(s.name).catch(() => {})))
    }
    // Opening the list only reads: what the apps are told may start agents again.
    await this.readMcpServers(reconnect)
  }

  async signInMcpServer(name: string) {
    if (!this.q) throw new Error('Claude Code is not running.')
    return claudeSignInUrl(this.q, name)
  }

  /**
   * Auto mode needs a model and an account that support it: without them Claude Code starts (or falls back) in its
   * default mode, where every action that needs approval asks.
   */
  private checkAutoMode(mode: ClaudePermissionMode | undefined) {
    if (this.host.chat.permissionMode !== 'auto' || !mode || mode === 'auto' || this.autoRefused || this.updating) return
    this.autoRefused = true
    this.host.notice('info', 'Auto mode is not available for this model or account, so Claude Code asks before acting, as in "Ask first".')
  }

  private reportCommands(commands: SlashCommand[]) {
    this.host.reportCommands(commands.filter((c) => !this.terminalCommands.has(c.name)))
  }

  /** Everything the last model call read or wrote is in the context now. */
  private trackUsage(reply: { model?: string; usage?: unknown }) {
    const usage = reply.usage as
      | { input_tokens?: number; output_tokens?: number; cache_read_input_tokens?: number | null; cache_creation_input_tokens?: number | null }
      | undefined
    if (!usage) return
    if (reply.model) this.model = reply.model
    const used =
      (usage.input_tokens ?? 0) +
      (usage.cache_read_input_tokens ?? 0) +
      (usage.cache_creation_input_tokens ?? 0) +
      (usage.output_tokens ?? 0)
    if (used <= 0) return
    this.lastUsed = used
    if (this.contextWindow) this.host.setContextUsage({ used, window: this.contextWindow })
  }

  /**
   * The turn's tokens and cost. Claude Code reports running totals (every model, subagents included) since the
   * process started, and a resumed conversation's first result starts from the totals saved with it: the turn is the
   * difference with this process's last result, else with the totals the chat kept for this conversation.
   */
  private reportUsage(modelUsage: Record<string, ModelUsage> | undefined, cost: number | undefined) {
    const models = Object.values(modelUsage ?? {})
    if (!models.length) return
    const totals: TurnUsage = {
      inputTokens: models.reduce((n, m) => n + m.inputTokens + m.cacheReadInputTokens + m.cacheCreationInputTokens, 0),
      outputTokens: models.reduce((n, m) => n + m.outputTokens, 0),
      cacheReadTokens: models.reduce((n, m) => n + m.cacheReadInputTokens, 0),
      cacheWriteTokens: models.reduce((n, m) => n + m.cacheCreationInputTokens, 0),
      ...(typeof cost === 'number' ? { costUsd: cost } : {})
    }
    const conversation = this.host.chat.providerSessionId
    const saved = this.host.chat.usageTotals
    const before = this.usageFrom ?? (saved && saved.conversation === conversation ? saved : undefined)
    this.usageFrom = totals
    this.host.addUsage(turnShare(totals, before), conversation ? { ...totals, conversation } : undefined)
  }

  /** The window comes with the turn's per-model totals; Claude Code's own count (as /context shows it) refines it. */
  private readContextWindow(modelUsage: Record<string, { contextWindow: number; canonicalModel?: string }> | undefined) {
    const entries = Object.entries(modelUsage ?? {})
    const main =
      entries.find(([key, u]) => key === this.model || u.canonicalModel === this.model) ??
      entries.sort(([, a], [, b]) => b.contextWindow - a.contextWindow)[0]
    if (main?.[1].contextWindow) this.contextWindow = main[1].contextWindow
    if (this.lastUsed && this.contextWindow) this.host.setContextUsage({ used: this.lastUsed, window: this.contextWindow })
    this.q
      ?.getContextUsage({ detail: 'summary' })
      .then((context) => {
        if (this.disposed || !context.maxTokens) return
        const used = context.categories.filter((c) => c.kind === 'used').reduce((sum, c) => sum + c.tokens, 0)
        this.contextWindow = context.rawMaxTokens || context.maxTokens
        this.host.setContextUsage({ used: used || context.totalTokens, window: this.contextWindow })
      })
      .catch(() => {})
  }

  async send(text: string, images: string[] = []) {
    if (!this.q) {
      this.listedCommands = false
      this.input = new InputChannel()
      this.abort = new AbortController()
      this.stderrTail = ''
      await this.start()
    }
    const blocks = await imageBlocks(images)
    const content = blocks.length ? [{ type: 'text' as const, text }, ...blocks] : text
    this.input.push({ type: 'user', message: { role: 'user', content }, parent_tool_use_id: null })
  }

  async interrupt() {
    try {
      await this.q?.interrupt()
    } catch {
      this.abort.abort()
    }
  }

  dispose() {
    this.disposed = true
    this.input.close()
    this.abort.abort()
    this.keyFile?.dispose()
    this.keyFile = undefined
  }
}
