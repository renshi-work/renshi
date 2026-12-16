import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { AppConnectors, AppManifest } from '../../shared'
import type { ConnectorTarget } from './connector'

const state = vi.hoisted(() => ({
  manifest: undefined as AppManifest | undefined,
  transports: [] as { url: URL; options: Record<string, unknown> }[],
  clients: [] as { connect: ReturnType<typeof vi.fn>; close: ReturnType<typeof vi.fn>; listTools: ReturnType<typeof vi.fn> }[],
  /** The state of the holder's servers, and the tools a vendor's server lists. */
  connectors: undefined as AppConnectors | undefined,
  tools: [] as unknown[],
  /** How the next client's connect ends: at once, or when the test says. */
  connect: undefined as (() => Promise<void>) | undefined,
  call: (() => Promise.resolve({ content: [] })) as () => Promise<unknown>,
  connectorUsed: vi.fn()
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
    constructor() {
      state.clients.push(this)
    }
  }
}))

const { connectorLive, connectorServer, downReason, refreshConnector, resetConnector } = await import('./connector')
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
    const target = { permissionMode: () => 'bypass', apps: { approveTool: vi.fn(), connectorDown: vi.fn() } } as unknown as ConnectorTarget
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
    const target = { sessionId: 's1', chatId: 'c1', permissionMode: () => 'bypass', apps: { approveTool: vi.fn(), connectorDown: vi.fn() } } as unknown as ConnectorTarget
    const proxy = connectorServer('h', server, `test_app_${server}`, target, new AbortController().signal)
    const handle = (proxy as unknown as { _requestHandlers: Map<string, (req: unknown, extra: unknown) => Promise<unknown>> })._requestHandlers.get(method)!
    return { answer: handle({ jsonrpc: '2.0', id: 1, method, params }, { signal: new AbortController().signal }), target }
  }

  beforeEach(() => {
    state.manifest = several
    state.tools = [{ name: 'search', inputSchema: { type: 'object' } }]
    state.connectors = undefined
    state.call = async () => ({ content: [] })
  })

  it('lists again the ones that are on, run and have their keys, each in its own state', async () => {
    state.connectors = { docs: { off: true, access: { search: 'off' } } }
    await refreshConnector('h')
    expect(state.clients).toHaveLength(1)
    expect(vi.mocked(saveHolder).mock.calls).toEqual([['h', { connectors: { ...state.connectors, linear: expect.objectContaining({ tools: [{ name: 'search' }] }) } }]])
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
    for (const server of ['nope', 'releases', 'constructor']) await expect(connectorLive('h', server)).rejects.toThrow(/has no server/)
    expect(saveHolder).not.toHaveBeenCalled()
  })

  it('shares one connection between two chats that ask at once', async () => {
    const [a, b] = await Promise.all([connectorLive('h', 'docs'), connectorLive('h', 'docs')])
    expect(a).toBe(b)
    expect(state.clients).toHaveLength(1)
    expect(state.clients[0].close).not.toHaveBeenCalled()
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
