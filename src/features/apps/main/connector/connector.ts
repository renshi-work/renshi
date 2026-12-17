import { appVersion } from '../electron'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport, StreamableHTTPError } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { Server } from '@modelcontextprotocol/sdk/server/index.js'
import { CallToolRequestSchema, ListToolsRequestSchema, type CallToolResult, type ReadResourceResult, type Tool } from '@modelcontextprotocol/sdk/types.js'
import { callableByPage, offeredToModel, toolUi } from '../../../interactive-results/shared'
import type { PermissionMode } from '../../../../shared/core/agents'
import type { AgentProfile } from '../../../../shared/core/profiles'
import { isNoProfile } from '../../../../shared/core/no-profile'
import { type AppConnectorDef, type AppConnectorState, type AppInstallation, type ConnectorTool, isPreviewHolder, previewSource, toolAccess } from '../../shared'
import { appsHost, getSettings } from '../host'
import type { ChatApps } from './chat-apps'
import { answerLinks } from './item-links'
import { filledRequest } from '../server/fetch'
import { appManifest, holder, holderManifest, holderName, holderScope, saveHolder } from '../keys/holders'
import { errorMessage } from '../../../../shared/core/errors'

/**
 * An installation's connector (or a preview's, before its first Install: every function here takes a holder id,
 * `AppHolder.id`): its app's vendor MCP server (manifest `mcp`), signed in with the holder's keys, which only main
 * ever holds. Renshi connects to it as a client, lists its tools (kept in
 * `AppInstallation.connector` for the Connector tab) and serves the agent a proxy of it (`connectorServer`,
 * through the ToolServer): tools set Off are not listed, tools set Ask wait for the user's approval.
 */

/** A live connection to the vendor's server, with its tools as it listed them (input schemas included). */
interface Live {
  client: Client
  tools: Tool[]
  at: number
}

const live = new Map<string, Live>()
const connecting = new Map<string, Promise<Live>>()
/** A listing older than this is done again when an agent asks for the tools. */
const FRESH_MS = 10 * 60_000
const CONNECT_TIMEOUT_MS = 20_000
/** A tool call may wait for a slow service, not forever. */
const CALL_TIMEOUT_MS = 5 * 60_000

/**
 * What Renshi tells the vendor's server it can do besides tools: show the pages a server ships with its tools' results
 * (MCP Apps, SEP-1865, `io.modelcontextprotocol/ui`). A server may then list tools only a page calls, and give pages.
 */
export const CONNECTOR_CAPABILITIES = { extensions: { 'io.modelcontextprotocol/ui': { mimeTypes: ['text/html;profile=mcp-app'] } } }

/** Whether the agent is offered a tool: not one its server reserves for its page (`_meta.ui.visibility` without `model`). */
export const forAgent = (tool: Tool) => offeredToModel(toolUi(tool))

/** Whether a page may call a tool: one its server lets pages call (`visibility` with `app`, or none). */
export const forPage = (tool: Tool) => callableByPage(toolUi(tool))

/** The connector an installation's app declares, if any (a manifest that cannot be read has none). */
export function connectorDef(found: Pick<AppInstallation, 'app'>): AppConnectorDef | undefined {
  try {
    const mcp = appManifest(found.app).mcp
    return mcp && typeof mcp.url === 'string' ? mcp : undefined
  } catch {
    return undefined
  }
}

/** The connector a holder's app declares (an installation's app, or the preview's files being built). */
export function holderConnectorDef(id: string): AppConnectorDef | undefined {
  const mcp = holderManifest(id)?.mcp
  return mcp && typeof mcp.url === 'string' ? mcp : undefined
}

/** Forgets the live connection (a key changed, the installation went): the next use connects again. */
export function resetConnector(installationId: string) {
  const current = live.get(installationId)
  live.delete(installationId)
  connecting.delete(installationId)
  void current?.client.close().catch(() => {})
}

async function listAll(client: Client): Promise<Tool[]> {
  const tools: Tool[] = []
  let cursor: string | undefined
  do {
    const page = await client.listTools(cursor ? { cursor } : undefined)
    tools.push(...page.tools)
    cursor = page.nextCursor
  } while (cursor)
  return tools
}

