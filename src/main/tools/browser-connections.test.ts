import { describe, expect, it } from 'vitest'
import { BrowserConnections, IDLE_BEFORE_SUPERSEDED_MS } from './browser-connections'

const MIN = 60_000

describe('BrowserConnections', () => {
  const setup = () => {
    let now = 0
    const connections = new BrowserConnections<string>(() => now)
    return { connections, at: (ms: number) => (now = ms) }
  }

  it('a chat’s new connection supersedes its older idle ones, never another chat’s', () => {
    const { connections, at } = setup()
    connections.add('a', { chatId: 'c1', sessionId: 's', transport: 'A' })
    connections.add('other', { chatId: 'c2', sessionId: 's', transport: 'O' })
    at(3 * MIN)
    connections.add('b', { chatId: 'c1', sessionId: 's', transport: 'B' })
    expect(connections.superseded('c1', 'b')).toEqual(['a'])
    expect(connections.superseded('c2', 'other')).toEqual([])
  })

  it('keeps one that saw a request in the last two minutes', () => {
    const { connections, at } = setup()
    connections.add('a', { chatId: 'c1', sessionId: 's', transport: 'A' })
    at(10 * MIN)
    connections.seen('a')
    at(10 * MIN + IDLE_BEFORE_SUPERSEDED_MS - 1)
    connections.add('b', { chatId: 'c1', sessionId: 's', transport: 'B' })
    expect(connections.superseded('c1', 'b')).toEqual([])
    at(10 * MIN + IDLE_BEFORE_SUPERSEDED_MS)
    expect(connections.superseded('c1', 'b')).toEqual(['a'])
  })

  it('keeps one with a call in flight, however long it runs', () => {
    const { connections, at } = setup()
    connections.add('a', { chatId: 'c1', sessionId: 's', transport: 'A' })
    const done = connections.call('a')
    at(30 * MIN)
    connections.add('b', { chatId: 'c1', sessionId: 's', transport: 'B' })
    expect(connections.superseded('c1', 'b')).toEqual([])
    done()
    done()
    at(33 * MIN)
    expect(connections.superseded('c1', 'b')).toEqual(['a'])
  })

  it('removes and finds connections by chat or session', () => {
    const { connections } = setup()
    connections.add('a', { chatId: 'c1', sessionId: 's1', transport: 'A' })
    connections.add('b', { chatId: 'c2', sessionId: 's2', transport: 'B' })
    expect(connections.get('a')?.transport).toBe('A')
    expect(connections.take((e) => e.sessionId === 's2').map((e) => e.transport)).toEqual(['B'])
    expect(connections.get('b')).toBeUndefined()
    expect(connections.take(() => true).map((e) => e.transport)).toEqual(['A'])
  })
})
