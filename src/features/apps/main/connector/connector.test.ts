import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { AppConnectors, AppManifest } from '../../shared'
import type { ConnectorTarget } from './connector'
import type { ToolCall } from './tool-source'

const state = vi.hoisted(() => ({
  manifest: undefined as AppManifest | undefined,
  transports: [] as { url: URL; options: Record<string, unknown> }[],
  clients: [] as { connect: ReturnType<typeof vi.fn>; close: ReturnType<typeof vi.fn>; listTools: ReturnType<typeof vi.fn>; options?: unknown }[],
  /** The state of the holder's servers, and the tools a vendor's server lists. */
  connectors: undefined as AppConnectors | undefined,
  tools: [] as unknown[],
  /** How the next client's connect ends: at once, or when the test says. */
  connect: undefined as (() => Promise<void>) | undefined,
  call: (() => Promise.resolve({ content: [] })) as () => Promise<unknown>,
  connectorUsed: vi.fn(),
  /** The tools of the app's own server, and what its call does with the chat's question. */
  ownTools: [] as unknown[],
  ownCall: (async () => ({ text: 'ran' })) as (name: string, args: unknown, call: ToolCall) => Promise<unknown>
}))

vi.mock('../electron', () => ({ appVersion: () => '0.0.0' }))
vi.mock('../host', () => ({ getSettings: () => ({ apps: [] }), appsHost: () => ({ connectorUsed: state.connectorUsed }) }))
vi.mock('../keys/holders', () => ({
  holder: (id: string) => ({ id, keys: ['K'], connectors: state.connectors, ...(!id.startsWith('artifact:') && { installation: { id, keyValues: { SITE: 'https://acme.example' } } }) }),
  holderManifest: () => state.manifest,
  holderName: () => 'Test app',
  appManifest: () => state.manifest,
  saveHolder: vi.fn(),
  holderScope: () => ({ key: () => 's3cret', secret: () => true, hosts: () => ['https://api.example.com'] })
}))
vi.mock('./own-source', () => ({
  ASKS_META: 'renshi/asks',
  toolPage: (tool: { _meta?: Record<string, unknown> }) => tool._meta?.['renshi/page'],
  ownSource: () => ({ list: async () => state.ownTools, call: (name: string, args: unknown, call: never) => state.ownCall(name, args, call), close: () => {} })
}))
vi.mock('@modelcontextprotocol/sdk/client/streamableHttp.js', () => ({
  StreamableHTTPError: class extends Error {
    constructor(
      readonly code: number,
      message: string
    ) {
      super(message)
    }
  },
  StreamableHTTPClientTransport: class {
    constructor(url: URL, options: Record<string, unknown>) {
      state.transports.push({ url, options })
    }
  }
}))
vi.mock('@modelcontextprotocol/sdk/client/index.js', () => ({
  Client: class {
    connect = vi.fn(() => (state.connect ? state.connect() : Promise.resolve()))
    close = vi.fn(() => Promise.resolve())
    listTools = vi.fn(() => Promise.resolve({ tools: state.tools }))
    callTool = vi.fn(() => state.call())
    readResource = vi.fn(({ uri }: { uri: string }) => Promise.resolve({ contents: [{ uri, mimeType: 'text/html;profile=mcp-app', text: '<p>page</p>' }] }))
    constructor(
      _info: unknown,
      readonly options?: unknown
    ) {
      state.clients.push(this)
    }
  }
}))

const { callConnectorTool, connectorLive, connectorServer, downReason, readConnectorResource, refreshConnector, resetConnector } = await import('./connector')
const { StreamableHTTPError } = await import('@modelcontextprotocol/sdk/client/streamableHttp.js')
const { toolResult } = await import('./tool-source')
const { saveHolder } = await import('../keys/holders')

const manifest = (url: string): AppManifest => ({
  name: 'Test app',
  keys: [{ name: 'K', hosts: ['https://api.example.com'] }],
  mcp: { default: { url, headers: { Authorization: 'Bearer {{K}}' } } }
})

