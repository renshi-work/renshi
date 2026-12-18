import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import { Server } from '@modelcontextprotocol/sdk/server/index.js'
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js'
import { CallToolRequestSchema, ListToolsRequestSchema, ReadResourceRequestSchema } from '@modelcontextprotocol/sdk/types.js'

/** What the mock model answers any message with. */
export const MOCK_REPLY = 'A canned answer from the mock model.'

/** The tool of the mock's MCP servers that returns a text and `MOCK_IMAGE`, a PNG of one pixel. */
export const IMAGE_TOOL = 'mock_image'
export const MOCK_IMAGE = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='

/** A tool call the model makes: the first whose tool the agent offered is the one made. */
export interface MockCall {
  /** Its name, or the end of it: each agent has its own prefix for an MCP server's tools. */
  tool: string
  /** A string for a tool that takes free text (OpenAI's `custom` tools: Codex's `exec` takes JavaScript). */
  input: Record<string, unknown> | string
}

type PlannedCall = MockCall & { namespace?: string }

/**
 * The test tools of the Testing app (resources/apps/vqa/testing, `tools.ts`), as its server lists them: served at
 * `/mcp/<token>/testing`, they answer with a batch that passed.
 */
export const TESTING_TOOLS: Record<string, string> = {
  list_test_cases: "List the project's Playwright tests, or those whose title, file or tag match a query.",
  run_tests: "Run tests of the project's Playwright suite as a test batch the user follows in Testing. Use it whenever the user asks to run tests.",
  wait_for_test_batch: 'Wait for a test batch to end and return its results.',
  read_test_result: 'Read one test of a batch whole: its steps, every try, the error, and the paths of its picture, video and trace.'
}

export interface MockModel {
  url: string
  /** Makes the next request that says `marker` (the message just sent) answer with one of these calls, then text again. */
  callOnce(marker: string, calls: MockCall[]): void
  /** The MCP servers whose tools the agent listed, by the last part of their path. */
  listed: Set<string>
  /** The tools the agent called on them, as `<server>/<tool>`. */
  called: string[]
  /** The requests made to the model, as they came. */
  asked: string[]
  /** One line per request, and per connection refused to anywhere else. */
  log: string[]
  close(): void
}

interface OfferedTool {
  type?: string
  name?: string
  /** A namespace's own (`type: 'namespace'`). */
  tools?: OfferedTool[]
}

interface ModelRequest {
  model?: string
  stream?: boolean
  tools?: OfferedTool[]
  /** Responses API: Codex gives its tools as an `additional_tools` item. */
  input?: Array<{ tools?: OfferedTool[] }> | string
}

/** The names of the tools a request offers, each with its namespace when it has one. */
function offered({ tools = [], input }: ModelRequest): Map<string, string | undefined> {
  const all = [...tools, ...(Array.isArray(input) ? input.flatMap((item) => item.tools ?? []) : [])]
  const named = all.flatMap((tool) => (tool.tools ? tool.tools.map((t) => [t.name, tool.name] as const) : [[tool.name, undefined] as const]))
  return new Map(named.flatMap(([name, namespace]) => (name ? [[name, namespace]] : [])))
}

/**
 * A model server on 127.0.0.1 that speaks just enough of the Anthropic Messages API (`/v1/messages`) and the OpenAI
 * Responses API (`/v1/responses`), both streamed, for the agents' CLIs to run a turn on it. `/mcp/*` is an MCP server
 * with two tools, in place of Renshi's own. As an HTTP proxy it refuses every connection: the CLIs get it as theirs, so
 * none reaches the network.
 */
