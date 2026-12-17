import { describe, expect, it, vi } from 'vitest'
import { LIMITS, type ResultOutcome } from '../shared'
import { ResultBridge, type PageContext } from './bridge'
import type { PageRequests } from './requests'

const ORIGIN = 'renshi-result://r1'
const RESULT = { result: { content: [{ type: 'text', text: 'two screens' }], structuredContent: { n: 2 }, _meta: { private: 1 } } } satisfies ResultOutcome
type Message = { id?: number; method?: string; params?: Record<string, unknown>; result?: Record<string, unknown>; error?: { code: number; message: string } }

/** A page played by hand: what it was sent, what it says. */
async function setup(requests: Partial<PageRequests> = {}, context: PageContext = { theme: 'light' }) {
  const sent: Message[] = []
  let hear: ((event: MessageEvent) => void) | undefined
  const target = { postMessage: (message: Message) => sent.push(message) } as unknown as Window
  const told = { onReady: vi.fn(), onHeight: vi.fn(), onFailed: vi.fn() }
  const all = { openLink: vi.fn(), draft: vi.fn(), callTool: vi.fn(async () => RESULT.result), readResource: vi.fn(async () => ({ contents: [] })), ...requests } as unknown as PageRequests
  const bridge = new ResultBridge({
    target,
    origin: ORIGIN,
    receiver: { addEventListener: (_: string, f: never) => (hear = f), removeEventListener: () => (hear = undefined) } as unknown as Window,
    context,
    offers: { links: true, drafts: false, tools: true, resources: false },
    requests: all,
    input: { query: 'settings' },
    ...told
  })
  await bridge.connect()
  const settle = () => new Promise((resolve) => setTimeout(resolve, 5))
  const say = async (message: object) => {
    hear?.({ source: target, origin: ORIGIN, data: { jsonrpc: '2.0', ...message } } as MessageEvent)
    await settle()
  }
  const ask = async (id: number, method: string, params: object = {}) => {
    await say({ id, method, params })
    return sent.find((m) => m.id === id && !m.method)
  }
  const initialize = () => ask(900, 'ui/initialize', { protocolVersion: '2026-01-26', appInfo: { name: 'page', version: '1' }, appCapabilities: {} })
  const ready = async () => {
    await initialize()
    await say({ method: 'ui/notifications/initialized' })
  }
  return { bridge, sent, say, ask, initialize, ready, settle, requests: all, ...told, methods: () => sent.map((m) => m.method).filter(Boolean), heardStill: () => !!hear }
}

