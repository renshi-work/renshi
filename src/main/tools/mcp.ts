import { createHmac, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto'
import { createServer, type IncomingMessage, type Server as HttpServer, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js'
import { isInitializeRequest } from '@modelcontextprotocol/sdk/types.js'
import { hasAppTools } from '../../shared/profiles'
import { ASK_TOOL, chatModel, modelLabel } from '../../features/agents/shared'
import type { AgentProfile } from '../../shared/core/profiles'
import type { ChatId } from '../../shared/core/ids'
import type { ChatMeta } from '../../shared/core/sessions'
import { registerBrowserTools } from '../../features/browsers/main'
import { registerDownloadTools } from '../../features/downloads/main'
import { registerTestTools } from '../../features/tests/main'
import { registerFindingTools, type FindingToolsContext } from '../../features/findings/main'
import { registerAgentArtifactTools, registerCreateArtifactTool } from '../../features/agent-artifacts/main'
import type { AppServer, McpUrls } from '../../shared/core/app-servers'
import { builtInTestsReason, connectorRefusal, connectorServer, registerAppPageTools, registerAppTools, type AppToolsContext } from '../../features/apps/main'
import { SERVER_NAME } from '../../features/apps/shared'
import { registerRoutineTools, type RoutineToolsContext } from '../../features/routines/main'
import { agentCatalogs } from '../../features/agents/main'
import { registerAskTool, registerSettingsTools, type SettingsToolsContext } from './settings-server'
import type { Chat } from '../chats/chat'
import type { Session } from '../sessions/session'
import { listProjects } from '../projects/projects'
import { getSettings } from '../settings'
import { chatToolContext, type ChatToolContext } from './context'
import { BrowserConnections } from './browser-connections'

/** The app's servers whose tools are registered afresh for each request (the browser's Playwright MCP is not). */
export type ToolServerName = Exclude<AppServer, 'playwright'>

/** A group of tools on one of the app's stateless servers, and the chats that get it. */
export interface ToolGroup {
  readonly server: ToolServerName
  /** Which chats get it, by their agent where that matters (left out: every chat with a profile). */
  when?(chat: Pick<ChatMeta, 'provider'>): boolean
  /** Registers its tools, narrowing the request's context to what they need. */
  register(server: McpServer, ctx: ChatToolContext): void
}

/** The reporting tools' part: the session's findings, and the page the chat's agent is on (its current browser's, when it drives one; never opens a browser). */
const findingsContext = ({ session, chat }: ChatToolContext): FindingToolsContext => ({
  findings: session.findings,
  chatId: chat.id,
  page() {
    const page = chat.browsers.currentPage()
    return page && { url: () => page.state().url, screenshot: () => page.screenshot() }
  }
})

/** The app tools' part: the session's artifacts (an app is a folder artifact) and the chat's dealings with the apps. */
const appToolsContext = ({ session, chat, signal, approve, askQuestions }: ChatToolContext): AppToolsContext => ({
  sessionId: session.meta.id,
  permissionMode: () => chat.meta.permissionMode,
  artifacts: {
    rescan: () => session.agentArtifacts.store.rescan(),
    byPath: (path) => session.agentArtifacts.store.byPath(path),
    folderOf: (id) => session.agentArtifacts.store.folderOf(id),
    show: (id, page) => session.agentArtifacts.show(id, page)
  },
  apps: chat.apps,
  approve,
  askQuestions,
  signal
})

/** The settings tools' part of the context. */
const settingsContext = ({ session, chat, signal, approve, approveProjectCode }: ChatToolContext): SettingsToolsContext => ({
  session: session.meta,
  chat: chat.meta,
  signal,
  approve,
  navigateIfBlank: (url) => chat.browsers.navigateIfBlank(url),
  runSetupScript: (timeoutMs, beforeStart) => session.runSetupForAgent(timeoutMs, signal, beforeStart),
  approveProjectCode
})

/** The routine tools' part: the app's routines, and what naming a routine's place and model takes. */
const routinesContext = ({ routines, session, chat, approve }: ChatToolContext): RoutineToolsContext => ({
  routines,
  session: session.meta,
  chat: chat.meta,
  approve,
  projects: listProjects,
  projectSettings: (path) => getSettings().projects[path],
  modelName: (setup) => modelLabel(agentCatalogs(), setup.provider, chatModel(getSettings(), setup))
})

/**
 * Every tool group of the app's stateless servers, in the order the agent lists them. `qa`: the reporting tools that
 * feed the Findings tab and the Playwright suite's test batches (results), the session's browsers and their downloads
 * (browser control itself is Playwright MCP's job), the agent's artifacts. `settings`: Renshi's settings, the project and
 * the skills (tools/settings-server/), the installed apps' pages (features/apps), the routines (features/routines), and `ask_user` for Codex, which has no
 * question tool of its own (Claude Code and Copilot do). A chat with "No profile" reaches none of them (a 403, `serverRefusal`).
 */
export const TOOL_GROUPS: readonly ToolGroup[] = [
  { server: 'qa', register: (server, ctx) => registerFindingTools(server, findingsContext(ctx)) },
  {
    server: 'qa',
    // Only where the Testing app is installed and cannot start: its own server has these tools (never both in one chat).
    register: (server, { session, chat, signal, approveProjectCode }) => {
      if (builtInTestsReason(session.meta.project)) registerTestTools(server, { tests: session.tests, chatId: chat.id, signal, approveRun: (toolName, change) => approveProjectCode(toolName, { change }) })
    }
  },
  { server: 'qa', register: (server, { chat, signal }) => registerBrowserTools(server, { browsers: chat.browsers.agent, signal }) },
  {
    server: 'qa',
    register: (server, { session, chat, signal }) => registerDownloadTools(server, { downloads: session.downloads, chatId: chat.id, signal })
  },
  // The artifact tools, with the tools that build apps listed after create_artifact.
  { server: 'qa', register: (server, { session }) => registerCreateArtifactTool(server, { artifacts: session.agentArtifacts.store }) },
  { server: 'qa', register: (server, ctx) => registerAppTools(server, appToolsContext(ctx)) },
  { server: 'qa', register: (server, { session }) => registerAgentArtifactTools(server, { artifacts: session.agentArtifacts.store, files: session.projectFiles.comments }) },
  { server: 'settings', register: (server, ctx) => registerSettingsTools(server, settingsContext(ctx)) },
  // The installed apps' pages in the session's workspace: no setting, but for every chat with a profile, as the apps' connectors are.
  { server: 'settings', register: (server, { session }) => registerAppPageTools(server, { sessionId: session.meta.id }) },
  { server: 'settings', register: (server, ctx) => registerRoutineTools(server, routinesContext(ctx)) },
  // Claude Code and Copilot ask with their own tool; Codex and DeepSeek have none Renshi can answer.
  { server: 'settings', when: (chat) => ASK_TOOL[chat.provider], register: (server, { askQuestions }) => registerAskTool(server, { askQuestions }) }
]

/** Registers on `server` the tools of `name` that the request's chat gets. */
export function registerChatTools(server: McpServer, name: ToolServerName, ctx: ChatToolContext) {
  for (const group of TOOL_GROUPS) if (group.server === name && (group.when?.(ctx.chat.meta) ?? true)) group.register(server, ctx)
}

/** Why a chat may not use one of the app's servers: it runs with "No profile" (its runner registers none; a stale agent process may still call them). */
export function serverRefusal(profile: AgentProfile, server: AppServer): string | undefined {
  if (hasAppTools(profile)) return undefined
  const what = { playwright: 'the browser', qa: "the app's reporting tools", settings: "Renshi's settings tools" }[server]
  return `This chat runs without a profile and has no access to ${what}. The user can start a new chat with a profile.`
}

const jsonError = (res: ServerResponse, status: number, code: number, message: string) => {
  if (res.headersSent) return
  res.writeHead(status, { 'Content-Type': 'application/json' })
  res.end(JSON.stringify({ jsonrpc: '2.0', error: { code, message }, id: null }))
}

/**
 * Answers one MCP request with a fresh server (`make`), closed with the request: the app's own servers and app
 * connectors are stateless. A dropped request aborts `signal`, which cancels a pending approval.
 */
async function serveStateless(req: IncomingMessage, res: ServerResponse, make: (signal: AbortSignal) => Pick<McpServer, 'connect' | 'close'>, listed: (count: number) => void) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST')
    return jsonError(res, 405, -32000, 'Method not allowed.')
  }
  const body = await readJson(req)
  const aborted = new AbortController()
  const server = make(aborted.signal)
  const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true })
  countTools(transport, listed)
  res.on('close', () => {
    aborted.abort()
    void transport.close()
    void server.close()
  })
  await server.connect(transport)
  await transport.handleRequest(req, res, body)
}

