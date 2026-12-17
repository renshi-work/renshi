import type { McpUrls } from '../../../shared/core/app-servers'
import type { AgentCommand, AgentItem, AgentQuestion, BackgroundTask, ContextUsage, PermissionMode, ProviderId, TurnUsage } from '../../../shared/core/agents'
import type { AgentProfile } from '../../../shared/core/profiles'
import type { ResultContent as WholeResult, ResultSource } from '../../interactive-results/shared'
import type { TurnErrorCause } from './tested-versions'

/** What a runner reads of its session (core's `SessionMeta` has it). */
export interface RunnerSession {
  readonly id: string
  /** The folder the agent works in: the session's separate copy or the project folder. */
  readonly cwd: string
}

/** What a runner reads of its chat (core's `ChatMeta` has it): the agent, how it runs, the conversation to resume. */
export interface RunnerChat {
  readonly provider: ProviderId
  /** Model, effort and Fast as saved: a runner starts with them fitted to the model (`launchOptions`). */
  readonly model?: string
  readonly effort?: string
  readonly fast?: boolean
  /** One the agent and model offer (the chat fits it before each process). */
  readonly permissionMode: PermissionMode
  /** `running` while a turn is on (the agent starting one by itself is told apart by it). */
  readonly status: string
  /** Claude session id / Codex thread id / Copilot session id: the conversation to resume. */
  readonly providerSessionId?: string
  readonly contextUsage?: ContextUsage
  /** Claude Code's running totals for the conversation at its last turn (see `RunnerHost.addUsage`). */
  readonly usageTotals?: TurnUsage & { conversation: string }
}

type ToolRow = Extract<AgentItem, { kind: 'tool' }>

/**
 * What a runner writes with `upsert`: its words, a notice, or a tool call still running. A call ends through
 * `toolEnded` and goes on in the background through `toolInBackground`, never by sending its row again.
 */
export type RunnerItem = Exclude<AgentItem, { kind: 'tool' }> | (Omit<ToolRow, 'status' | 'stopped' | 'background' | 'images' | 'page'> & { status: 'running' })

/** How a tool call ended, as the agent reports it. */
export interface ToolResult {
  status: 'done' | 'error'
  /** Without one the row keeps what it showed. */
  output?: string
  /** The images it returned, base64 as the agent sent them: the chat keeps them as files. `output` never holds one. */
  images?: string[]
  /** The call that started the subagent that made it: only for a call the chat never saw start. */
  parent?: string
  /** Its name and input, when the agent reports the whole call at its end (Codex): they replace the row's. */
  call?: { name: string; input: unknown }
  /** An MCP tool's result whole, as MCP gives it, for the page its server ships (features/interactive-results). */
  whole?: WholeResult
}

/** A command as a running Claude Code reports it (`supportedCommands()`): core's `fromReported` puts it in our shape. */
export interface ReportedCommand {
  name: string
  description: string
  argumentHint: string
  builtin?: boolean
}

/**
 * The installed apps' connectors one agent gets in a chat, and the agent's own servers to leave out of this process
 * (the user picked the app's connector for that service). Core's apps work it out (`chatConnectors`).
 */
export interface RunnerConnectors {
  /** By the name the agent knows each under, at its address on the app's ToolServer. */
  servers: Array<{ name: string; url: string; /** Its tools are never deferred behind the agent's tool search. */ always?: boolean }>
  /** `config`: Copilot's own configuration of the server, given again with no tools (that leaves it out of a chat). */
  exclude: Array<{ name: string; config?: Record<string, unknown> }>
}

/**
 * One MCP server of a chat's agent, as the agent reports it. Main only: its address, error and `secrets` may hold keys,
 * so it is never logged nor sent to the window (features/mcp-servers makes what the window gets).
 */
export interface ReportedServer {
  name: string
  /** `used`: the agent called it and it answered (an agent that reports no status); `off`: turned off in the agent's settings. */
  status: 'connected' | 'failed' | 'needs-sign-in' | 'connecting' | 'off' | 'used' | 'unknown'
  /** Renshi turned it off in this chat, not the user. */
  offByRenshi?: true
  tools?: number
  error?: string
  /** Where it is set up; `agent`: it comes with the agent (or Renshi gave it). */
  from: 'user' | 'project' | 'claude.ai' | 'plugin' | 'organization' | 'agent'
  url?: string
  command?: string
  /** Its arguments and the values of its headers and variables: what an error must never repeat. */
  secrets?: string[]
}

/** A name whose value is a secret, whatever the value is. */
export const SECRET_NAME = /key|token|secret|pass|pwd|credential|auth|bearer|basic|cookie|signature/i

/** What a server's plain settings say: hidden, its errors would lose their own words. */
export const PLAIN_SETTINGS = new Set(
  (
    'error warn warning info debug trace verbose silent fatal notice log level true false null none yes no on off auto default enabled disabled ' +
    'production development staging test local remote start stop serve run connect dev build install exec read write readonly all ' +
    'mcp sse api http https stdio server servers stream streamable-http localhost npx npm node uvx python docker ' +
    'application/json application json text/event-stream text/html text html event-stream utf-8'
  ).split(' ')
)

