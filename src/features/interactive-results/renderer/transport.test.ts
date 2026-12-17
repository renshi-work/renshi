import { describe, expect, it, vi } from 'vitest'
import { LIMITS } from '../shared'
import { jsonSize } from './json-size'
import { FrameTransport } from './transport'

const ORIGIN = 'renshi-result://r1'
const ping = (id = 1) => ({ jsonrpc: '2.0', id, method: 'ping' })

function setup() {
  const target = { postMessage: vi.fn() } as unknown as Window
  const listeners = new Set<(event: MessageEvent) => void>()
  const receiver = {
    addEventListener: (_type: string, f: never) => void listeners.add(f),
    removeEventListener: (_type: string, f: never) => void listeners.delete(f)
  } as unknown as Window
  const clock = { now: 0 }
  const onFlood = vi.fn()
  const heard: unknown[] = []
  const transport = new FrameTransport({ target, origin: ORIGIN, onFlood, receiver, now: () => clock.now })
  transport.onmessage = (message) => heard.push(message)
  const say = (data: unknown, from: { source?: unknown; origin?: string } = {}) => {
    for (const f of listeners) f({ source: target, origin: ORIGIN, data, ...from } as MessageEvent)
  }
  return { target, transport, heard, say, clock, onFlood, listeners }
}

describe('FrameTransport', () => {
  it('hears its page and no one else', async () => {
    const t = setup()
    t.say(ping())
    expect(t.heard).toEqual([])
    await t.transport.start()
    t.say(ping())
    expect(t.heard).toHaveLength(1)
    for (const from of [{ source: {} }, { source: null }, { origin: 'renshi-result://r2' }, { origin: 'null' }, { origin: '' }, { origin: `${ORIGIN}/` }, { origin: 'file://' }]) t.say(ping(), from)
    expect(t.heard).toHaveLength(1)
    await t.transport.close()
    t.say(ping())
    expect(t.heard).toHaveLength(1)
    expect(t.listeners.size).toBe(0)
  })

  it('posts to the exact origin of its page', async () => {
    const t = setup()
    await t.transport.send(ping() as never)
    expect(t.target.postMessage).toHaveBeenCalledWith(ping(), ORIGIN)
  })

  it('drops what is not a message, or too large, and logs none of it', async () => {
    const logs = (['log', 'debug', 'info', 'warn', 'error'] as const).map((level) => vi.spyOn(console, level).mockImplementation(() => undefined))
    const t = setup()
    await t.transport.start()
    const cycle: Record<string, unknown> = { ...ping() }
    cycle.params = { cycle }
    for (const data of [null, 'ping', 1, [], {}, { jsonrpc: '1.0', id: 1, method: 'ping' }, { ...ping(), params: new Map() }, { ...ping(), params: { a: new ArrayBuffer(8) } }, cycle, { ...ping(), params: { text: 'x'.repeat(LIMITS.messageSize) } }, { ...ping(), params: { list: Array(LIMITS.messageSize) } }]) t.say(data)
    expect(t.heard).toEqual([])
    t.say({ ...ping(), params: { text: 'x'.repeat(LIMITS.messageSize / 2) } })
    expect(t.heard).toHaveLength(1)
    for (const log of logs) {
      expect(log).not.toHaveBeenCalled()
      log.mockRestore()
    }
  })

  it('lets a burst through, then so many a second, and says once that a page floods it', async () => {
    const t = setup()
    await t.transport.start()
    for (let i = 0; i < LIMITS.messageBurst + 50; i++) t.say(ping(i))
    expect(t.heard).toHaveLength(LIMITS.messageBurst)
    expect(t.onFlood).not.toHaveBeenCalled()
    t.clock.now = 1000
    for (let i = 0; i < LIMITS.messageRate * 2; i++) t.say(ping(i))
    expect(t.heard).toHaveLength(LIMITS.messageBurst + LIMITS.messageRate)
    for (let i = 0; i < LIMITS.floodDrops * 3; i++) t.say(ping(i))
    expect(t.onFlood).toHaveBeenCalledTimes(1)
  })
})

describe('jsonSize', () => {
  it('is about the length of the JSON', () => {
    for (const value of [{ a: [1, 'two', null, { b: true }] }, 'x'.repeat(1000), Array(100).fill('abc')]) {
      const size = jsonSize(value, 1e6)!
      expect(size).toBeGreaterThanOrEqual(JSON.stringify(value).length * 0.8)
      expect(size).toBeLessThan(JSON.stringify(value).length * 3)
    }
    expect(jsonSize('x'.repeat(100), 50)).toBeUndefined()
    expect(jsonSize({ ['k'.repeat(100)]: 1 }, 50)).toBeUndefined()
  })
})