beforeEach(() => {
  state.transports.length = 0
  state.clients.length = 0
  state.connect = undefined
  vi.mocked(saveHolder).mockClear()
  resetConnector('h')
})

describe('connect', () => {
  it("refuses a connector whose address is not one of its keys' hosts, before connecting", async () => {
    state.manifest = manifest('https://evil.example/mcp')
    await expect(connectorLive('h', 'default', true)).rejects.toThrow(/K only goes to api\.example\.com, not https:\/\/evil\.example/)
    expect(state.transports).toHaveLength(0)
  })

  it('signs in with the keys filled in, and never follows a redirect to another origin', async () => {
    state.manifest = manifest('https://api.example.com/mcp')
    await connectorLive('h', 'default', true)
    expect(state.transports[0].url.href).toBe('https://api.example.com/mcp')
    expect(state.transports[0].options).toMatchObject({ requestInit: { headers: { Authorization: 'Bearer s3cret' } }, redirectPolicy: 'same-origin' })
  })
})

describe('a connection that ends after the connector was reset', () => {
  it('is closed, not leaked', async () => {
    state.manifest = manifest('https://api.example.com/mcp')
    let finish!: () => void
    state.connect = () => new Promise<void>((done) => (finish = done))
    const pending = connectorLive('h', 'default', true)
    await vi.waitFor(() => expect(state.clients).toHaveLength(1))
    // A key changed meanwhile: the next use connects again.
    resetConnector('h')
    state.connect = undefined
    finish()
    const live = await pending
    expect(state.clients[0].close).toHaveBeenCalled()
    // The caller gets a connection made after the reset.
    expect(state.clients).toHaveLength(2)
    live.source.close()
    expect(state.clients[1].close).toHaveBeenCalled()
  })
})

describe('a connection that fails', () => {
  const recorded = async (status: number) => {
    state.manifest = manifest('https://api.example.com/mcp')
    state.connect = () => Promise.reject(new StreamableHTTPError(status, 'Error POSTing to endpoint'))
    await expect(connectorLive('h', 'default', true)).rejects.toThrow()
    return vi.mocked(saveHolder).mock.calls.at(-1)?.[1].connectors?.default.error
  }

  it('records no MCP server at the address on a 404 or 405', async () => {
    expect(await recorded(404)).toBe('missing')
    expect(await recorded(405)).toBe('missing')
  })

  it('records a refused key on a 401', async () => {
    expect(await recorded(401)).toBe('refused')
  })
})

describe('a chat listing the tools of a connector that fails', () => {
  const listed = async (status?: number) => {
    state.manifest = manifest('https://api.example.com/mcp')
    if (status) state.connect = () => Promise.reject(new StreamableHTTPError(status, 'Error POSTing to endpoint'))
    const connectorDown = vi.fn()
    const target = { permissionMode: () => 'default', apps: { approveTool: vi.fn(), connectorDown } } as unknown as ConnectorTarget
    const server = connectorServer('h', 'default', 'test_app', target, new AbortController().signal)
    const list = (server as unknown as { _requestHandlers: Map<string, (req: unknown, extra: unknown) => Promise<unknown>> })._requestHandlers.get('tools/list')!
    const answer = await list({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} }, { signal: new AbortController().signal })
    return { answer, connectorDown }
  }

  it('leaves out the tools set to Off', async () => {
    state.tools = ['search', 'remove'].map((name) => ({ name, inputSchema: { type: 'object' } }))
    state.connectors = { default: { access: { remove: 'off' } } }
    const { answer } = await listed()
    state.tools = []
    state.connectors = undefined
    expect(answer).toMatchObject({ tools: [{ name: 'search' }] })
    expect((answer as { tools: unknown[] }).tools).toHaveLength(1)
  })

  it('gives no tools and no notice when there is no MCP server at the address', async () => {
    for (const status of [404, 405]) {
      const { answer, connectorDown } = await listed(status)
      expect(answer).toEqual({ tools: [] })
      expect(connectorDown).not.toHaveBeenCalled()
    }
  })

  it('says the connector is down when the key is refused', async () => {
    const { answer, connectorDown } = await listed(401)
    expect(answer).toEqual({ tools: [] })
    expect(connectorDown).toHaveBeenCalledWith('Test app', downReason('refused', 'Test app'))
  })

  it('words a missing server', () => {
    expect(downReason('missing', 'Odoo')).toBe('Odoo has no MCP server at this address')
  })
})