/**
 * Tells `listed` how many tools each answer to `tools/list` gives: the only message whose result has a `tools` array.
 * The message itself goes out unchanged.
 */
function countTools(transport: StreamableHTTPServerTransport, listed: (count: number) => void) {
  const send = transport.send.bind(transport)
  transport.send = (message, options) => {
    const tools = 'result' in message ? message.result.tools : undefined
    if (Array.isArray(tools)) listed(tools.length)
    return send(message, options)
  }
}

const isToolCall = (body: unknown): boolean =>
  Array.isArray(body) ? body.some(isToolCall) : (body as { method?: unknown } | null)?.method === 'tools/call'

async function readJson(req: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = []
  for await (const chunk of req) chunks.push(chunk as Buffer)
  return JSON.parse(Buffer.concat(chunks).toString('utf8') || 'null')
}

/**
 * A loopback-only HTTP server that Claude Code, Codex, Copilot and DeepSeek connect to over
 * MCP. Each chat gets these endpoints:
 *   /mcp/<token>/<session>/<chat>/browser  Playwright MCP, driving the chat's current browser
 *   /mcp/<token>/<session>/<chat>/report   record_check / report_bug, downloads
 *   /mcp/<token>/<session>/<chat>/settings Renshi's settings, the session's project and the skills (tools/settings-server/)
 *   /mcp/<token>/<session>/<chat>/app/<installation>/<server>/<name>  one of an installed app's servers (features/apps)
 * The token is the chat's own (an HMAC of its session and chat under a secret kept in memory for the app run): it
 * keeps other local processes out, and a chat's agent process, which knows only its own, out of other chats' tools.
 * The same paths without `<token>/` take it from `Authorization: Bearer <token>` instead (Codex, `bearerUrl`): an
 * agent's server config that other processes can read (a command line) then holds no token.
 */