export async function startMockModel(): Promise<MockModel> {
  const log: string[] = []
  const listed = new Set<string>()
  const called: string[] = []
  const asked: string[] = []
  let planned: { marker: string; calls: MockCall[] } | undefined
  let count = 0

  /** The planned call, when this request is the one it waits for. */
  const callFor = (text: string, request: ModelRequest): PlannedCall | undefined => {
    const tools = offered(request)
    if (!planned || !text.includes(planned.marker) || !tools.size) return undefined
    const names = [...tools.keys()]
    const find = (tool: string) => (tools.has(tool) ? tool : names.find((name) => name.endsWith(tool)))
    const call = planned.calls.map((c) => ({ ...c, tool: find(c.tool) })).find((c): c is MockCall => !!c.tool)
    log.push(call ? `  calls ${call.tool}` : `  none of ${planned.calls.map((c) => c.tool).join(', ')} among its tools: ${names.join(', ')}`)
    planned = undefined
    return call && { ...call, namespace: tools.get(call.tool) }
  }

  const server = createServer((req, res) => {
    void answer(req, res).catch((err: unknown) => {
      log.push(`  failed: ${String(err)}`)
      res.destroy()
    })
  })

  async function answer(req: IncomingMessage, res: ServerResponse) {
    const text = await bodyOf(req)
    log.push(`${req.method} ${req.url} (${text.length} bytes)`)
    const path = new URL(req.url ?? '/', 'http://mock').pathname
    if (path.startsWith('/mcp/')) {
      const server = path.split('/').at(-1)!
      if (text.includes('"tools/list"')) listed.add(server)
      const call = text.includes('"tools/call"') ? (JSON.parse(text) as { params?: { name?: string } }).params?.name : undefined
      if (call) called.push(`${server}/${call}`)
      return answerMcp(req, res, text, server)
    }
    if (req.method !== 'POST') return json(res, 404, { error: { type: 'not_found_error', message: 'Not on the mock model.' } })
    if (path.endsWith('/count_tokens')) return json(res, 200, { input_tokens: 10 })
    asked.push(text)
    const request = JSON.parse(text || '{}') as ModelRequest
    const id = `mock_${++count}`
    if (path.endsWith('/messages')) return anthropic(res, id, request, callFor(text, request))
    if (path.endsWith('/responses')) return openai(res, id, request, callFor(text, request))
    json(res, 404, { error: { type: 'not_found_error', message: 'Not on the mock model.' } })
  }

  server.on('connect', (req, socket) => {
    log.push(`refused a connection to ${req.url}`)
    socket.end('HTTP/1.1 403 Forbidden\r\n\r\n')
  })
  // Codex tries a WebSocket first: told so, it goes on over HTTP at once.
  server.on('upgrade', (_req, socket) => socket.end('HTTP/1.1 426 Upgrade Required\r\n\r\n'))
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  return {
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    callOnce: (marker, calls) => (planned = { marker, calls }),
    listed,
    called,
    asked,
    log,
    close() {
      server.close()
      server.closeAllConnections()
    }
  }
}

async function bodyOf(req: IncomingMessage): Promise<string> {
  const chunks: Buffer[] = []
  for await (const chunk of req) chunks.push(chunk as Buffer)
  return Buffer.concat(chunks).toString('utf8')
}

function json(res: ServerResponse, status: number, body: unknown) {
  res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(body))
}

/** Server-sent events, each named after its `type`. */
function stream(res: ServerResponse, events: Array<{ type: string; [key: string]: unknown }>) {
  res.writeHead(200, { 'content-type': 'text/event-stream' })
  res.end(events.map((e) => `event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`).join(''))
}

function anthropic(res: ServerResponse, id: string, { model, stream: streamed }: ModelRequest, call: MockCall | undefined) {
  const message = { id: `msg_${id}`, type: 'message', role: 'assistant', model, stop_sequence: null }
  const usage = { input_tokens: 10, output_tokens: 5, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 }
  const tool = call && { type: 'tool_use', id: `toolu_${id}`, name: call.tool }
  const stop_reason = call ? 'tool_use' : 'end_turn'
  if (!streamed) {
    return json(res, 200, { ...message, stop_reason, usage, content: [tool ? { ...tool, input: call.input } : { type: 'text', text: MOCK_REPLY }] })
  }
  stream(res, [
    { type: 'message_start', message: { ...message, stop_reason: null, usage, content: [] } },
    { type: 'content_block_start', index: 0, content_block: tool ? { ...tool, input: {} } : { type: 'text', text: '' } },
    {
      type: 'content_block_delta',
      index: 0,
      delta: call ? { type: 'input_json_delta', partial_json: JSON.stringify(call.input) } : { type: 'text_delta', text: MOCK_REPLY }
    },
    { type: 'content_block_stop', index: 0 },
    { type: 'message_delta', delta: { stop_reason, stop_sequence: null }, usage: { output_tokens: 5 } },
    { type: 'message_stop' }
  ])
}

function openai(res: ServerResponse, id: string, { model }: ModelRequest, call: PlannedCall | undefined) {
  const response = { id: `resp_${id}`, object: 'response', created_at: 0, model }
  const usage = {
    input_tokens: 10,
    input_tokens_details: { cached_tokens: 0, cache_write_tokens: 0 },
    output_tokens: 5,
    output_tokens_details: { reasoning_tokens: 0 },
    total_tokens: 15
  }
  const named = call && { call_id: `call_${id}`, name: call.tool, ...(call.namespace && { namespace: call.namespace }), status: 'completed' }
  const item = !call
    ? { type: 'message', id: `msg_${id}`, role: 'assistant', status: 'completed', content: [{ type: 'output_text', text: MOCK_REPLY, annotations: [] }] }
    : typeof call.input === 'string'
      ? { type: 'custom_tool_call', id: `ctc_${id}`, ...named, input: call.input }
      : { type: 'function_call', id: `fc_${id}`, ...named, arguments: JSON.stringify(call.input) }
  const events = [
    { type: 'response.created', response: { ...response, status: 'in_progress', output: [] } },
    { type: 'response.output_item.added', output_index: 0, item: call ? item : { ...item, content: [], status: 'in_progress' } },
    ...(call ? [] : [{ type: 'response.output_text.delta', item_id: item.id, output_index: 0, content_index: 0, delta: MOCK_REPLY }]),
    { type: 'response.output_item.done', output_index: 0, item },
    { type: 'response.completed', response: { ...response, status: 'completed', output: [item], usage } }
  ]
  stream(res, events.map((e, sequence_number) => ({ ...e, sequence_number })))
}

