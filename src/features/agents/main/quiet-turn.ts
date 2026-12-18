import { tmpdir } from 'node:os'
import { query, type Options } from '@anthropic-ai/claude-agent-sdk'
import { Codex, type CodexOptions, type ModelReasoningEffort, type ThreadOptions } from '@openai/codex-sdk'
import type { CreateSessionOptions, SessionEvent } from '@microsoft/copilot-sdk'
import type { ProviderId } from '../../../shared/core/agents'
import { launchOptions, providerUsable } from '../shared'
import { claudeEnv, claudeLaunch } from './claude'
import { agentCatalogs } from './catalog'
import { codexExecutable, codexSpeed, withPathDirs } from './codex'
import { codexFree } from './codex-workspaces/turns'
import { claudeConnection, codexConnection } from './connections'
import { copilotEffort } from './copilot'
import { copilotClient, stopCopilotClient } from './copilot-cli'
import { agentsHost } from './host'
import { writeKeyFile } from './key-file'
import { providerPath, providerStatuses } from './status'

/**
 * A quiet turn: one answer of an agent the user installed, outside any project and any chat (no tools, no thinking, no
 * MCP servers, settings, skills or memory of the user's, nothing kept where the CLI can show it again). What names a
 * session (`title.ts`) and what writes for an app (`write.ts`) ask through it.
 */

/** The longest a quiet turn may run when its caller's signal never stops it (Copilot's `sendAndWait` needs one). */
export const QUIET_TURN_MAX_MS = 120_000

/** One quiet turn's question. */
export interface QuietAsk {
  /** The instructions: the whole system prompt where the agent takes one (Claude Code, Copilot), else before `prompt`. */
  system: string
  prompt: string
  /** A model of the agent (fitted to its connection). */
  model: string
  /** The effort wanted ("low"), fitted to the model; none for a model without levels. */
  effort?: string
  signal: AbortSignal
  /** The answer so far, as it comes, where the agent streams it (Claude Code, Copilot). */
  onText?: (text: string) => void
}

/** One agent's quiet turn: whether it can run now, and one answer from it. */
export interface QuietAsker {
  usable(): Promise<boolean>
  /** The agent's answer, or a throw. */
  ask(request: QuietAsk): Promise<string>
}

const usableNow = async (id: ProviderId) => providerUsable(await providerStatuses(), id)

/** The environment of an agent started for no project: the global variables only. */
const globalEnv = () => agentsHost().agentEnv('', undefined, undefined)

/** The model as the agent's connection serves it, and the effort fitted to it (none for a model without levels). */
const fitted = (provider: ProviderId, model: string, effort: string | undefined) =>
  launchOptions(agentsHost().settings(), agentCatalogs(), { provider, model, ...(effort && { effort }) })

/** Claude Code's options for a quiet turn: one turn, no tools, thinking, settings, plugins or MCP servers, nothing saved. */
export function claudeQuietOptions({ system, model, effort, stream }: { system: string; model: string; effort?: string; stream?: boolean }): Options {
  return {
    // Nothing of a project: a folder the CLI only starts in.
    cwd: tmpdir(),
    model,
    ...(effort && { effort: effort as Options['effort'] }),
    systemPrompt: system,
    tools: [],
    maxTurns: 1,
    thinking: { type: 'disabled' },
    persistSession: false,
    // No hooks, plugins, skills or MCP servers of the user's: one plain answer.
    settingSources: [],
    strictMcpConfig: true,
    ...(stream && { includePartialMessages: true })
  }
}

/** The text a Claude Code stream event adds to the main answer, '' for any other event. */
export function claudeDelta(message: { type: string; parent_tool_use_id?: string | null; event?: unknown }): string {
  if (message.type !== 'stream_event' || message.parent_tool_use_id) return ''
  const event = message.event as { type?: string; delta?: { type?: string; text?: unknown } } | undefined
  return event?.type === 'content_block_delta' && event.delta?.type === 'text_delta' && typeof event.delta.text === 'string' ? event.delta.text : ''
}

/** The user's installed Claude Code, on the connection picked in Settings → Agents. */
const claudeQuietAsker: QuietAsker = {
  usable: () => usableNow('claude'),
  async ask({ system, prompt, model, effort, signal, onText }) {
    const executable = await providerPath('claude')
    if (!executable) throw new Error('Claude Code is not installed.')
    const controller = new AbortController()
    signal.addEventListener('abort', () => controller.abort(), { once: true })
    // The connection's key through an apiKeyHelper, as a chat's runner does: never in Claude Code's env.
    const connection = claudeConnection(globalEnv())
    const keyFile = connection.key ? writeKeyFile(agentsHost().keysFolder, 'claude-key', connection.key) : undefined
    const run = fitted('claude', model, effort)
    try {
      const options: Options = {
        ...claudeLaunch(executable),
        ...claudeQuietOptions({ system, model: run.model, effort: run.effort, stream: !!onText }),
        ...(keyFile && { settings: { apiKeyHelper: keyFile.command } }),
        env: await claudeEnv(connection.env),
        abortController: controller
      }
      let sofar = ''
      for await (const m of query({ prompt, options })) {
        const delta = onText ? claudeDelta(m) : ''
        if (delta) onText?.((sofar += delta))
        if (m.type !== 'result') continue
        if (m.subtype === 'success') return m.result
        throw new Error(`Claude Code ended with ${m.subtype}`)
      }
      throw new Error('Claude Code gave no answer.')
    } finally {
      keyFile?.dispose()
    }
  }
}

