import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { AppConnectorState, AppManifest } from '../../shared'
import type { ConnectorTarget } from './connector'

const state = vi.hoisted(() => ({
  manifest: undefined as AppManifest | undefined,
  transports: [] as { url: URL; options: Record<string, unknown> }[],
  clients: [] as { connect: ReturnType<typeof vi.fn>; close: ReturnType<typeof vi.fn>; listTools: ReturnType<typeof vi.fn> }[],
  /** The holder's connector, and the tools the vendor's server lists. */
  connector: undefined as AppConnectorState | undefined,
  tools: [] as string[],
  /** How the next client's connect ends: at once, or when the test says. */
  connect: undefined as (() => Promise<void>) | undefined
}))

vi.mock('../electron', () => ({ appVersion: () => '0.0.0' }))
vi.mock('../host', () => ({ getSettings: () => ({ apps: [] }) }))
vi.mock('../keys/holders', () => ({
  holder: (id: string) => ({ id, keys: ['K'], connector: state.connector }),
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
    listTools = vi.fn(() => Promise.resolve({ tools: state.tools.map((name) => ({ name, inputSchema: { type: 'object' } })) }))
    constructor() {
      state.clients.push(this)
    }
  }
}))

const { connectorLive, connectorServer, downReason, resetConnector } = await import('./connector')
const { StreamableHTTPError } = await import('@modelcontextprotocol/sdk/client/streamableHttp.js')
const { saveHolder } = await import('../keys/holders')

const manifest = (url: string): AppManifest => ({
  name: 'Test app',
  keys: [{ name: 'K', hosts: ['https://api.example.com'] }],
  mcp: { url, headers: { Authorization: 'Bearer {{K}}' } }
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
    await expect(connectorLive('h', true)).rejects.toThrow(/K only goes to api\.example\.com, not https:\/\/evil\.example/)
    expect(state.transports).toHaveLength(0)
  })

  it('signs in with the keys filled in, and never follows a redirect to another origin', async () => {
    state.manifest = manifest('https://api.example.com/mcp')
    await connectorLive('h', true)
    expect(state.transports[0].url.href).toBe('https://api.example.com/mcp')
    expect(state.transports[0].options).toMatchObject({ requestInit: { headers: { Authorization: 'Bearer s3cret' } }, redirectPolicy: 'same-origin' })
  })
})

describe('a connection that ends after the connector was reset', () => {
  it('is closed, not leaked', async () => {
    state.manifest = manifest('https://api.example.com/mcp')
    let finish!: () => void
    state.connect = () => new Promise<void>((done) => (finish = done))
    const pending = connectorLive('h', true)
    await vi.waitFor(() => expect(state.clients).toHaveLength(1))
    // A key changed meanwhile: the next use connects again.
    resetConnector('h')
    state.connect = undefined
    finish()
    const live = await pending
    expect(state.clients[0].close).toHaveBeenCalled()
    // The caller gets a connection made after the reset.
    expect(state.clients).toHaveLength(2)
    expect(live.client).toBe(state.clients[1])
  })
})

describe('a connection that fails', () => {
  const recorded = async (status: number) => {
    state.manifest = manifest('https://api.example.com/mcp')
    state.connect = () => Promise.reject(new StreamableHTTPError(status, 'Error POSTing to endpoint'))
    await expect(connectorLive('h', true)).rejects.toThrow()
    return vi.mocked(saveHolder).mock.calls.at(-1)?.[1].connector?.error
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
    const server = connectorServer('h', 'test_app', target, new AbortController().signal)
    const list = (server as unknown as { _requestHandlers: Map<string, (req: unknown, extra: unknown) => Promise<unknown>> })._requestHandlers.get('tools/list')!
    const answer = await list({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} }, { signal: new AbortController().signal })
    return { answer, connectorDown }
  }

  it('leaves out the tools set to Off', async () => {
    state.tools = ['search', 'remove']
    state.connector = { access: { remove: 'off' } }
    const { answer } = await listed()
    state.tools = []
    state.connector = undefined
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