async function connect(installationId: string): Promise<Live> {
  if (!holder(installationId)) throw new Error('This app is not installed any more.')
  const def = holderConnectorDef(installationId)
  if (!def) throw new Error(`${holderName(installationId)} has no connector.`)
  // The keys' own rule: `mcp.url` must be one of the hosts of every secret its headers use.
  const { url, headers } = filledRequest(def.url, def.headers, holderScope(installationId))
  const client = new Client({ name: 'Renshi', version: appVersion() }, { capabilities: CONNECTOR_CAPABILITIES })
  // Said, not left to the SDK's default: a redirect to another origin would take the keyed headers along.
  const transport = new StreamableHTTPClientTransport(url, { requestInit: { headers }, redirectPolicy: 'same-origin' })
  const timeout = AbortSignal.timeout(CONNECT_TIMEOUT_MS)
  try {
    await client.connect(transport, { signal: timeout, timeout: CONNECT_TIMEOUT_MS })
    const tools = await listAll(client)
    return { client, tools, at: Date.now() }
  } catch (err) {
    void client.close().catch(() => {})
    throw err
  }
}

/** Why a connection failed, as `AppConnectorState.error` keeps it. */
function failure(err: unknown): string {
  const status = err instanceof StreamableHTTPError ? err.code : undefined
  if (status === 401 || status === 403) return 'refused'
  // Nothing at the address (an Odoo before 19.4 has no /mcp): a state, not a failure.
  if (status === 404 || status === 405) return 'missing'
  const text = err instanceof Error ? `${err.message} ${String((err as { cause?: unknown }).cause ?? '')}` : String(err)
  if (/fetch failed|ENOTFOUND|ECONNREFUSED|ECONNRESET|EAI_AGAIN|ETIMEDOUT|timed? ?out|aborted|network/i.test(text)) return 'unreachable'
  return errorMessage(err)
}

/** The tools as the Connector tab keeps them; a tool that was not there before is marked new. */
function record(installationId: string, result: { tools: Tool[] } | { error: string }) {
  const found = holder(installationId)
  if (!found) return
  const before = found.connector ?? {}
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
        ...(addedAt && { addedAt })
      }
    })
    if (!before.error && JSON.stringify(tools) === JSON.stringify(before.tools)) return
    next = { ...before, tools, listedAt: now }
    delete next.error
  }
  saveHolder(installationId, { connector: next })
}

/**
 * The connector's tools, listed again when the last listing is older than a few minutes (or `fresh`). The
 * result (or why it failed) is kept on the installation. Throws when the vendor's server cannot be reached.
 */
export async function connectorLive(installationId: string, fresh = false): Promise<Live> {
  const current = live.get(installationId)
  if (current && !fresh && Date.now() - current.at < FRESH_MS) return current
  let pending = connecting.get(installationId)
  if (!pending) {
    pending = connect(installationId)
    connecting.set(installationId, pending)
  }
  let next: Live
  try {
    next = await pending
  } catch (err) {
    if (connecting.get(installationId) === pending) {
      connecting.delete(installationId)
      record(installationId, { error: failure(err) })
    }
    throw err
  }
  if (connecting.get(installationId) !== pending) {
    // Reset while it connected (a key changed, the installation went): signed in with what no longer holds. Closed,
    // not left open, and the caller gets a connection made now.
    void next.client.close().catch(() => {})
    if (!holder(installationId)) throw new Error('This app is not installed any more.')
    return connectorLive(installationId)
  }
  connecting.delete(installationId)
  if (current && current !== next) void current.client.close().catch(() => {})
  live.set(installationId, next)
  record(installationId, { tools: next.tools })
  return next
}

/** Lists the tools again now (Try again, a key change, the install dialog); never throws. */
export async function refreshConnector(installationId: string): Promise<void> {
  if (!holder(installationId) || !holderConnectorDef(installationId)) return
  resetConnector(installationId)
  await connectorLive(installationId, true).catch(() => {})
}

/** At launch: every installation's connector listed again, so tools Linear added or a connector that went down show. */
export async function refreshConnectors() {
  for (const found of getSettings().apps) if (connectorDef(found)) await refreshConnector(found.id)
}

/** What the proxy needs from the chat whose agent calls it. */
export interface ConnectorTarget {
  /** The chat's permission mode now (Full access asks nothing). */
  permissionMode(): PermissionMode
  /** The chat's dealings with the apps: asking before a tool set to Ask runs, the notice of a connector down. */
  apps: Pick<ChatApps, 'approveTool' | 'connectorDown' | 'pages'>
}

const text = (message: string, isError = false): CallToolResult => ({ content: [{ type: 'text', text: message }], ...(isError && { isError }) })

/** Why the connector is unavailable, in the chat's words. */
export function downReason(error: string | undefined, service: string): string {
  if (error === 'refused') return `${service} does not accept the key`
  if (error === 'missing') return `${service} has no MCP server at this address`
  if (error === 'unreachable' || !error) return `could not reach ${service}`
  return error
}