/**
 * The values of a server's configuration that stay in main (`ReportedServer.secrets`): all but a plain setting word
 * (`LOG_LEVEL=error`). Under a secret's name such a word counts too (`DB_PASSWORD=error`, `--password error`), and so does each
 * word of the value (`Authorization: Digest test`).
 */
export function configSecrets(config: { args?: unknown; env?: unknown; headers?: unknown } | undefined): string[] {
  const values = (v: unknown, named: boolean): string[] => {
    const entries = v && typeof v === 'object' ? Object.entries(v) : []
    return entries.flatMap(([name, value], i) => {
      if (typeof value !== 'string') return []
      const label = named ? name : String(entries[i - 1]?.[1] ?? '')
      if (!SECRET_NAME.test(label)) return PLAIN_SETTINGS.has(value.toLowerCase()) ? [] : [value]
      const words = value.split(/[\s"'`,;=&]+/).filter((word) => word.length > 2 && !/^(?:bearer|basic|digest)$/i.test(word))
      return [...new Set([value, ...words])]
    })
  }
  return config ? [...values(config.args, false), ...values(config.env, true), ...values(config.headers, true)] : []
}

/**
 * What a provider needs from the chat that owns it (core's `Chat` implements it). What every runner needs app-wide
 * (settings, secrets) is the feature's `AgentsHost` (./host.ts).
 */
export interface RunnerHost {
  /** The session the chat belongs to: its folder. */
  readonly session: RunnerSession
  /** The chat: agent, model, permissions, conversation to resume. */
  readonly chat: RunnerChat
  /** Local MCP endpoints for this chat: Playwright MCP on its browser view, the reporting tools, the settings tools. */
  mcpUrls: McpUrls
  /** The chat's profile: which of the app's MCP servers its agent gets. */
  readonly profile: AgentProfile
  /** The environment the agent process runs with: the session's variables on top of the computer's. */
  env(): Record<string, string>
  /** The app's source when it lives outside the project (Settings → project), for the agent to read; undefined with none. */
  appRepository(): string | undefined
  /**
   * The `renshi` plugin of the session's folder, in Renshi's data folder (outside every working folder): `skills/` holds the
   * app's skills (Copilot's and DeepSeek's skill directory, Claude's plugin from `prepareContext`).
   */
  skillsPluginDir(): string
  /** The installed apps' connectors this chat's agent gets ("No profile": none). */
  connectors(): RunnerConnectors
  /**
   * The app's instructions for this chat's agent as they are now: appended to the system prompt at each process start,
   * or sent with a conversation's first message. What changes later, the chat tells itself with the user's next message
   * (docs/adr/0010-agents-are-told-what-changed.md), never a runner.
   */
  briefing(): string
  /**
   * A conversation began with the briefing this runner last read: the chat's first, or a new one because the saved one
   * could not be resumed. Not at a process start that resumes (Claude Code keeps the system prompt it recorded), nor at
   * a start that failed.
   */
  briefingDelivered(): void
  /**
   * The agent compacted its conversation: what it was told in it may be gone, the first message's briefing included
   * (Codex). Claude Code takes its process's system prompt from here on. DeepSeek never says it.
   */
  compacted(): void
  /** Writes the context folder for the agent about to start. Returns the plugin to load (Claude), when there are skills. */
  prepareContext(): { plugin?: string }
  /** Insert or update a transcript item (matched by id); a tool call only while it runs. */
  upsert(item: RunnerItem, opts?: { throttle?: boolean }): void
  /**
   * A tool call ended: the row keeps its name, input and time (`result.call` replaces the first two). A call the chat
   * never saw becomes a row of its own, nameless without `call`. After Stop, an error reads as cut off, not failed.
   */
  toolEnded(id: string, result: ToolResult): void
  /** A tool call went on in the background after it returned: its row says so (a call never seen: a nameless row). */
  toolInBackground(id: string): void
  notice(level: 'info' | 'error', text: string): void
  setProviderSessionId(id: string): void
  /** The model the agent picked for a chat started on its CLI's default (`chat.model` empty): the chat records it. */
  adoptModel(model: string): void
  /**
   * The agent's own id of the conversation's last message so far (Claude Code's message uuid), so a branched chat can
   * copy the conversation up to there (`forkConversation`). Agents in `EXACT_BRANCH` only.
   */
  conversationAt(ref: string): void
  /** How full the context window is, after each model call (or turn, when that is all the agent reports). */
  setContextUsage(usage: ContextUsage): void
  /**
   * Tokens (and cost) the turn in progress used: added up until it ends. `totals`: Claude Code's running totals for
   * its conversation, kept to count the next turn of a resumed conversation from.
   */
  addUsage(usage: TurnUsage, totals?: TurnUsage & { conversation: string }): void
  /** The commands and skills the running agent reports, in our shape (Copilot). */
  setCommands(commands: Omit<AgentCommand, 'insert'>[]): void
  /** The commands a running Claude Code reports, as it reports them. */
  reportCommands(commands: ReportedCommand[]): void
  /**
   * Called when a turn ends, successfully or not. `cause`: what the agent says its error is about, when it reports one
   * (its account, a limit, the provider's service).
   */
  turnEnded(error?: string, cause?: TurnErrorCause): void
  /** Ask the user whether a tool call may run. `page`: a server's page asked for it, not the agent (that server's name). */
  requestPermission(
    toolName: string,
    input: unknown,
    canAlwaysAllow: boolean,
    signal: AbortSignal,
    asker?: { page: string }
  ): Promise<'allow' | 'always' | 'deny'>
  /**
   * Asks the user the agent's questions (never an approval: asked in every permission mode). One list of chosen labels
   * (or typed text) per question, in order; null when the user skipped them or the turn ended. `toolUseId`: the call that
   * asked, whose row then shows the answers.
   */
  askQuestions(questions: AgentQuestion[], signal: AbortSignal, toolUseId?: string): Promise<string[][] | null>
  /** What the agent has running in the background now (replaces the last list). */
  setBackground(tasks: BackgroundTask[]): void
  /**
   * The MCP servers the agent has, each time it says something new of them. null: no process runs; 'unknown': one does
   * and cannot say (yet, or ever: DeepSeek, an older CLI).
   */
  setMcpServers(servers: ReportedServer[] | 'unknown' | null): void
  /** The agent started a turn by itself (it reacts to background work that ended): the chat works again without a user message. */
  turnStarted(): void
}

/** What changed on a chat whose agent may be running. */
export interface RunnerChange {
  model?: boolean
  permissionMode?: boolean
  /** Its effort or Fast. */
  options?: boolean
}

export interface Runner {
  /** `images`: absolute paths of PNG, JPEG, GIF or WebP files the message carries as images (also named in `text`). */
  send(text: string, images?: string[]): Promise<void>
  interrupt(): Promise<void>
  dispose(): void
  /** Stops one background task (`BackgroundTask.id`). */
  stopTask?(id: string): Promise<void>
  /** Stops one subagent at work, by the call that started it (`SUBAGENT_STOP`). */
  stopSubagent?(toolUseId: string): Promise<void>
  /**
   * The chat's model, its options or its permission mode changed: applied to the running process when the agent can
   * (true), so it keeps its background work; false or a throw: the next message starts a new process with them.
   */
  update?(change: RunnerChange): Promise<boolean>
  /** Reads its MCP servers' state again; `reconnect`: first connects again those that are not connected, never a working one. */
  checkMcpServers?(reconnect: boolean): Promise<void>
  /** Starts the sign-in to one of its MCP servers: the address to open in the browser ('' when it was signed in already). */
  signInMcpServer?(name: string): Promise<string>
  /** The pages its MCP servers ship for their tools' results (features/interactive-results); absent: it shows none. */
  readonly pages?: ResultSource
}

export function truncate(text: string, max = 6000): string {
  return text.length > max ? `${text.slice(0, max)}\n… (${text.length - max} more characters)` : text
}

/** A tool result's content, its words apart from its images. */
export interface ResultContent {
  output: string
  /** Each image's data, base64 as the agent sent it. */
  images?: string[]
}

/** The base64 data of an image in a result: MCP's and ACP's `{ data, mimeType }` (`blob` in a resource), Anthropic's `{ source: { data, media_type } }`. */
function imageData(value: unknown): string | undefined {
  if (!value || typeof value !== 'object') return undefined
  const v = value as { type?: unknown; data?: unknown; blob?: unknown; mimeType?: unknown; media_type?: unknown; source?: unknown }
  if (v.type === 'image' && v.source) return imageData(v.source)
  const image = v.type === 'image' || /^image\//i.test(String(v.mimeType ?? v.media_type ?? ''))
  const data = v.data ?? v.blob
  return image && typeof data === 'string' ? data : undefined
}

/**
 * MCP / Anthropic tool-result content as display text and images. The images never stay in the text, even in content
 * shown as JSON: it goes to the transcript and Send feedback. An image given by address, without data, reads "[image]".
 */
export function resultContent(content: unknown): ResultContent {
  const images: string[] = []
  const done = (output: string): ResultContent => ({ output: truncate(output), ...(images.length && { images }) })
  if (typeof content === 'string') return done(content)
  if (content === undefined || content === null) return done('')
  if (!Array.isArray(content)) {
    const text = JSON.stringify(
      content,
      (_key, value: unknown) => {
        const data = imageData(value)
        if (data === undefined) return value
        images.push(data)
        return { type: 'image' }
      },
      2
    )
    return done(text)
  }
  const text = content.map((block: { type?: string; text?: string } | null) => {
    if (block?.type === 'text') return block.text ?? ''
    if (block?.type !== 'image') return ''
    const data = imageData(block)
    if (data === undefined) return '[image]'
    images.push(data)
    return ''
  })
  return done(text.filter(Boolean).join('\n'))
}
