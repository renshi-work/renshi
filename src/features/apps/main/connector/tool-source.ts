import { readFileSync } from 'node:fs'
import { basename } from 'node:path'
import type { AgentAnswer } from '@renshi/app-sdk/server'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import type { CallToolResult, ReadResourceResult, Tool } from '@modelcontextprotocol/sdk/types.js'
import type { ChatId } from '../../../../shared/core/ids'
import type { JobAsk } from '../../../../main/jobs/session-jobs'
import type { ForPerson } from '../../shared'
import { fileExtension } from '../../../files/shared'
import { NATIVE_IMAGE_TYPES } from '../../../uploads/shared'
import type { AppConnectorDef } from '../../shared'
import { appVersion } from '../electron'
import { filledRequest } from '../server/fetch'
import { holderScope } from '../keys/holders'

/** Where an agent's call comes from. Renshi says it: an app never names a session or a chat. */
export interface ToolCall {
  sessionId: string
  chatId: ChatId
  /** The agent's request was dropped (the turn stopped). */
  signal: AbortSignal
  /** Before a command the call runs for the session: the chat asks its user (`Chat.approveJob`), unless the tool is allowed. */
  approveJob(ask: JobAsk, signal: AbortSignal): Promise<boolean>
  /** What an answer gives the person alone (`AgentAnswer.files`, `open`), for the chat's row of this call. */
  person?(extras: ForPerson): void
  /** SDK 1.6: the user was asked before this call and allowed it (`ToolContext.asked`). */
  asked?: boolean
  /** SDK 1.6: what `run` gave, for the app's page that shows this call in the chat (`ToolDef.page`). */
  forPage?(data: unknown): void
}

/**
 * Where the tools of one server of one holder come from: the vendor (`remoteSource`), a program on this computer
 * (`packageSource`), the app's own code. The proxy (connector.ts) does the rest for all of them alike: which tools the agent sees, asking first,
 * the notice of a server that is down.
 */
export interface ToolSource {
  /** Its tools with their input schemas; `annotations.readOnlyHint` = it changes nothing. Asked when a chat starts. */
  list(): Promise<Tool[]>
  /**
   * An answer in MCP's form goes to the agent as it came; an `AgentAnswer` is put in it (`toolResult`). A tool that fails
   * answers so (`isError`): a call that throws means the source itself is gone, and the next use opens another.
   */
  call(name: string, args: Record<string, unknown>, from: ToolCall): Promise<CallToolResult | AgentAnswer>
  /**
   * A resource of the server (a page's `ui://` address, MCP Apps), read for a chat of that session. None for a source
   * that ships no pages (the app's own tools: the app shows them in its own pages).
   */
  read?(uri: string, sessionId: string): Promise<ReadResourceResult>
  /** Resolves once nothing of it runs. */
  close(): void | Promise<void>
  /** A session is over: what runs for it alone ends. */
  endSession?(sessionId: string): void
  /** Its tools change only with its app's files: not listed again while it is open. */
  steady?: boolean
}

/** A source's own failure, in words for the user and the agent; the source itself goes on. */
export class SourceError extends Error {
  constructor(
    message: string,
    /** It could not start: shown as its state, until a call works. */
    readonly down = false
  ) {
    super(message)
  }
}

/**
 * What Renshi tells a server it can do besides tools: show the pages a server ships with its tools' results
 * (MCP Apps, SEP-1865, `io.modelcontextprotocol/ui`). A server may then list tools only a page calls, and give pages.
 */
export const CONNECTOR_CAPABILITIES = { extensions: { 'io.modelcontextprotocol/ui': { mimeTypes: ['text/html;profile=mcp-app'] } } }

export const CONNECT_TIMEOUT_MS = 20_000
/** A tool call may wait for a slow service, not forever. */
export const CALL_TIMEOUT_MS = 5 * 60_000

/** Every tool a connected server has, page after page. */
export async function listTools(client: Client): Promise<Tool[]> {
  const tools: Tool[] = []
  let cursor: string | undefined
  do {
    const page = await client.listTools(cursor ? { cursor } : undefined)
    tools.push(...page.tools)
    cursor = page.nextCursor
  } while (cursor)
  return tools
}

/** The vendor's server, signed in with the holder's keys, which only main ever holds. */
export async function remoteSource(holderId: string, def: AppConnectorDef): Promise<ToolSource> {
  // The keys' own rule: the server's url must be one of the hosts of every secret its headers use.
  const { url, headers } = filledRequest(def.url, def.headers, holderScope(holderId))
  const client = new Client({ name: 'Renshi', version: appVersion() }, { capabilities: CONNECTOR_CAPABILITIES })
  const close = () => client.close().catch(() => {})
  try {
    // Said, not left to the SDK's default: a redirect to another origin would take the keyed headers along.
    const transport = new StreamableHTTPClientTransport(url, { requestInit: { headers }, redirectPolicy: 'same-origin' })
    await client.connect(transport, { signal: AbortSignal.timeout(CONNECT_TIMEOUT_MS), timeout: CONNECT_TIMEOUT_MS })
  } catch (err) {
    void close()
    throw err
  }
  return {
    list: () => listTools(client),
    call: async (name, args, { signal }) => (await client.callTool({ name, arguments: args }, undefined, { signal, timeout: CALL_TIMEOUT_MS })) as CallToolResult,
    read: (uri) => client.readResource({ uri }, { timeout: CONNECT_TIMEOUT_MS }),
    close
  }
}

/**
 * Whether anything answers at a vendor's server's address, asked with no key (a server that waits for an optional one):
 * false for a 404 or 405, read as `missing` like a listing's; undefined when it cannot tell (unreachable, the address
 * not filled yet).
 */
export async function remoteThere(holderId: string, def: AppConnectorDef): Promise<boolean | undefined> {
  try {
    const { url } = filledRequest(def.url, undefined, holderScope(holderId))
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' },
      body: '{"jsonrpc":"2.0","id":1,"method":"ping"}',
      redirect: 'manual',
      signal: AbortSignal.timeout(CONNECT_TIMEOUT_MS)
    })
    void res.body?.cancel().catch(() => {})
    return res.status !== 404 && res.status !== 405
  } catch {
    return undefined
  }
}

/**
 * A tool's answer as the agent gets it. `AgentAnswer.images` are whole paths here, which their source checked to be in
 * the app's folders; `files` and `open` are for the person (`ToolCall.person`), so the agent gets none of them.
 */
export function toolResult(answer: CallToolResult | AgentAnswer): CallToolResult {
  if (!('text' in answer) || typeof answer.text !== 'string') return answer as CallToolResult
  const { text, images = [] } = answer as AgentAnswer
  const pictures = images.map((path): CallToolResult['content'][number] => {
    const mimeType = NATIVE_IMAGE_TYPES[fileExtension(path)]
    try {
      if (mimeType) return { type: 'image', mimeType, data: readFileSync(path).toString('base64') }
    } catch {
      // said below
    }
    return { type: 'text', text: `(The picture ${basename(path)} could not be read.)` }
  })
  return { content: [{ type: 'text', text }, ...pictures] }
}