describe("a call through an installation's connector", () => {
  const READ = { name: 'get_issue', inputSchema: { type: 'object' }, annotations: { readOnlyHint: true } }
  const WRITE = { name: 'save_issue', inputSchema: { type: 'object' } }
  const answer = (text: string, isError = false) => ({ content: [{ type: 'text', text }], ...(isError && { isError }) })
  const link = 'https://acme.example/issue/ENG-12'

  /** The chat's agent calls `name`; what the window heard of it once the answer left. */
  const called = async (name: string, call: () => Promise<unknown>, id = 'h') => {
    state.manifest = { ...manifest('https://api.example.com/mcp'), pages: [{ name: 'Issue', path: '/issues/:key', url: '{{SITE}}/issue/:key' }] }
    state.tools = [READ, WRITE]
    state.call = call
    state.connectorUsed.mockReset()
    resetConnector(id)
    const target = { sessionId: 's1', chatId: 'c1', permissionMode: () => 'bypass', apps: { approveTool: vi.fn(), connectorDown: vi.fn(), pages: { called: () => () => {} } } } as unknown as ConnectorTarget
    const server = connectorServer(id, 'default', 'test_app', target, new AbortController().signal)
    const handle = (server as unknown as { _requestHandlers: Map<string, (req: unknown, extra: unknown) => Promise<unknown>> })._requestHandlers.get('tools/call')!
    const got = await handle({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: {} } }, { signal: new AbortController().signal })
    const before = state.connectorUsed.mock.calls.length
    await new Promise((done) => setImmediate(done))
    return { got, before, heard: state.connectorUsed.mock.calls.map(([use]) => use) }
  }

  it('says a tool that is not read-only wrote, after the answer left', async () => {
    const { got, before, heard } = await called('save_issue', async () => answer('Saved.'))
    expect(got).toMatchObject(answer('Saved.'))
    expect(before).toBe(0)
    expect(heard).toEqual([{ installationId: 'h', wrote: true, links: [] }])
  })

  it("names the app's items a read answered with, and says nothing of a read without any", async () => {
    expect((await called('get_issue', async () => answer(JSON.stringify({ url: link })))).heard).toEqual([{ installationId: 'h', wrote: false, links: [link] }])
    expect((await called('get_issue', async () => answer('No issue, see https://other.example/issue/1'))).heard).toEqual([])
  })

  it('says nothing of a call that failed', async () => {
    expect((await called('save_issue', async () => answer(`Not allowed: ${link}`, true))).heard).toEqual([])
    expect((await called('save_issue', () => Promise.reject(new Error('socket closed')))).heard).toEqual([])
  })

  it("says nothing of a preview's connector", async () => {
    expect((await called('save_issue', async () => answer(link), 'artifact:s1:a1')).heard).toEqual([])
  })

  it('gives the answer whatever the window does with it', async () => {
    const run = called('save_issue', async () => answer('Saved.'))
    state.connectorUsed.mockImplementation(() => {
      throw new Error('no window')
    })
    expect((await run).got).toMatchObject(answer('Saved.'))
  })
})

