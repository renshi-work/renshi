import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MINUTE, SECOND, clockNow, subscribeClock } from './use-now'

beforeEach(() => vi.useFakeTimers({ now: 1_000_000 }))
afterEach(() => vi.useRealTimers())

describe('subscribeClock', () => {
  it('shares one timer between the readers of an interval, and stops it after the last', () => {
    const a = vi.fn()
    const b = vi.fn()
    const offA = subscribeClock(MINUTE, a)
    const offB = subscribeClock(MINUTE, b)
    expect(vi.getTimerCount()).toBe(1)
    vi.advanceTimersByTime(MINUTE)
    expect(a).toHaveBeenCalledTimes(1)
    expect(b).toHaveBeenCalledTimes(1)
    expect(clockNow(MINUTE)).toBe(1_000_000 + MINUTE)
    offA()
    offB()
    expect(vi.getTimerCount()).toBe(0)
  })

  it('a faster tick renews the slower clock without waking its readers', () => {
    const slow = vi.fn()
    const offSlow = subscribeClock(MINUTE, slow)
    const offFast = subscribeClock(SECOND, () => {})
    vi.advanceTimersByTime(5 * SECOND)
    expect(slow).not.toHaveBeenCalled()
    expect(clockNow(MINUTE)).toBe(1_000_000 + 5 * SECOND)
    expect(clockNow(SECOND)).toBe(clockNow(MINUTE))
    offFast()
    offSlow()
  })

  it('a clock started again reads the time of its start', () => {
    subscribeClock(MINUTE, () => {})()
    vi.advanceTimersByTime(10 * MINUTE)
    const off = subscribeClock(MINUTE, () => {})
    expect(clockNow(MINUTE)).toBe(1_000_000 + 10 * MINUTE)
    off()
  })
})
