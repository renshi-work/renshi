import { appVersion } from '../electron'
import { StreamableHTTPError } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { Server } from '@modelcontextprotocol/sdk/server/index.js'
import { CallToolRequestSchema, ListToolsRequestSchema, type CallToolResult, type Tool } from '@modelcontextprotocol/sdk/types.js'
import type { PermissionMode } from '../../../../shared/core/agents'
import type { ChatId } from '../../../../shared/core/ids'
import type { AgentProfile } from '../../../../shared/core/profiles'
import { isNoProfile } from '../../../../shared/core/no-profile'
import {
  type AppConnectorState,
  type AppServerDef,
  type ConnectorTool,
  type ForPerson,
  type ToolAsks,
  type ServerNames,
  connectorOf,
  isPackageServer,
  isPreviewHolder,
  isRemoteServer,
  previewSource,
  runningServers,
  serverKeys,
  serverLabel,
  serverService,
  serverTitle,
  toolAccess
} from '../../shared'
import { appsHost, getSettings } from '../host'
import type { ChatSession } from './agent-connectors'
import type { ChatApps } from './chat-apps'
import { answerLinks } from './item-links'
import { appInProject, holder, holderManifest, holderName, saveHolder } from '../keys/holders'
import { packageSource } from './package-source'
import { ASKS_META, ownSource } from './own-source'
import type { JobAsk } from '../../../../main/jobs/session-jobs'
import { remoteSource, SourceError, toolResult, type ToolSource } from './tool-source'
import { errorMessage } from '../../../../shared/core/errors'

/**
 * The servers of an app's manifest (`mcp`), for an installation or a preview before its first Install: every function
 * here takes a holder id (`AppHolder.id`) and a server's name. Renshi opens the server's source (`ToolSource`), lists its
 * tools (kept in `AppInstallation.connectors` for the Tools tab) and serves the agent a proxy of it (`connectorServer`,
 * through the ToolServer): tools set Off are not listed, tools set Ask wait for the user's approval. Each server has its
 * own source and state, so one that is down touches no other.
 */

/** A server at work, with its tools as it listed them (input schemas included). */
interface Live {
  source: ToolSource
  tools: Tool[]
  at: number
}

/** By holder and server (`keyOf`). */
const live = new Map<string, Live>()
const connecting = new Map<string, Promise<Live>>()
const keyOf = (holderId: string, server: string) => `${holderId} ${server}`
/** A listing older than this is done again when an agent asks for the tools. */
const FRESH_MS = 10 * 60_000

/** The servers of a holder's app that run, in the manifest's order (a manifest that cannot be read has none). */
export const holderServers = (holderId: string) => runningServers(holderManifest(holderId))

const holderServer = (holderId: string, server: string): AppServerDef | undefined => holderServers(holderId).find((s) => s.name === server)?.def

/** A holder's server as people name it. */
export function serverNames(holderId: string, server: string): ServerNames {
  const label = serverLabel(holderManifest(holderId), server)
  const app = holderName(holderId)
  return label ? { label, app } : { label: app }
}

/** The needed keys a holder has not entered yet for one of its servers, by what people call them. */
export function missingServerKeys(holderId: string, def: AppServerDef): string[] {
  const has = holder(holderId)?.keys ?? []
  return serverKeys(def, holderManifest(holderId)?.keys).flatMap((key) => (has.includes(key.name) ? [] : [key.label ?? key.name]))
}

/**
 * Forgets a holder's live server, or all of them (a key changed, the installation went): the next use opens it again.
 * Resolves once what ran for them has ended.
 */
export async function resetConnector(holderId: string, server?: string): Promise<void> {
  const closing: (void | Promise<void>)[] = []
  for (const key of new Set([...live.keys(), ...connecting.keys()])) {
    if (server ? key !== keyOf(holderId, server) : !key.startsWith(keyOf(holderId, ''))) continue
    const current = live.get(key)
    live.delete(key)
    connecting.delete(key)
    closing.push(current?.source.close())
  }
  await Promise.all(closing)
}