/** Renshi's servers as an agent sees them: Testing's with its test tools, the others with two (one returns an image). */
async function answerMcp(req: IncomingMessage, res: ServerResponse, text: string, name: string) {
  if (req.method !== 'POST') return json(res, 405, { jsonrpc: '2.0', error: { code: -32000, message: 'Method not allowed.' }, id: null })
  const server = new McpServer({ name: 'mock', version: '1.0.0' })
  if (name === 'testing') {
    for (const [tool, description] of Object.entries(TESTING_TOOLS)) server.registerTool(tool, { description }, () => ({ content: [{ type: 'text', text: 'Batch 1: all tests passed.' }] }))
  } else {
    server.registerTool('mock_tool', { description: 'Does nothing.' }, () => ({ content: [{ type: 'text', text: 'Done.' }] }))
    server.registerTool(IMAGE_TOOL, { description: 'Returns an image.' }, () => ({ content: [{ type: 'text', text: 'One image.' }, { type: 'image', data: MOCK_IMAGE, mimeType: 'image/png' }] }))
  }
  const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true })
  res.on('close', () => void server.close())
  await server.connect(transport)
  await transport.handleRequest(req, res, JSON.parse(text))
}

/** The user's own MCP server with a page (MCP Apps), its tools, and the page's address. */
export const PAGE_SERVER = 'pages'
export const PAGE_TOOL = 'show_chart'
/** A tool only a page may call (`visibility: ['app']`). */
export const PAGE_ONLY_TOOL = 'save_chart'
export const PAGE_URI = 'ui://pages/chart.html'
export const PAGE_HTML = '<!doctype html><p>A chart</p>'

export interface PageServer {
  url: string
  /** The tools called, by name, in order. */
  called: string[]
  /** Each call as it arrived: its arguments and the `_meta` the agent sent with it (an id, for some). */
  calls: Array<{ name: string; args: unknown; meta?: Record<string, unknown> }>
  close(): void
}

/** An MCP server on 127.0.0.1 whose `PAGE_TOOL` ships a page, as a user's own server would. */
export async function startPageServer(): Promise<PageServer> {
  const called: string[] = []
  const calls: PageServer['calls'] = []
  const ui = (visibility: string[]) => ({ ui: { resourceUri: PAGE_URI, visibility } })
  const http = createServer((req, res) => {
    void (async () => {
      const text = await bodyOf(req)
      if (req.method !== 'POST') return json(res, 405, { jsonrpc: '2.0', error: { code: -32000, message: 'Method not allowed.' }, id: null })
      const server = new Server({ name: PAGE_SERVER, version: '1.0.0' }, { capabilities: { tools: {}, resources: {} } })
      const object = { type: 'object' as const, properties: { city: { type: 'string' } } }
      server.setRequestHandler(ListToolsRequestSchema, () => ({
        tools: [
          { name: PAGE_TOOL, description: 'Shows a chart.', inputSchema: object, _meta: ui(['model', 'app']) },
          { name: PAGE_ONLY_TOOL, description: 'Saves the chart.', inputSchema: object, _meta: ui(['app']) }
        ]
      }))
      server.setRequestHandler(CallToolRequestSchema, (request) => {
        called.push(request.params.name)
        calls.push({ name: request.params.name, args: request.params.arguments, ...(request.params._meta && { meta: request.params._meta }) })
        return { content: [{ type: 'text', text: 'A chart of Ghent.' }, { type: 'image', data: MOCK_IMAGE, mimeType: 'image/png' }], structuredContent: { city: 'Ghent', points: [1, 2, 3] } }
      })
      server.setRequestHandler(ReadResourceRequestSchema, (request) => ({
        contents: [{ uri: request.params.uri, mimeType: 'text/html;profile=mcp-app', text: PAGE_HTML, _meta: { ui: { csp: { resourceDomains: ['https://cdn.example.com'] } } } }]
      }))
      const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true })
      res.on('close', () => void server.close())
      await server.connect(transport)
      await transport.handleRequest(req, res, JSON.parse(text))
    })().catch(() => res.destroy())
  })
  await new Promise<void>((resolve) => http.listen(0, '127.0.0.1', resolve))
  return {
    url: `http://127.0.0.1:${(http.address() as AddressInfo).port}/mcp`,
    called,
    calls,
    close() {
      http.close()
      http.closeAllConnections()
    }
  }
}
