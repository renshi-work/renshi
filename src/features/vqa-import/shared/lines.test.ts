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

  it('say what the keys to copy from vQA are, naming whose', () => {
    expect(bringOverLine([{ kind: 'agent', provider: 'claude', name: 'Claude Code' }])).toBe(
      'Your Claude Code API key is saved in vQA. Copy it to Renshi to keep using it.'
    )
    expect(bringOverLine([{ kind: 'app', holderId: 'i1', name: 'Linear' }])).toBe('Your Linear API key is saved in vQA. Copy it to Renshi to keep using it.')
    expect(
      bringOverLine([
        { kind: 'agent', provider: 'codex', name: 'Codex' },
        { kind: 'app', holderId: 'i1', name: 'Linear' },
        { kind: 'app', holderId: 'i2', name: 'Slack' }
      ])
    ).toBe('Your API keys for Codex, Linear and Slack are saved in vQA. Copy them to Renshi to keep using them.')
    expect(
      bringOverLine([
        { kind: 'agent', provider: 'claude', name: 'Claude Code' },
        { kind: 'agent', provider: 'claude', name: 'Claude Code' }
      ])
    ).toBe('Your API keys for Claude Code are saved in vQA. Copy them to Renshi to keep using them.')
    expect(
      bringOverLine(['A', 'B', 'C', 'D', 'E'].map((name, i) => ({ kind: 'app' as const, holderId: `i${i}`, name })))
    ).toBe('Your API keys for A, B and 3 more are saved in vQA. Copy them to Renshi to keep using them.')
  })
})
