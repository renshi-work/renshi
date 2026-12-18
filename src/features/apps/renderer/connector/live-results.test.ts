import { describe, expect, it, vi } from 'vitest'
import { LIVE_RESULTS, LiveResults } from './live-results'

describe("LiveResults: an app's pages running in a chat", () => {
  it(`runs at most ${LIVE_RESULTS} in a chat, the latest to come near; the others wait`, () => {
    const results = new LiveResults()
    for (const key of ['c1', 'c2', 'c3', 'c4', 'c5']) results.set('chat', key, true)
    expect(['c1', 'c2', 'c3', 'c4', 'c5'].map((key) => results.live('chat', key))).toEqual([false, true, true, true, true])
    expect(results.isNear('chat', 'c1')).toBe(true)
    // Another chat counts its own.
    results.set('other', 'd1', true)
    expect(results.live('other', 'd1')).toBe(true)
  })

  it('"Show" brings a waiting one to the front and the oldest waits; one scrolled away stops', () => {
    const results = new LiveResults(2)
    results.set('chat', 'c1', true)
    results.set('chat', 'c2', true)
    results.set('chat', 'c3', true)
    expect(results.live('chat', 'c1')).toBe(false)
    results.set('chat', 'c1', true)
    expect(['c1', 'c2', 'c3'].map((key) => results.live('chat', key))).toEqual([true, false, true])
    results.set('chat', 'c3', false)
    expect(results.isNear('chat', 'c3')).toBe(false)
    expect(results.live('chat', 'c2')).toBe(true)
  })

  it('tells its listeners at each change', () => {
    const results = new LiveResults()
    const listener = vi.fn()
    const off = results.subscribe(listener)
    const before = results.snapshot()
    results.set('chat', 'c1', true)
    expect(listener).toHaveBeenCalledTimes(1)
    expect(results.snapshot()).not.toBe(before)
    off()
    results.set('chat', 'c1', false)
    expect(listener).toHaveBeenCalledTimes(1)
  })
})