describe('an app with several servers', () => {
  const url = 'https://api.example.com/mcp'
  const several: AppManifest = { name: 'Test app', keys: [{ name: 'K', hosts: ['https://api.example.com'] }, { name: 'OTHER' }], mcp: { linear: { url }, sentry: { url, headers: { Authorization: '{{OTHER}}' } }, releases: { tools: 'mcp/releases.ts' }, docs: { url } } }
  const request = (server: string, method: string, params: object) => {
    const target = { sessionId: 's1', chatId: 'c1', permissionMode: () => 'bypass', apps: { approveTool: vi.fn(), connectorDown: vi.fn(), pages: { called: () => () => {} } } } as unknown as ConnectorTarget
    const proxy = connectorServer('h', server, `test_app_${server}`, target, new AbortController().signal)
    const handle = (proxy as unknown as { _requestHandlers: Map<string, (req: unknown, extra: unknown) => Promise<unknown>> })._requestHandlers.get(method)!
    return { answer: handle({ jsonrpc: '2.0', id: 1, method, params }, { signal: new AbortController().signal }), target }
  }

  beforeEach(() => {
    state.manifest = several
    state.tools = [{ name: 'search', inputSchema: { type: 'object' } }]
    state.connectors = undefined
    state.call = async () => ({ content: [] })
    state.ownTools = [{ name: 'run_tests', inputSchema: { type: 'object' }, _meta: { 'renshi/asks': 'command' } }]
  })

  it('lists again the ones that are on, run and have their keys, each in its own state', async () => {
    state.connectors = { docs: { off: true, access: { search: 'off' } } }
    await refreshConnector('h')
    expect(state.clients).toHaveLength(1)
    // Each server saves its own (the holder here keeps none of it); the app's own tool keeps its `asks`.
    expect(vi.mocked(saveHolder).mock.calls).toEqual(
      expect.arrayContaining([
        ['h', { connectors: { ...state.connectors, linear: expect.objectContaining({ tools: [{ name: 'search' }] }) } }],
        ['h', { connectors: { ...state.connectors, releases: expect.objectContaining({ tools: [{ name: 'run_tests', asks: 'command' }] }) } }]
      ])
    )
    expect(saveHolder).toHaveBeenCalledTimes(2)
  })

  it('keeps the others at work when one is down or was reset', async () => {
    const docs = await connectorLive('h', 'docs')
    state.connect = () => Promise.reject(new StreamableHTTPError(401, 'no'))
    const down = request('linear', 'tools/list', {})
    expect(await down.answer).toEqual({ tools: [] })
    expect(down.target.apps.connectorDown).toHaveBeenCalledWith('Linear · Test app', 'Linear does not accept the key')
    resetConnector('h', 'linear')
    expect(await connectorLive('h', 'docs')).toBe(docs)
    expect(state.clients[0].close).not.toHaveBeenCalled()
  })

  it('gives a server that is off no tools and no calls, and connects to nothing', async () => {
    state.connectors = { docs: { off: true } }
    expect(await request('docs', 'tools/list', {}).answer).toEqual({ tools: [] })
    expect(await request('docs', 'tools/call', { name: 'search' }).answer).toMatchObject({ isError: true })
    expect(state.clients).toHaveLength(0)
  })

  it('keeps nothing of a server the app does not have', async () => {
    for (const server of ['nope', 'constructor']) await expect(connectorLive('h', server)).rejects.toThrow(/has no server/)
    expect(saveHolder).not.toHaveBeenCalled()
  })

  it("asks before the project's code an own tool runs, as the commands do, never for the call itself", async () => {
    const jobs: string[] = []
    state.ownCall = async (_name, _args, call) => {
      const ran = await call.approveJob({ title: 'Run 3 tests' }, call.signal)
      const elsewhere = await call.approveJob({ title: 'Run 3 tests', environment: { id: 'p', name: 'Production' } }, call.signal)
      call.person?.({ open: { label: 'Show in Testing', path: '/batches/1' } })
      return { text: `${ran} ${elsewhere}` }
    }
    const run = async (access: 'ask' | 'allow', mode = 'default') => {
      state.connectors = { releases: { access: { run_tests: access } } }
      const target = {
        sessionId: 's1',
        chatId: 'c1',
        permissionMode: () => mode,
        approveJob: vi.fn(async (_tool: string, ask: { title: string }) => (jobs.push(ask.title), true)),
        apps: { approveTool: vi.fn(async () => true), connectorDown: vi.fn(), answered: vi.fn(), pages: { called: () => () => {} } }
      }
      const proxy = connectorServer('h', 'releases', 'test_app_releases', target as unknown as ConnectorTarget, new AbortController().signal)
      const handlers = (proxy as unknown as { _requestHandlers: Map<string, (req: unknown, extra: unknown) => Promise<unknown>> })._requestHandlers
      await handlers.get('tools/list')!({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} }, { signal: new AbortController().signal })
      const answer = await handlers.get('tools/call')!({ jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'run_tests', arguments: { all: true } } }, { signal: new AbortController().signal })
      return { answer, target }
    }
    // Ask: each command goes to the chat's rule (once after an agent changed files: `Chat.approveJob`).
    const asked = await run('ask')
    expect(asked.answer).toMatchObject({ content: [{ type: 'text', text: 'true true' }] })
    expect(asked.target.apps.approveTool).not.toHaveBeenCalled()
    expect(asked.target.approveJob).toHaveBeenCalledTimes(2)
    expect(asked.target.apps.answered).toHaveBeenCalledWith('mcp__test_app_releases__run_tests', { all: true }, { holder: 'h', open: { label: 'Show in Testing', path: '/batches/1' } })
    // Allow: unasked on the session's environment; another one always asks.
    const allowed = await run('allow')
    expect(allowed.target.approveJob).toHaveBeenCalledTimes(1)
    expect(allowed.target.approveJob.mock.calls[0][1]).toMatchObject({ environment: { name: 'Production' } })
  })

  describe("SDK 1.6: an own tool's page, visibility and asks: 'always'", () => {
    const REVIEW = { name: 'draft_replies', inputSchema: { type: 'object' }, _meta: { 'renshi/asks': 'each', 'renshi/page': '/agent/review' } }
    const SEND = { name: 'send_draft', inputSchema: { type: 'object' }, _meta: { 'renshi/asks': 'always' } }
    const STEP = { name: 'review_step', inputSchema: { type: 'object' }, _meta: { 'renshi/asks': 'each', ui: { visibility: ['app'] } } }
    const proxy = (mode: string, approve: 'asked' | 'allowed' | false = 'asked') => {
      state.ownTools = [REVIEW, SEND, STEP]
      const target = {
        sessionId: 's1',
        chatId: 'c1',
        permissionMode: () => mode,
        approveJob: vi.fn(async () => true),
        apps: { approveTool: vi.fn(async () => approve), connectorDown: vi.fn(), answered: vi.fn(), pages: { called: vi.fn(() => vi.fn()) } }
      }
      const server = connectorServer('h', 'releases', 'test_app_releases', target as unknown as ConnectorTarget, new AbortController().signal)
      const handlers = (server as unknown as { _requestHandlers: Map<string, (req: unknown, extra: unknown) => Promise<unknown>> })._requestHandlers
      const request = (method: string, params: object) => handlers.get(method)!({ jsonrpc: '2.0', id: 1, method, params }, { signal: new AbortController().signal })
      return { target, request }
    }

    it('lists no page-only tool to the agent, refuses its call, and keeps the page and who calls in the Tools tab', async () => {
      const { request } = proxy('default')
      const { tools } = (await request('tools/list', {})) as { tools: { name: string }[] }
      expect(tools.map((t) => t.name)).toEqual(['draft_replies', 'send_draft'])
      expect(await request('tools/call', { name: 'review_step', arguments: {} })).toMatchObject({ isError: true, content: [{ text: 'No tool "review_step" on this server.' }] })
      expect(vi.mocked(saveHolder).mock.calls.at(-1)?.[1].connectors?.releases.tools).toEqual([
        { name: 'draft_replies', asks: 'each', page: '/agent/review' },
        { name: 'send_draft', asks: 'always' },
        { name: 'review_step', asks: 'each', pageOnly: true }
      ])
    })

    it("asks each call of an 'always' tool, in Full access too and over an Allow, never for the chat, and tells the tool", async () => {
      let asked: boolean | undefined
      state.ownCall = async (_name, _args, call) => ((asked = call.asked), { text: 'sent' })
      state.connectors = { releases: { access: { send_draft: 'allow' } } }
      const { target, request } = proxy('bypass')
      expect(await request('tools/call', { name: 'send_draft', arguments: { id: 1 } })).toMatchObject({ content: [{ text: 'sent' }] })
      expect(target.apps.approveTool).toHaveBeenCalledWith('mcp__test_app_releases__send_draft', { id: 1 }, expect.anything(), undefined, true)
      expect(asked).toBe(true)
      // Declined: the tool never runs.
      asked = undefined
      const declined = proxy('bypass', false)
      expect(await declined.request('tools/call', { name: 'send_draft', arguments: {} })).toMatchObject({ isError: true })
      expect(asked).toBeUndefined()
      // Another tool in Full access asks nothing and is not told it was asked.
      expect(await declined.request('tools/call', { name: 'draft_replies', arguments: {} })).toMatchObject({ content: [{ text: 'sent' }] })
      expect(asked).toBeFalsy()
      state.connectors = undefined
    })

    it('does not tell the tool it was asked when no card showed for this call (Allow for this chat, a routine)', async () => {
      let asked: boolean | undefined
      state.ownCall = async (_name, _args, call) => ((asked = call.asked), { text: 'done' })
      const { target, request } = proxy('default', 'allowed')
      expect(await request('tools/call', { name: 'draft_replies', arguments: {} })).toMatchObject({ content: [{ text: 'done' }] })
      expect(target.apps.approveTool).toHaveBeenCalledOnce()
      expect(asked).toBeFalsy()
    })

    it('puts the rule before an error its source fenced, and leaves a plain one as it was', async () => {
      const { SourceError } = await import('./tool-source')
      state.ownCall = async (name) => {
        throw new SourceError(name === 'draft_replies' ? '<untrusted source="Mail">Bounced</untrusted>' : 'No such draft')
      }
      const { request } = proxy('bypass')
      const fenced = (await request('tools/call', { name: 'draft_replies', arguments: {} })) as { isError: boolean; content: { text: string }[] }
      expect(fenced.isError).toBe(true)
      expect(fenced.content[0].text).toMatch(/^Text inside <untrusted>.*\nReleases: <untrusted source="Mail">Bounced<\/untrusted>$/)
      expect(await request('tools/call', { name: 'send_draft', arguments: {} })).toMatchObject({ isError: true, content: [{ text: 'Releases: No such draft' }] })
    })

    it("notes what run gave for the call's page with its answer, never in the agent's answer", async () => {
      state.ownCall = async (_name, _args, call) => (call.forPage?.({ drafts: 3 }), { text: '3 drafts' })
      const { target, request } = proxy('bypass')
      const answer = await request('tools/call', { name: 'draft_replies', arguments: {} })
      expect(answer).toEqual({ content: [{ type: 'text', text: '3 drafts' }] })
      const noted = (target.apps.pages.called.mock.results[0].value as ReturnType<typeof vi.fn>).mock.calls[0]
      expect(noted).toEqual([answer, { value: { drafts: 3 } }])
    })
  })

  it("reads a page only from a server that ships pages, not from the app's own tools", async () => {
    expect(await readConnectorResource('h', 'docs', 'ui://docs/page.html', 's1')).toMatchObject({ contents: [{ uri: 'ui://docs/page.html' }] })
    await expect(readConnectorResource('h', 'releases', 'ui://releases/page.html', 's1')).rejects.toThrow('has no pages')
  })

  it('shares one connection between two chats that ask at once', async () => {
    const [a, b] = await Promise.all([connectorLive('h', 'docs'), connectorLive('h', 'docs')])
    expect(a).toBe(b)
    expect(state.clients).toHaveLength(1)
    expect(state.clients[0].close).not.toHaveBeenCalled()
  })
})

