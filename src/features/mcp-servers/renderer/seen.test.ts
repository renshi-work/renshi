import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { ChatId } from '../../../shared/core/ids'
import type { McpServerRow, McpStatus } from '../shared'
import { mcpSeenStore, noteServers } from './seen'
import { iconOf } from './view'

const rows = (status: McpStatus): McpServerRow[] => [{ id: 'own:x', name: 'x', owner: 'own', status }]
const dot = (status: McpStatus) => iconOf(rows(status), 'claude', mcpSeenStore.get()).dot

describe('two chats open on one session, with the same server in two states', () => {
  let n = 0
  let a: ChatId, b: ChatId
  const written = vi.fn()
  beforeEach(() => {
    vi.stubGlobal('localStorage', { getItem: () => null, setItem: written })
    mcpSeenStore.set([])
    written.mockClear()
    a = `a${++n}` as ChatId
    b = `b${n}` as ChatId
  })

  it('settle: one that works takes nothing back from the one where it failed', () => {
    noteServers(a, 'claude', rows('connected'), false)
    noteServers(b, 'claude', rows('failed'), false)
    expect(dot('failed')).toBe('failed')
    // Every chat's button hears the store. A chat that answered a change of it would go on for ever.
    const heard = mcpSeenStore.subscribe(() => {
      if (written.mock.calls.length > 20) throw new Error('never settles')
      noteServers(a, 'claude', rows('connected'), false)
      noteServers(b, 'claude', rows('failed'), true)
    })
    noteServers(b, 'claude', rows('failed'), true)
    heard()
    expect(written).toHaveBeenCalledOnce()
    expect(dot('failed')).toBeUndefined()
    // Seen again after its view was closed and opened.
    noteServers(a, 'claude', rows('connected'), false)
    expect(dot('failed')).toBeUndefined()
  })

  it('a server that comes to work forgets its problem, so the next one shows', () => {
    noteServers(a, 'claude', rows('failed'), true)
    noteServers(a, 'claude', rows('checking'), true)
    expect(dot('failed')).toBeUndefined()
    noteServers(a, 'claude', rows('connected'), false)
    expect(dot('failed')).toBe('failed')
  })
})
