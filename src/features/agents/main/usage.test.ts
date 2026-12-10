import { describe, expect, it } from 'vitest'
import { NO_USAGE, plusUsage, turnShare } from './usage'

const usage = (inputTokens: number, outputTokens: number, costUsd?: number) => ({ ...NO_USAGE, inputTokens, outputTokens, ...(costUsd === undefined ? {} : { costUsd }) })

describe('turn usage', () => {
  it('adds up a turn’s model calls, cost only when one reported it', () => {
    expect(plusUsage(usage(10, 2), usage(5, 1))).toEqual(usage(15, 3))
    expect(plusUsage(usage(10, 2, 0.5), usage(5, 1))).toEqual(usage(15, 3, 0.5))
  })

  it('a turn’s share of running totals', () => {
    expect(turnShare(usage(150, 30, 2), usage(100, 20, 1.5))).toEqual(usage(50, 10, 0.5))
    expect(turnShare(usage(150, 30), undefined)).toEqual(usage(150, 30))
  })

  it('totals that restarted (a /clear, a resume without saved totals) are the turn', () => {
    expect(turnShare(usage(40, 30), usage(100, 20))).toEqual(usage(40, 30))
    expect(turnShare(usage(150, 30, 1), usage(100, 20, 2))).toEqual(usage(150, 30, 1))
  })
})