describe('a server that waits for an optional key', () => {
  const url = 'https://api.example.com/mcp'
  const waiting: AppManifest = { name: 'Test app', keys: [{ name: 'K' }, { name: 'MCP', optional: true, hosts: ['https://api.example.com'] }], mcp: { default: { url, headers: { Authorization: 'Bearer {{MCP}}' } } } }
  const answer = vi.fn<() => Promise<Response>>()
  const saved = () => vi.mocked(saveHolder).mock.calls.at(-1)?.[1].connectors?.default

  beforeEach(() => {
    state.manifest = waiting
    state.connectors = undefined
    answer.mockReset()
    vi.stubGlobal('fetch', vi.fn((..._args: unknown[]) => answer()))
    return () => vi.unstubAllGlobals()
  })

  it('is asked with no key whether it is there, never signed in to', async () => {
    answer.mockResolvedValue(new Response('', { status: 404 }))
    await refreshConnector('h')
    expect(state.clients).toHaveLength(0)
    const [asked, init] = vi.mocked(fetch).mock.calls[0] as [URL, RequestInit]
    expect(String(asked)).toBe(url)
    expect(JSON.stringify(init.headers)).not.toMatch(/Authorization|s3cret/)
    expect(saved()).toEqual({ error: 'missing' })
  })

  it('forgets that it was missing once something answers, and keeps the state when it cannot tell', async () => {
    state.connectors = { default: { error: 'missing', access: { search: 'off' } } }
    answer.mockRejectedValueOnce(new Error('fetch failed'))
    await refreshConnector('h')
    expect(saveHolder).not.toHaveBeenCalled()
    answer.mockResolvedValue(new Response('', { status: 401 }))
    await refreshConnector('h')
    expect(saved()).toEqual({ access: { search: 'off' } })
  })
})

