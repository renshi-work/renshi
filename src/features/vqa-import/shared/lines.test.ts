import { describe, expect, it } from 'vitest'
import { bringOverLine, keysCount, leftLine } from './lines'

describe('the first-launch screen lines', () => {
  it('count keys', () => {
    expect(keysCount(1)).toBe('1 key')
    expect(keysCount(2)).toBe('2 keys')
  })

  it('name the one key left, else count them', () => {
    expect(leftLine([{ kind: 'app', holderId: 'i1', name: 'Linear' }])).toBe("Linear's key to enter again")
    expect(leftLine([{ kind: 'agent', provider: 'claude', name: 'Claude Code' }])).toBe("Claude Code's key to enter again")
    expect(leftLine([{ kind: 'agent', provider: 'codex', name: 'Codex' }, { kind: 'app', holderId: 'i1', name: 'Linear' }])).toBe('2 keys to enter again')
  })

  it('name the one key to bring over from vQA, else count them', () => {
    expect(bringOverLine([{ kind: 'agent', provider: 'claude', name: 'Claude Code' }])).toBe("Bring over Claude Code's key saved in vQA")
    expect(bringOverLine([{ kind: 'app', holderId: 'i1', name: 'Linear' }])).toBe("Bring over Linear's key saved in vQA")
    expect(
      bringOverLine([
        { kind: 'agent', provider: 'codex', name: 'Codex' },
        { kind: 'app', holderId: 'i1', name: 'Linear' },
        { kind: 'app', holderId: 'i2', name: 'Slack' }
      ])
    ).toBe('Bring over 3 keys saved in vQA')
  })
})
