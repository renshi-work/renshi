import type { TurnUsage } from '../../../shared/core/agents'

export const NO_USAGE: TurnUsage = { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 }

export function plusUsage(a: TurnUsage, b: TurnUsage): TurnUsage {
  const cost = a.costUsd === undefined && b.costUsd === undefined ? undefined : (a.costUsd ?? 0) + (b.costUsd ?? 0)
  return {
    inputTokens: a.inputTokens + b.inputTokens,
    outputTokens: a.outputTokens + b.outputTokens,
    cacheReadTokens: a.cacheReadTokens + b.cacheReadTokens,
    cacheWriteTokens: a.cacheWriteTokens + b.cacheWriteTokens,
    ...(cost === undefined ? {} : { costUsd: cost })
  }
}

/**
 * One turn's share of running totals: `totals` minus the totals before it. When `before` does not fit under
 * `totals` (the count restarted: a /clear, a conversation resumed without its saved totals), `totals` is the turn.
 */
export function turnShare(totals: TurnUsage, before: TurnUsage | undefined): TurnUsage {
  if (!before) return totals
  const keys = ['inputTokens', 'outputTokens', 'cacheReadTokens', 'cacheWriteTokens'] as const
  if (keys.some((k) => totals[k] < before[k]) || (totals.costUsd ?? 0) < (before.costUsd ?? 0)) return totals
  return {
    inputTokens: totals.inputTokens - before.inputTokens,
    outputTokens: totals.outputTokens - before.outputTokens,
    cacheReadTokens: totals.cacheReadTokens - before.cacheReadTokens,
    cacheWriteTokens: totals.cacheWriteTokens - before.cacheWriteTokens,
    ...(totals.costUsd === undefined ? {} : { costUsd: Math.max(0, totals.costUsd - (before.costUsd ?? 0)) })
  }
}