/** A session is over: the programs the apps' servers ran for it end. */
export function endSessionServers(sessionId: string) {
  for (const { source } of live.values()) source.endSession?.(sessionId)
}

/** The source of a server, by its kind. One that does not run yet (`runningServers`) is refused. */
async function openSource(holderId: string, server: string, def: AppServerDef): Promise<ToolSource> {
  if (isRemoteServer(def)) return remoteSource(holderId, def)
  if (isPackageServer(def)) return packageSource(holderId, def)
  return ownSource(holderId, server)
}

async function connect(holderId: string, server: string): Promise<Live> {
  if (!holder(holderId)) throw new Error('This app is not installed any more.')
  const def = holderServer(holderId, server)
  if (!def) throw new Error(`${holderName(holderId)} has no server "${server}".`)
  const source = await openSource(holderId, server, def)
  try {
    return { source, tools: await source.list(), at: Date.now() }
  } catch (err) {
    void source.close()
    throw err
  }
}

/** Why a connection failed, as `AppConnectorState.error` keeps it. */
function failure(err: unknown): string {
  if (err instanceof SourceError) return err.message
  const status = err instanceof StreamableHTTPError ? err.code : undefined
  if (status === 401 || status === 403) return 'refused'
  // Nothing at the address (an Odoo before 19.4 has no /mcp): a state, not a failure.
  if (status === 404 || status === 405) return 'missing'
  const text = err instanceof Error ? `${err.message} ${String((err as { cause?: unknown }).cause ?? '')}` : String(err)
  if (/fetch failed|ENOTFOUND|ECONNREFUSED|ECONNRESET|EAI_AGAIN|ETIMEDOUT|timed? ?out|aborted|network/i.test(text)) return 'unreachable'
  return errorMessage(err)
}

/** When an app's own tool asks (`ToolDef.asks`); none for a vendor's. */
function asksOf(tool: Tool): ToolAsks | undefined {
  const asks = tool._meta?.[ASKS_META]
  return asks === 'never' || asks === 'each' || asks === 'command' ? asks : undefined
}

/** The tools as the Tools tab keeps them; a tool that was not there before is marked new. */
function record(holderId: string, server: string, result: { tools: Tool[] } | { error: string }) {
  const found = holder(holderId)
  // Nothing for a server the app does not have: its name is the caller's.
  if (!found || !holderServer(holderId, server)) return
  const before = connectorOf(found, server) ?? {}
  let next: AppConnectorState
  if ('error' in result) {
    if (before.error === result.error) return
    next = { ...before, error: result.error }
  } else {
    const known = new Map((before.tools ?? []).map((t) => [t.name, t]))
    const now = Date.now()
    const tools: ConnectorTool[] = result.tools.map((t) => {
      const title = t.title ?? t.annotations?.title
      const addedAt = known.get(t.name)?.addedAt ?? (before.tools && !known.has(t.name) ? now : undefined)
      return {
        name: t.name,
        ...(title && { title }),
        ...(t.description && { description: t.description }),
        ...(t.annotations?.readOnlyHint === true && { readOnly: true }),
        ...(asksOf(t) && { asks: asksOf(t) }),
        ...(addedAt && { addedAt })
      }
    })
    if (!before.error && JSON.stringify(tools) === JSON.stringify(before.tools)) return
    next = { ...before, tools, listedAt: now }
    delete next.error
  }
  saveHolder(holderId, { connectors: { ...found.connectors, [server]: next } })
}

/**
 * A server's tools, listed again when the last listing is older than a few minutes (or `fresh`). The result (or why it
 * failed) is kept with the holder. Throws when the server cannot be reached.
 */
