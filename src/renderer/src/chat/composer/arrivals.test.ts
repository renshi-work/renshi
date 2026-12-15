import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { isArrived, markArrived } from './arrivals'

describe('arrivals', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())

  it('marks an id for 2 seconds', () => {
    markArrived('r1')
    expect(isArrived('r1')).toBe(true)
    vi.advanceTimersByTime(1999)
    expect(isArrived('r1')).toBe(true)
    vi.advanceTimersByTime(1)
    expect(isArrived('r1')).toBe(false)
  })

  it('starts the moment again on a second mark', () => {
    markArrived('r2')
    vi.advanceTimersByTime(1500)
    markArrived('r2')
    vi.advanceTimersByTime(1500)
    expect(isArrived('r2')).toBe(true)
    vi.advanceTimersByTime(500)
    expect(isArrived('r2')).toBe(false)
  })

  it('leaves other ids alone', () => {
    markArrived('r3', 1000)
    markArrived('r4', 3000)
    expect(isArrived('other')).toBe(false)
    vi.advanceTimersByTime(1000)
    expect(isArrived('r3')).toBe(false)
    expect(isArrived('r4')).toBe(true)
    vi.advanceTimersByTime(2000)
    expect(isArrived('r4')).toBe(false)
  })
})