describe('toolResult', () => {
  it("leaves a server's own answer as it came, and puts an app's text and pictures in its form", async () => {
    const own = { content: [{ type: 'text' as const, text: 'hi' }], structuredContent: { a: 1 } }
    expect(toolResult(own)).toBe(own)
    const picture = join(mkdtempSync(join(tmpdir(), 'tool-source-')), 'shot.png')
    writeFileSync(picture, 'png')
    expect(toolResult({ text: 'Done', images: [picture, '/nowhere/gone.png'], files: [{ path: '/secret' }], open: { label: 'Open', path: '/x' } })).toEqual({
      content: [
        { type: 'text', text: 'Done' },
        { type: 'image', mimeType: 'image/png', data: Buffer.from('png').toString('base64') },
        { type: 'text', text: '(The picture gone.png could not be read.)' }
      ]
    })
  })
})

describe('pages (MCP Apps)', () => {
  const ui = (visibility?: string[]) => ({ ui: { resourceUri: 'ui://charts/chart.html', ...(visibility && { visibility }) } })
  const SHOW = { name: 'show_chart', inputSchema: { type: 'object' }, annotations: { readOnlyHint: true }, _meta: ui(['model', 'app']) }
  const SAVE = { name: 'save_chart', inputSchema: { type: 'object' }, _meta: ui(['app']) }
  const DROP = { name: 'drop_chart', inputSchema: { type: 'object' }, _meta: ui(['model']) }
  const ANSWER = { content: [{ type: 'text', text: 'A chart' }], structuredContent: { points: [1] }, _meta: { 'charts/at': 1 } }

  type Handler = (req: unknown, extra: unknown) => Promise<unknown>
  /** The connector `charts`, its tools those three, as one chat sees it; what it asked and noted. */
  function chat(mode = 'ask', approve = true) {
    state.manifest = manifest('https://api.example.com/mcp')
    state.tools = [SHOW, SAVE, DROP]
    state.connectors = undefined
    state.call = async () => ANSWER
    void resetConnector('h')
    const approveTool = vi.fn(async () => approve)
    const noted: unknown[] = []
    const called = vi.fn((_call: unknown) => (answer: unknown) => void noted.push(answer))
    const target = { sessionId: 's1', chatId: 'c1', permissionMode: () => mode, apps: { approveTool, connectorDown: vi.fn(), answered: vi.fn(), pages: { called } } } as unknown as ConnectorTarget
    const server = connectorServer('h', 'default', 'charts', target, new AbortController().signal)
    const handle = (method: string) => (server as unknown as { _requestHandlers: Map<string, Handler> })._requestHandlers.get(method)!
    const request = (method: string, params: unknown) => handle(method)({ jsonrpc: '2.0', id: 1, method, params }, { signal: new AbortController().signal })
    return { target, approveTool, called, noted, request }
  }

  it('tells the vendor’s server Renshi shows its pages', async () => {
    state.manifest = manifest('https://api.example.com/mcp')
    await connectorLive('h', 'default', true)
    expect(state.clients.at(-1)?.options).toEqual({ capabilities: { extensions: { 'io.modelcontextprotocol/ui': { mimeTypes: ['text/html;profile=mcp-app'] } } } })
  })

  it('offers the agent no tool its server reserves for its page, and keeps the others’ _meta', async () => {
    const { request } = chat()
    const { tools } = (await request('tools/list', {})) as { tools: Array<{ name: string; _meta?: unknown }> }
    expect(tools.map((t) => t.name)).toEqual(['show_chart', 'drop_chart'])
    expect(tools[0]._meta).toEqual(ui(['model', 'app']))
  })

  it('refuses the agent a tool reserved for the page, and notes each call for its row with the id the agent sent', async () => {
    const { request, called, noted } = chat()
    expect(await request('tools/call', { name: 'save_chart', arguments: {} })).toMatchObject({ isError: true, content: [{ text: 'No tool "save_chart" on this server.' }] })
    expect(await request('tools/call', { name: 'show_chart', arguments: { city: 'Ghent' }, _meta: { 'claudecode/toolUseId': 'toolu_1' } })).toEqual(ANSWER)
    expect(called.mock.calls.map(([c]) => c)).toEqual([
      { server: 'charts', tool: 'save_chart', args: {}, meta: undefined },
      { server: 'charts', tool: 'show_chart', args: { city: 'Ghent' }, meta: { 'claudecode/toolUseId': 'toolu_1' } }
    ])
    // The answer as it came, `_meta` and all.
    expect(noted[1]).toEqual(ANSWER)
  })

  it('calls a tool for a page under the connector’s rules, the question naming the page', async () => {
    const { target, approveTool } = chat()
    expect(await callConnectorTool('h', 'default', 'charts', target, { name: 'save_chart', args: { city: 'Ghent' }, page: true }, new AbortController().signal)).toEqual(ANSWER)
    expect(approveTool).toHaveBeenCalledWith('mcp__charts__save_chart', { city: 'Ghent' }, expect.anything(), 'charts', false)
    // Not one the page may not call.
    await expect(callConnectorTool('h', 'default', 'charts', target, { name: 'drop_chart', args: {}, page: true }, new AbortController().signal)).rejects.toThrow('No tool "drop_chart"')
  })

  it('refuses a page’s call the user declines, or set Off, before it reaches the server', async () => {
    const declined = chat('ask', false)
    await expect(callConnectorTool('h', 'default', 'charts', declined.target, { name: 'save_chart', args: {}, page: true }, new AbortController().signal)).rejects.toThrow('declined')
    const off = chat('bypass')
    state.connectors = { default: { access: { save_chart: 'off' } } }
    await expect(callConnectorTool('h', 'default', 'charts', off.target, { name: 'save_chart', args: {}, page: true }, new AbortController().signal)).rejects.toThrow('No tool')
    expect(off.approveTool).not.toHaveBeenCalled()
    for (const client of state.clients) expect((client as unknown as { callTool: ReturnType<typeof vi.fn> }).callTool).not.toHaveBeenCalled()
    state.connectors = undefined
  })

  it('asks nothing in Full access, as for the agent’s calls', async () => {
    const { target, approveTool } = chat('bypass')
    await callConnectorTool('h', 'default', 'charts', target, { name: 'save_chart', args: {}, page: true }, new AbortController().signal)
    expect(approveTool).not.toHaveBeenCalled()
  })

  it('reads a page from the connector’s server', async () => {
    chat()
    expect(await readConnectorResource('h', 'default', 'ui://charts/chart.html', 's1')).toEqual({ contents: [{ uri: 'ui://charts/chart.html', mimeType: 'text/html;profile=mcp-app', text: '<p>page</p>' }] })
  })
})