export class ToolServer {
  private server: HttpServer | null = null
  private listening = 0
  /** Signs each chat's token; changes every app run. */
  private readonly secret = randomBytes(32)
  /** Live Playwright MCP connections, by MCP session id. Playwright keeps per-connection state (element refs). */
  private browserTransports = new BrowserConnections<StreamableHTTPServerTransport>()

  /** `resolveChat` finds an open chat of that session (and the session), or nothing. */
  constructor(private resolveChat: (sessionId: string, chatId: ChatId) => { chat: Chat; session: Session } | undefined) {}

  async start(): Promise<void> {
    this.server = createServer((req, res) => void this.handle(req, res))
    await new Promise<void>((resolve, reject) => {
      this.server!.once('error', reject)
      this.server!.listen(0, '127.0.0.1', resolve)
    })
    this.listening = (this.server.address() as AddressInfo).port
  }

  /** Its loopback port once started (an app's code may not reach it). */
  get port(): number | undefined {
    return this.listening || undefined
  }

  stop() {
    this.close(() => true)
    this.server?.close()
    this.server = null
  }

  /** Drops a closed or deleted chat's Playwright connections. */
  closeChat(chatId: ChatId) {
    this.close((entry) => entry.chatId === chatId)
  }

  /** Drops a deleted session's Playwright connections. */
  closeSession(sessionId: string) {
    this.close((entry) => entry.sessionId === sessionId)
  }

  private close(match: (entry: { sessionId: string; chatId: string }) => boolean) {
    for (const { transport } of this.browserTransports.take(match)) void transport.close()
  }

  /** The token in a chat's URLs: it addresses that chat's tools only. */
  private tokenFor(sessionId: string, chatId: string): string {
    return createHmac('sha256', this.secret).update(`${sessionId}/${chatId}`).digest('hex').slice(0, 32)
  }

  /** Whether `token` (from a request's path) is the token of that chat. */
  private isTokenOf(token: string, sessionId: string, chatId: string): boolean {
    const expected = Buffer.from(this.tokenFor(sessionId, chatId))
    const given = Buffer.from(token)
    return given.length === expected.length && timingSafeEqual(given, expected)
  }

  urlsFor(sessionId: string, chatId: ChatId): McpUrls {
    const token = this.tokenFor(sessionId, chatId)
    const base = `http://127.0.0.1:${this.listening}/mcp/${token}/${sessionId}/${chatId}`
    return { browser: `${base}/browser`, report: `${base}/report`, settings: `${base}/settings`, apps: `${base}/app`, token }
  }

