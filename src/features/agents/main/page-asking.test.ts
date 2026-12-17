import { describe, expect, it } from 'vitest'
import type { PermissionMode } from '../../../shared/core/agents'
import { PageAsking } from './page-asking'

/** Renshi's own question before a page's call, for the agents that never ask. */

function asking(mode: PermissionMode, answers: Array<'allow' | 'always' | 'deny'> = []) {
  const asked: Array<{ name: string; input: unknown; canAlwaysAllow: boolean; page?: string; signal: AbortSignal }> = []
  const gate = new PageAsking({
    provider: 'copilot',
    mode: () => mode,
    requestPermission: async (name, input, canAlwaysAllow, signal, asker) => {
      asked.push({ name, input, canAlwaysAllow, page: asker?.page, signal })
      return answers.shift() ?? 'deny'
    }
  })
  return { gate, asked }
}

describe('PageAsking', () => {
  it('asks as for the agent’s own call of the tool, the card naming the page’s server', async () => {
    const { gate, asked } = asking('ask', ['allow'])
    expect(await gate.allows('mobbin', 'save', { id: 1 })).toBe(true)
    expect(asked).toEqual([expect.objectContaining({ name: 'mcp__mobbin__save', input: { id: 1 }, canAlwaysAllow: true, page: 'mobbin' })])
  })

  it('a refusal is false', async () => {
    const { gate } = asking('acceptEdits', ['deny'])
    expect(await gate.allows('mobbin', 'save', {})).toBe(false)
  })

  it('runs it unasked in Full access only', async () => {
    for (const mode of ['ask', 'acceptEdits', 'auto'] as const) {
      const { gate, asked } = asking(mode, ['allow'])
      await gate.allows('mobbin', 'save', {})
      expect(asked).toHaveLength(1)
    }
    const { gate, asked } = asking('bypass')
    expect(await gate.allows('mobbin', 'save', {})).toBe(true)
    expect(asked).toHaveLength(0)
  })

  it('"Allow for this chat" holds for that tool until the process ends, and a question still open is then refused', async () => {
    const { gate, asked } = asking('ask', ['always', 'deny', 'deny'])
    expect(await gate.allows('mobbin', 'save', {})).toBe(true)
    expect(await gate.allows('mobbin', 'save', { other: true })).toBe(true)
    expect(await gate.allows('mobbin', 'delete', {})).toBe(false)
    expect(asked).toHaveLength(2)
    const open = asked[1].signal
    gate.reset()
    expect(open.aborted).toBe(true)
    expect(await gate.allows('mobbin', 'save', {})).toBe(false)
    expect(asked).toHaveLength(3)
  })
})
