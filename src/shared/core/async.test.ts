import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { sleep, withTimeout } from './async'

describe('withTimeout', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())

  it('settles as the promise does when it is in time', async () => {
    await expect(withTimeout(Promise.resolve(3), 1000, 'Capture')).resolves.toBe(3)
    await expect(withTimeout(Promise.reject(new Error('gone')), 1000, 'Capture')).rejects.toThrow('gone')
  })

  it('rejects naming what timed out once the time passed', async () => {
    const late = withTimeout(sleep(5000), 2000, 'Full-page capture')
    const seen = expect(late).rejects.toThrow('Full-page capture timed out after 2s')
    await vi.advanceTimersByTimeAsync(2000)
    await seen
  })
})