/**
 * A call ended: the window hears whether it changed the installation's data (its pages on screen ask again) and which of
 * the app's items its answer names (a link to one opens in this installation). Nothing for a preview's connector, a call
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

/** A call through the connector: the agent's, or a page's of that server (`page`: the card says the page asked). */
export interface ConnectorCall {
  name: string
  args: Record<string, unknown>
  page?: boolean
}

/**
 * Calls a tool of the connector under its rules, for the agent or for a page: a tool Off, or not for that caller (the
 * agent never calls one reserved for the page, a page only one it may), is refused; one set Ask waits for the user
 * (not in Full access), the card naming a page that asked. The vendor's answer comes back as it came. Throws, in the
 * caller's words, when it does not run or the vendor failed.
 */
export async function callConnectorTool(installationId: string, serverName: string, target: ConnectorTarget, call: ConnectorCall, signal: AbortSignal): Promise<CallToolResult> {
  const service = holderManifest(installationId)?.name ?? 'the service'
  let current: Live
  try {
    current = await connectorLive(installationId)
  } catch (err) {
    throw new Error(`The ${holderName(installationId)} connector is unavailable: ${downReason(failure(err), service)}.`, { cause: err })
  }
  const { name, args, page } = call
  const tool = current.tools.find((t) => t.name === name)
  const state = holder(installationId)?.connector
  const allowed = tool && (page ? forPage(tool) : forAgent(tool))
  const access = allowed ? toolAccess(state, { name, readOnly: tool.annotations?.readOnlyHint === true }) : 'off'
  if (access === 'off') throw new Error(`No tool "${name}" on this connector.`)
  if (access === 'ask' && target.permissionMode() !== 'bypass') {
    const ok = await target.apps.approveTool(`mcp__${serverName}__${name}`, args, signal, page ? serverName : undefined)
    if (!ok) throw new Error('The user declined. Do not retry this call unless they ask you to.')
  }
  try {
    const answer = (await current.client.callTool({ name, arguments: args }, undefined, { signal, timeout: CALL_TIMEOUT_MS })) as CallToolResult
    noteCall(installationId, tool, answer)
    return answer
  } catch (err) {
    // A dropped connection: the next call connects again.
    if (live.get(installationId) === current) resetConnector(installationId)
    throw new Error(`${service}: ${errorMessage(err)}`, { cause: err })
  }
}

/** A resource of the connector's server (a page's `ui://` address), read with the holder's keys. */
export async function readConnectorResource(installationId: string, uri: string): Promise<ReadResourceResult> {
  const { client } = await connectorLive(installationId)
  return client.readResource({ uri }, { timeout: CONNECT_TIMEOUT_MS })
}

/**
 * The connector as one chat's agent sees it, under `serverName` (`linear_globex`): the vendor's tools minus those set
 * Off and those reserved for its pages; a call goes through `callConnectorTool` and is noted for the chat
 * (`ConnectorPages.called`), which matches it to its row for the page.
 */
export function connectorServer(installationId: string, serverName: string, target: ConnectorTarget, signal: AbortSignal): Server {
  const server = new Server({ name: serverName, version: appVersion() }, { capabilities: { tools: {} } })
  /** "Linear": the service, for "could not reach Linear". */
  const service = () => holderManifest(installationId)?.name ?? 'the service'
  const named = () => holderName(installationId)

  server.setRequestHandler(ListToolsRequestSchema, async () => {
    try {
      const { tools } = await connectorLive(installationId)
      const state = holder(installationId)?.connector
      return {
        tools: tools.filter((t) => forAgent(t) && toolAccess(state, { name: t.name, readOnly: t.annotations?.readOnlyHint === true }) !== 'off')
      }
    } catch (err) {
      const why = failure(err)
      if (why !== 'missing') target.apps.connectorDown(named(), downReason(why, service()))
      return { tools: [] }
    }
  })

  server.setRequestHandler(CallToolRequestSchema, async (request) => {
    const { name, arguments: args, _meta } = request.params
    const noted = target.apps.pages.called({ server: serverName, tool: name, args: args ?? {}, meta: _meta })
    let answer: CallToolResult
    try {
      answer = await callConnectorTool(installationId, serverName, target, { name, args: args ?? {} }, signal)
    } catch (err) {
      answer = text(errorMessage(err), true)
    }
    noted(answer)
    return answer
  })

  return server
}

/** Why a chat may not use a holder's connector: none without a profile, and a preview's only in the session it is built in. */
export function connectorRefusal(profile: Pick<AgentProfile, 'id'>, holderId: string, sessionId: string): string | undefined {
  if (isNoProfile(profile)) return "This chat runs without a profile and has no access to the apps' connectors."
  if (isPreviewHolder(holderId) && previewSource(holderId)?.sessionId !== sessionId) return 'This connector belongs to another session.'
  return undefined
}