export async function connectorLive(holderId: string, server: string, fresh = false): Promise<Live> {
  const key = keyOf(holderId, server)
  const current = live.get(key)
  if (current && !fresh && (current.source.steady || Date.now() - current.at < FRESH_MS)) return current
  let pending = connecting.get(key)
  if (!pending) {
    pending = connect(holderId, server)
    connecting.set(key, pending)
  }
  let next: Live
  try {
    next = await pending
  } catch (err) {
    if (connecting.get(key) === pending) {
      connecting.delete(key)
      record(holderId, server, { error: failure(err) })
    }
    throw err
  }
  if (connecting.get(key) !== pending) {
    // Another waiter of the same connection already kept it.
    if (live.get(key) === next) return next
    // Reset while it connected (a key changed, the installation went): signed in with what no longer holds. Closed,
    // not left open, and the caller gets a connection made now.
    void next.source.close()
    if (!holder(holderId)) throw new Error('This app is not installed any more.')
    return connectorLive(holderId, server)
  }
  connecting.delete(key)
  if (current && current !== next) void current.source.close()
  live.set(key, next)
  record(holderId, server, { tools: next.tools })
  return next
}

/**
 * Lists the tools again now (Try again, a key change, the install dialog), of one server or of each that is on and has
 * its keys; never throws.
 */
export async function refreshConnector(holderId: string, server?: string): Promise<void> {
  const found = holder(holderId)
  if (!found) return
  void resetConnector(holderId, server)
  const servers = holderServers(holderId).filter(
    ({ name, def }) => (server ? name === server : !connectorOf(found, name)?.off) && !missingServerKeys(holderId, def).length
  )
  await Promise.all(servers.map(({ name }) => connectorLive(holderId, name, true).catch(() => {})))
}

/** At launch: every installation's servers listed again, so tools Linear added or a server that went down show. */
export async function refreshConnectors() {
  for (const found of getSettings().apps) await refreshConnector(found.id)
}

/** What the proxy needs from the chat whose agent calls it. */
export interface ConnectorTarget {
  sessionId: string
  chatId: ChatId
  /** The chat's permission mode now (Full access asks nothing). */
  permissionMode(): PermissionMode
  /** Before a command an app's own tool runs for the session (`Chat.approveJob`). */
  approveJob(toolName: string, ask: JobAsk, signal: AbortSignal): Promise<boolean>
  /** The chat's dealings with the apps: asking before a tool set to Ask runs, the notice of a server down, what a call gave the person. */
  apps: Pick<ChatApps, 'approveTool' | 'connectorDown' | 'answered'>
}

const text = (message: string, isError = false): CallToolResult => ({ content: [{ type: 'text', text: message }], ...(isError && { isError }) })

/** Why a server's tools are unavailable, in the chat's words; `local`: a program on this computer. */
export function downReason(error: string | undefined, service: string, local = false): string {
  if (local) return `could not start. ${error}`
  if (error === 'refused') return `${service} does not accept the key`
  if (error === 'missing') return `${service} has no MCP server at this address`
  if (error === 'unreachable' || !error) return `could not reach ${service}`
  return error
}

/**
 * A call ended: the window hears whether it changed the installation's data (its pages on screen ask again) and which of
 * the app's items its answer names (a link to one opens in this installation). Nothing for a preview's server, a call
 * that failed, or one with neither. After the answer left (`setImmediate`), and never a reason for it to fail.
 */
function noteCall(installationId: string, tool: Tool | undefined, answer: CallToolResult) {
  if (answer.isError) return
  setImmediate(() => {
    try {
      const installation = holder(installationId)?.installation
      if (!installation) return
      const wrote = tool?.annotations?.readOnlyHint !== true
      const links = answerLinks(answer, holderManifest(installationId)?.pages, installation.keyValues)
      if (wrote || links.length) appsHost().connectorUsed({ installationId, wrote, links })
    } catch {
      // The pages ask again at the next call, or at Reload.
    }
  })
}

/**
 * One of an app's servers as one chat's agent sees it, under `serverName` (`linear_globex`): its tools minus those set
 * Off, none while the server is turned off; a call to a tool set Ask waits for the user (not in Full access). The answer
 * goes back as it came.
 */