/**
 * Codex's thread for a quiet turn: read-only sandbox, never asks, no web search, outside any project. The SDK has no
 * `--ephemeral`: Codex keeps the thread in its own history like any `codex exec` (why it never writes for apps).
 */
export function codexQuietThread(model: string, effort: string | undefined): ThreadOptions {
  return {
    model,
    modelReasoningEffort: effort as ModelReasoningEffort | undefined,
    sandboxMode: 'read-only',
    approvalPolicy: 'never',
    webSearchMode: 'disabled',
    workingDirectory: tmpdir(),
    skipGitRepoCheck: true
  }
}

/** The `config` overrides of a quiet `codex exec`: the connection's provider, no Fast, and none of the user's MCP servers. */
export function codexQuietConfig(connection: ReturnType<typeof codexConnection>): NonNullable<CodexOptions['config']> {
  // An empty table goes out as `-c mcp_servers={}`, which replaces the user's own for this run.
  return { ...(connection.config as NonNullable<CodexOptions['config']> | undefined), ...codexSpeed(false), mcp_servers: {} }
}

/** The user's installed Codex CLI, on the connection picked in Settings → Agents, as its runner starts it. Not streamed. */
const codexQuietAsker: QuietAsker = {
  usable: () => usableNow('codex'),
  async ask({ system, prompt, model, effort, signal }) {
    const installed = await providerPath('codex')
    if (!installed) throw new Error('Codex is not installed.')
    const { executable, pathDirs } = codexExecutable(installed)
    await codexFree(signal)
    const connection = codexConnection()
    const codex = new Codex({
      codexPathOverride: executable,
      apiKey: connection.apiKey,
      baseUrl: connection.baseUrl,
      env: withPathDirs({ ...globalEnv(), ...connection.env }, pathDirs),
      config: codexQuietConfig(connection)
    })
    const run = fitted('codex', model, effort)
    // Its own system prompt stays: the instructions go first in the message.
    const turn = await codex.startThread(codexQuietThread(run.model, run.effort)).run(`${system}\n\n${prompt}`, { signal })
    return turn.finalResponse
  }
}

/**
 * Copilot's session for a quiet turn: `system` as its whole system prompt, no tools, no custom instructions, config
 * discovery, memory or compaction, any permission refused, outside any project. Deleted after the answer.
 */
export function copilotQuietSession({ system, model, effort }: { system: string; model: string; effort?: string }): CreateSessionOptions {
  return {
    clientName: 'Renshi',
    workingDirectory: tmpdir(),
    model,
    ...(effort && { inference: { reasoningEffort: effort } }),
    enableConfigDiscovery: false,
    systemMessage: { mode: 'replace', content: system },
    tools: { availableTools: [] },
    instructions: { skipCustomInstructions: true },
    state: { infiniteSessions: { enabled: false }, memory: { enabled: false } },
    permissions: { onRequest: async () => ({ kind: 'reject', feedback: 'This answer needs no tools.' }) }
  }
}

/** The text a Copilot event adds to the main answer ('' for any other event, a subagent's included). */
export function copilotDelta(event: SessionEvent): string {
  return event.type === 'assistant.message_delta' && !event.agentId ? event.data.deltaContent : ''
}

/** The user's installed Copilot CLI, signed in as its runner is: its own process for one session, stopped after. */
const copilotQuietAsker: QuietAsker = {
  usable: () => usableNow('copilot'),
  async ask({ system, prompt, model, effort, signal, onText }) {
    const path = await providerPath('copilot')
    if (!path) throw new Error('Copilot is not installed.')
    const client = copilotClient(path, globalEnv(), tmpdir())
    const stop = () => void stopCopilotClient(client)
    signal.addEventListener('abort', stop, { once: true })
    try {
      await client.start()
      const run = fitted('copilot', model, undefined)
      // The effort as this account's model takes it, none when it has no levels or the list cannot be read.
      const info = effort ? (await client.listModels().catch(() => [])).find((m) => m.id === run.model) : undefined
      const reasoning = info && effort ? copilotEffort(info, effort) : undefined
      let sofar = ''
      const session = await client.createSession({
        ...copilotQuietSession({ system, model: run.model, effort: reasoning }),
        ...(onText && {
          events: {
            streaming: true,
            onEvent: (event: SessionEvent) => {
              const delta = copilotDelta(event)
              if (delta) onText((sofar += delta))
            }
          }
        })
      })
      try {
        const reply = await session.sendAndWait({ prompt }, QUIET_TURN_MAX_MS)
        if (!reply) throw new Error('Copilot gave no answer.')
        return reply.data.content
      } finally {
        await client.deleteSession(session.sessionId).catch(() => {})
      }
    } finally {
      signal.removeEventListener('abort', stop)
      await stopCopilotClient(client)
    }
  }
}

/**
 * Each agent's quiet turn. DeepSeek has none: its CLI runs only as an ACP agent (a version check, launch files, a
 * process, a handshake and a saved session for one answer).
 */
export const QUIET_ASKERS: Record<ProviderId, QuietAsker | null> = {
  claude: claudeQuietAsker,
  codex: codexQuietAsker,
  copilot: copilotQuietAsker,
  deepseek: null
}
