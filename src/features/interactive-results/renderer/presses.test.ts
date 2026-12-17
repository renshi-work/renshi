import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { LIMITS } from '../shared'
import { Presses } from './presses'

describe('Presses', () => {
  beforeEach(() => void vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] }))
  afterEach(() => void vi.useRealTimers())
  /** What a request gets, once its wait is over. */
  const taken = async (request: Promise<boolean>) => {
    await vi.advanceTimersByTimeAsync(LIMITS.pressWaitMs)
    return request
  }

  it('allows nothing without a press', async () => {
    expect(await taken(new Presses().take())).toBe(false)
  })

  it('allows one request per press, its release included', async () => {
    const presses = new Presses()
    presses.press(true)
    expect(await presses.take()).toBe(true)
    presses.release()
    expect(await taken(presses.take())).toBe(false)
    presses.press(true)
    presses.release()
    expect(await presses.take()).toBe(true)
    expect(await taken(presses.take())).toBe(false)
  })

  it('lasts a second, counted from the release of a button held', async () => {
    const presses = new Presses()
    presses.press()
    vi.advanceTimersByTime(LIMITS.pressMs + 1)
    expect(await taken(presses.take())).toBe(false)
    presses.press(true)
    vi.advanceTimersByTime(5000)
    presses.release()
    vi.advanceTimersByTime(LIMITS.pressMs)
    expect(await presses.take()).toBe(true)
  })

  it('gives nothing for a button that comes up in the frame but went down elsewhere', async () => {
    const presses = new Presses()
    presses.release()
    expect(await taken(presses.take())).toBe(false)
  })

  it('waits a moment for the word of a press its request outran, and gives it to one of those that wait', async () => {
    const presses = new Presses()
    const asked = [presses.take(), presses.take(), presses.take()]
    vi.advanceTimersByTime(LIMITS.pressWaitMs - 1)
    presses.press(true)
    presses.release()
    expect(await taken(Promise.all(asked) as never)).toEqual([true, false, false])
    expect(await taken(presses.take())).toBe(false)
  })

  it('gives a page asking in a loop one link for one press', async () => {
    const presses = new Presses()
    let opened = 0
    const asks = () => void presses.take().then((yes) => yes && opened++)
    for (let ms = 0; ms < 3000; ms += 10) {
      if (ms === 1000) presses.press(true)
      if (ms === 1080) presses.release()
      asks()
      await vi.advanceTimersByTimeAsync(10)
    }
    expect(opened).toBe(1)
  })
})
