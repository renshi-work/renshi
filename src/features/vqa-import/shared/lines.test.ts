import { describe, expect, it } from 'vitest'
import { keysCount, leftLine } from './lines'

describe('the first-launch screen lines', () => {
  it('count keys', () => {
    expect(keysCount(1, 'saved')).toBe('1 saved key')
    expect(keysCount(3, 'saved')).toBe('3 saved keys')
    expect(keysCount(2)).toBe('2 keys')
  })

  it('name the one key left, else count them', () => {
    expect(leftLine([{ kind: 'app', holderId: 'i1', name: 'Linear' }])).toBe("Linear's key to enter again")
    expect(leftLine([{ kind: 'agent', provider: 'claude', name: 'Claude Code' }])).toBe("Claude Code's key to enter again")
    expect(leftLine([{ kind: 'agent', provider: 'codex', name: 'Codex' }, { kind: 'app', holderId: 'i1', name: 'Linear' }])).toBe('2 keys to enter again')
  })
})
