import { inRange, olderThan } from '../../../main/platform'
import type { PermissionMode, ProviderId } from '../../../shared/core/agents'
import type { AgentOutdated } from '../shared'

/** One MCP server an ACP agent gets: the app's own (playwright, qa, settings) or an installed app's connector. */
export interface AcpServer {
  name: string
  url: string
  /** How long one of its tool calls may take (the agent's default otherwise): tests, downloads and approvals wait long. */
  timeoutMs?: number
}

/** An API key connection set up in Settings → Agents (the key from Renshi's keychain), passed to the agent at launch. */
export interface ApiKeyConnection {
  apiKey?: string
  baseUrl?: string
}

/** What one launch of an ACP agent is for: the chat's place, model and permissions, and what the app gives it. */
export interface AcpContext {
  cwd: string
  model: string
  effort: string
  permissionMode: PermissionMode
  servers: AcpServer[]
  /** The app's skills folder (`.context/skills`), when the chat's profile has skills. */
  skillsDir?: string
  /** A private folder for launch files, removed with the process. */
  scratch: string
  /** The environment the agent starts with (the user's, the session's variables; the connection's key, `withConnection`). */
  env: Record<string, string>
  /** The API key connection Renshi passes; undefined: the agent runs on its CLI's own sign-in. */
  apiKey?: ApiKeyConnection
  /** The route to the models this launch runs on, for agents that have several (`prepare`'s; DeepSeek: account or API key). */
  route?: string
}

/**
 * An agent Renshi drives over the Agent Client Protocol: everything that is not ACP itself. A new ACP CLI is a
 * `ProviderId`, its user-facing entries and one of these (DeepSeek's: ./deepseek.ts), given to `AcpRunner` by
 * `createRunner`.
 */
export interface AcpAgent {
  id: ProviderId
  /** Arguments that put the CLI in ACP mode over stdio. */
  args: string[]
  /** A Node script (run on the user's node, never Electron's) or a native binary. */
  runtime: 'node' | 'native'
  /** The oldest version Renshi works with (`--version`; pre-releases count, `0.2.2-rc.5`). */
  minVersion?: string
  /** The Node.js a `node` agent runs on, as its current version's `engines` says (an installed one's own is read first). */
  nodeRange?: string
  /**
   * The environment with the key (and endpoint) of an API key connection set up in Renshi in place of the user's own
   * variables for them; `env` as it is when the agent runs on its CLI's own sign-in (`key` undefined).
   */
  withConnection?(env: Record<string, string>, key: ApiKeyConnection | undefined): Record<string, string>
  /** Variables for this launch (on top of `ctx.env`): the sandbox of this permission mode. */
  env(ctx: AcpContext): Record<string, string>
  /**
   * Launch work beyond argv and env (files written to `ctx.scratch`): more arguments, and where the MCP servers went.
   * `mcp: 'launch'` = given here, so `session/new` gets none. Without it, servers go in `session/new`. `route`: the
   * route to the models it chose, kept as the launch's `route`.
   */
  prepare?(ctx: AcpContext): { args: string[]; mcp: 'session' | 'launch'; route?: string }
  /** The name the agent gives a server's tools (`mcp__<name>__…`) when it changes the one Renshi gives. Default: as given. */
  serverName?(name: string): string
  /** The agent's tool names → Renshi's row names, where ACP's `kind` does not tell. */
  toolNames: Record<string, string>
  /** A model option's value → the model id Renshi lists (undefined: not one this launch may use). Default: the value. */
  modelId?(value: string, ctx: AcpContext): string | undefined
  /** What cannot change on a live process (DeepSeek: the model, since its image support is fixed at start). */
  restartOn?: { model?: boolean }
  /** A failed turn's message in the user's words, for the launch it came from (undefined: shown as the agent wrote it). */
  errorText?(message: string, ctx?: AcpContext): string | undefined
}

/**
 * Why an install of `agent` cannot run for Renshi, from its `--version` line: too old (`agent`), or, for a `node` agent, on
 * a Node.js outside its range (`node`). `node`: the version that runs it ('' when there is none) and the range its own
 * package.json asks for; not given, only an agent that printed no version is taken for one on a Node.js too old for it.
 * Undefined when it can run.
 */
export function acpOutdated(agent: AcpAgent, version: string, node?: { version: string; range?: string }): AgentOutdated | undefined {
  const old = olderThan(version, agent.minVersion ?? '0.0')
  if (old) return 'agent'
  if (agent.runtime !== 'node') return undefined
  if (!node) return old === undefined ? 'node' : undefined
  // One that answers is held to its own range only: an older version than the current one may take an older Node.js.
  const range = node.range ?? (old === undefined ? agent.nodeRange : undefined)
  if (!range) return old === undefined ? 'node' : undefined
  const fits = inRange(node.version, range)
  return fits === false || (fits === undefined && old === undefined) ? 'node' : undefined
}

/** "Node.js 24.22.3 or a later 24, or 26.13.1 or newer": the Node.js of a range, in a sentence. */
export function nodeNeeded(range: string | undefined): string {
  const parts = range?.split('||').map((part) => /^\s*(>=|\^)\s*(\d+)([\d.]*)\s*$/.exec(part)) ?? []
  if (!parts.length || parts.some((part) => !part)) return 'a newer Node.js'
  return `Node.js ${parts.map((part) => `${part![2]}${part![3]} or ${part![1] === '^' ? `a later ${part![2]}` : 'newer'}`).join(', or ')}`
}