  private async handle(req: IncomingMessage, res: ServerResponse) {
    const [, root, ...rest] = (req.url ?? '').split('?')[0].split('/')
    // `/mcp/<session>/<chat>/…` with the token in the Authorization header, or `/mcp/<token>/<session>/<chat>/…`.
    const bearer = /^Bearer (\S+)$/i.exec(req.headers.authorization ?? '')?.[1]
    const [token, sessionId, chatId, kind, installationId, appServer, serverName] =
      (bearer ? [[bearer, ...rest], rest] : [rest]).find(([t, s, c]) => t && s && c && this.isTokenOf(t, s, c)) ?? []
    const found = root === 'mcp' && token && sessionId && chatId ? this.resolveChat(sessionId, chatId as ChatId) : undefined
    if (!found) {
      res.writeHead(404).end()
      return
    }
    const { chat: target, session } = found
    if (kind === 'app' && installationId && SERVER_NAME.test(appServer ?? '') && serverName) {
      const holderId = decodeURIComponent(installationId)
      const refusal = connectorRefusal(target.profile, holderId, session.meta)
      if (refusal) return jsonError(res, 403, -32001, refusal)
      try {
        // The app's server itself stays open in main (features/apps).
        await serveStateless(req, res, (signal) =>
          connectorServer(
            holderId,
            appServer,
            decodeURIComponent(serverName),
            {
              sessionId,
              chatId: target.id,
              permissionMode: () => target.meta.permissionMode,
              approveJob: (toolName, ask, on) => target.approveJob(toolName, ask, on),
              apps: target.apps
            },
            signal
          ),
          (count) => target.mcp.toolsListed(decodeURIComponent(serverName), count)
        )
      } catch (err) {
        jsonError(res, 500, -32603, err instanceof Error ? err.message : 'Internal error')
      }
      return
    }
    if (kind !== 'browser' && kind !== 'report' && kind !== 'settings') {
      res.writeHead(404).end()
      return
    }
    const server: AppServer = kind === 'browser' ? 'playwright' : kind === 'report' ? 'qa' : kind
    const refusal = serverRefusal(target.profile, server)
    if (refusal) return jsonError(res, 403, -32001, refusal)
    try {
      if (server === 'playwright') await this.handleBrowser(req, res, target, sessionId, chatId)
      else
        await serveStateless(req, res, (signal) => {
          const mcp = new McpServer({ name: server, version: '0.2.0' })
          registerChatTools(mcp, server, chatToolContext(session, target, signal))
          return mcp
        }, (count) => target.mcp.toolsListed(server, count))
    } catch (err) {
      jsonError(res, 500, -32603, (err as { message?: string } | undefined)?.message ?? 'Internal error')
    }
  }

  /** Stateful: one Playwright MCP server per agent connection. */
  private async handleBrowser(req: IncomingMessage, res: ServerResponse, chat: Chat, sessionId: string, chatId: string) {
    const body = req.method === 'POST' ? await readJson(req) : undefined
    const header = req.headers['mcp-session-id']
    const existing = typeof header === 'string' ? this.browserTransports.get(header) : undefined
    if (typeof header === 'string' && existing) {
      this.browserTransports.seen(header)
      // The call's response goes out on this request: it ends when the response does.
      if (isToolCall(body)) {
        res.once('close', chat.browsers.using())
        res.once('close', this.browserTransports.call(header))
      }
      await existing.transport.handleRequest(req, res, body)
      return
    }
    if (req.method !== 'POST' || !isInitializeRequest(body)) {
      // Unknown or expired connection (for example after an app restart): the client re-initializes on 404.
      return jsonError(res, header ? 404 : 400, -32001, 'No such MCP session. Send an initialize request first.')
    }
    const server = await chat.browsers.createServer()
    const transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: () => randomUUID(),
      onsessioninitialized: (id) => {
        this.browserTransports.add(id, { transport, sessionId, chatId })
        // The chat's agent process started anew (Codex: every turn): its older, idle connections go.
        for (const old of this.browserTransports.superseded(chatId, id)) {
          const superseded = this.browserTransports.get(old)
          this.browserTransports.delete(old)
          void superseded?.transport.close()
        }
      }
    })
    countTools(transport, (count) => chat.mcp.toolsListed('playwright', count))
    transport.onclose = () => {
      if (transport.sessionId) this.browserTransports.delete(transport.sessionId)
      void server.close().catch(() => {})
    }
    await server.connect(transport)
    await transport.handleRequest(req, res, body)
  }
}