describe('ResultBridge', () => {
  it('tells the page who shows it, how, and what it may ask', async () => {
    const t = await setup()
    const { result } = (await t.initialize())!
    expect(result).toMatchObject({ hostInfo: { name: 'Renshi' }, hostCapabilities: { openLinks: {}, serverTools: {} }, hostContext: { theme: 'light' } })
    expect(Object.keys(result!.hostCapabilities as object).sort()).toEqual(['openLinks', 'serverTools'])
  })

  it('sends nothing before the page is ready, then the input once and the result after it', async () => {
    const t = await setup()
    t.bridge.end(RESULT)
    t.bridge.update({ theme: 'light' })
    await t.settle()
    expect(t.sent).toEqual([])
    await t.initialize()
    expect(t.methods()).toEqual([])
    await t.say({ method: 'ui/notifications/initialized' })
    expect(t.methods()).toEqual(['ui/notifications/tool-input', 'ui/notifications/tool-result'])
    expect(t.sent.at(-2)!.params).toEqual({ arguments: { query: 'settings' } })
    expect(t.sent.at(-1)!.params).toEqual(RESULT.result)
    await t.say({ method: 'ui/notifications/initialized' })
    expect(t.methods()).toHaveLength(2)
    expect(t.onReady).toHaveBeenCalledOnce()
  })

  it('sends a result that comes long after the page was ready, and only the first', async () => {
    const t = await setup()
    await t.ready()
    expect(t.methods()).toEqual(['ui/notifications/tool-input'])
    t.bridge.end(RESULT)
    t.bridge.end({ cancelled: 'late' })
    await t.settle()
    expect(t.methods()).toEqual(['ui/notifications/tool-input', 'ui/notifications/tool-result'])
  })

  it('says a call was cancelled', async () => {
    const t = await setup()
    await t.ready()
    t.bridge.end({ cancelled: 'Stopped' })
    await t.settle()
    expect(t.sent.at(-1)).toMatchObject({ method: 'ui/notifications/tool-cancelled', params: { reason: 'Stopped' } })
  })

  it('sends what changed of its place, what changed during the handshake included', async () => {
    const t = await setup()
    await t.initialize()
    t.bridge.update({ theme: 'dark' })
    await t.say({ method: 'ui/notifications/initialized' })
    expect(t.sent.filter((m) => m.method === 'ui/notifications/host-context-changed').map((m) => m.params)).toEqual([{ theme: 'dark' }])
    t.bridge.update({ theme: 'dark' })
    t.bridge.update({ theme: 'dark', containerDimensions: { width: 400 } })
    await t.settle()
    expect(t.sent.at(-1)!.params).toEqual({ containerDimensions: { width: 400 } })
  })

  it('passes a request on once the page is ready, and not before', async () => {
    const t = await setup()
    expect((await t.ask(1, 'ui/open-link', { url: 'https://a.com' }))?.error).toBeDefined()
    expect((await t.ask(2, 'tools/call', { name: 'x', arguments: {} }))?.error).toBeDefined()
    await t.say({ method: 'ui/notifications/size-changed', params: { height: 100 } })
    expect(t.requests.openLink).not.toHaveBeenCalled()
    expect(t.requests.callTool).not.toHaveBeenCalled()
    expect(t.onHeight).not.toHaveBeenCalled()
    await t.ready()
    expect((await t.ask(3, 'ui/open-link', { url: 'https://a.com' }))?.result).toEqual({})
    expect((await t.ask(4, 'tools/call', { name: 'x', arguments: { a: 1 } }))?.result).toMatchObject({ structuredContent: { n: 2 } })
    expect(t.requests.callTool).toHaveBeenCalledWith('x', { a: 1 })
    await t.say({ method: 'ui/notifications/size-changed', params: { height: 100 } })
    expect(t.onHeight).toHaveBeenCalledWith(100)
  })

  it("answers a refusal with the standard's error", async () => {
    const t = await setup({ openLink: () => Promise.reject(Object.assign(new Error('No.'), { code: -32000 })) })
    await t.ready()
    expect((await t.ask(1, 'ui/open-link', { url: 'https://a.com' }))?.error).toMatchObject({ code: -32000, message: 'No.' })
  })

  it('offers nothing else: no words to the agent, no other display, no download, no model', async () => {
    const t = await setup()
    await t.ready()
    for (const [id, method, params] of [
      [1, 'ui/update-model-context', { content: [{ type: 'text', text: 'x' }] }],
      [2, 'ui/download-file', { contents: [] }],
      [3, 'sampling/createMessage', { messages: [], maxTokens: 1 }],
      [4, 'tools/list', {}],
      [5, 'resources/list', {}],
      [6, 'prompts/list', {}],
      [7, 'anything/else', {}]
    ] as const) expect((await t.ask(id, method, params))?.error, method).toBeDefined()
    expect((await t.ask(8, 'ui/request-display-mode', { mode: 'fullscreen' }))?.result ?? { mode: 'inline' }).toEqual({ mode: 'inline' })
  })

  it('gives up on a result too large to send', async () => {
    const t = await setup()
    await t.ready()
    t.bridge.end({ result: { content: [{ type: 'image', data: 'x'.repeat(LIMITS.resultSize) }] } })
    expect(t.onFailed).toHaveBeenCalledWith('too-large')
    expect(t.methods()).not.toContain('ui/notifications/tool-result')
  })

  it('tells the page it is closing, waits for its answer, and half a second at most', async () => {
    const t = await setup()
    await t.ready()
    const closed = t.bridge.close()
    await t.settle()
    const asked = t.sent.at(-1)!
    expect(asked.method).toBe('ui/resource-teardown')
    expect(t.heardStill()).toBe(true)
    await t.say({ id: asked.id, result: {} })
    await closed
    expect(t.heardStill()).toBe(false)

    const silent = await setup()
    await silent.ready()
    const from = performance.now()
    await silent.bridge.close()
    expect(performance.now() - from).toBeLessThan(LIMITS.teardownMs + 200)
    expect(silent.heardStill()).toBe(false)
  })
})