export function connectorServer(holderId: string, server: string, serverName: string, target: ConnectorTarget, signal: AbortSignal): Server {
  const proxy = new Server({ name: serverName, version: appVersion() }, { capabilities: { tools: {} } })
  /** "Linear": the service, for "could not reach Linear". */
  const service = () => serverService(holderManifest(holderId), server)
  const down = (err: unknown) => {
    const def = holderServer(holderId, server)
    return downReason(failure(err), service(), !!def && !isRemoteServer(def))
  }
  const title = () => serverTitle(serverNames(holderId, server))
  const state = () => connectorOf(holder(holderId), server)
  const accessOf = (tool: Tool) => toolAccess(state(), { name: tool.name, readOnly: tool.annotations?.readOnlyHint === true, asks: asksOf(tool) })

  proxy.setRequestHandler(ListToolsRequestSchema, async () => {
    if (state()?.off) return { tools: [] }
    try {
      const { tools } = await connectorLive(holderId, server)
      return { tools: tools.filter((t) => accessOf(t) !== 'off') }
    } catch (err) {
      if (failure(err) !== 'missing') target.apps.connectorDown(title(), down(err))
      return { tools: [] }
    }
  })

  proxy.setRequestHandler(CallToolRequestSchema, async (request) => {
    const { name, arguments: args = {} } = request.params
    if (state()?.off) return text(`The user turned the tools of ${title()} off.`, true)
    let current: Live
    try {
      current = await connectorLive(holderId, server)
    } catch (err) {
      return text(`The tools of ${title()} are unavailable: ${down(err)}.`, true)
    }
    const tool = current.tools.find((t) => t.name === name)
    const access = tool ? accessOf(tool) : 'off'
    if (access === 'off') return text(`No tool "${name}" on this server.`, true)
    const toolName = `mcp__${serverName}__${name}`
    // A tool that runs the project's code asks for that code, as the commands do (`approveJob`), not for each call.
    const command = !!tool && asksOf(tool) === 'command'
    if (access === 'ask' && !command && target.permissionMode() !== 'bypass') {
      const ok = await target.apps.approveTool(toolName, args, signal)
      if (!ok) return text('The user declined. Do not retry this call unless they ask you to.', true)
    }
    // Allowed in the Tools tab: its commands run unasked on the session's environment; another one always asks.
    const approveJob = (ask: JobAsk, on: AbortSignal) => (command && access === 'allow' && !ask.environment ? Promise.resolve(true) : target.approveJob(toolName, ask, on))
    const person = (extras: ForPerson) => target.apps.answered(toolName, args, { holder: holderId, ...extras })
    try {
      const answer = toolResult(await current.source.call(name, args, { sessionId: target.sessionId, chatId: target.chatId, signal, approveJob, person }))
      // A program that did not start for an earlier call did for this one.
      if (state()?.error) record(holderId, server, { tools: current.tools })
      noteCall(holderId, tool, answer)
      return answer
    } catch (err) {
      const running = live.get(keyOf(holderId, server)) === current
      if (err instanceof SourceError) {
        if (err.down && running) record(holderId, server, { error: err.message })
        // A dropped connection: the next call connects again.
      } else if (running) void resetConnector(holderId, server)
      return text(`${service()}: ${errorMessage(err)}`, true)
    }
  })

  return proxy
}

/** Why a chat may not use a holder's servers: none without a profile, a preview's only in the session it is built in, and a sessions-only app's only in its projects. */
export function connectorRefusal(profile: Pick<AgentProfile, 'id'>, holderId: string, session: ChatSession): string | undefined {
  if (isNoProfile(profile)) return "This chat runs without a profile and has no access to the apps' tools."
  if (isPreviewHolder(holderId) && previewSource(holderId)?.sessionId !== session.id) return 'These tools belong to another session.'
  const found = holder(holderId)?.installation
  if (found && !appInProject(found, session.project)) return `${found.name} is not in this project.`
  return undefined
}
