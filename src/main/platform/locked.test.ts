import { describe, expect, it } from 'vitest'
import { retryLocked } from './locked'

const fail = (code: string) => Object.assign(new Error(code), { code })

/** A function failing with `codes` in turn, then returning 'done'. */
function flaky(...codes: string[]) {
  let calls = 0
  return {
    fn: () => {
      const code = codes[calls++]
      if (code) throw fail(code)
      return 'done'
    },
    calls: () => calls
  }
}

describe('retryLocked', () => {
  it('tries again after a lock, waiting longer each time', () => {
    const waits: number[] = []
    const f = flaky('EPERM', 'EACCES', 'EBUSY')
    expect(retryLocked(f.fn, { sleep: (ms) => waits.push(ms) })).toBe('done')
    expect(f.calls()).toBe(4)
    expect(waits).toEqual([50, 100, 200])
  })

  it('throws the last error once the tries are spent', () => {
    const waits: number[] = []
    const f = flaky('EPERM', 'EPERM', 'EPERM')
    expect(() => retryLocked(f.fn, { tries: 3, sleep: (ms) => waits.push(ms) })).toThrow('EPERM')
    expect(f.calls()).toBe(3)
    expect(waits).toEqual([50, 100])
  })

  it('throws any other error at once', () => {
    const waits: number[] = []
    const f = flaky('ENOENT')
    expect(() => retryLocked(f.fn, { sleep: (ms) => waits.push(ms) })).toThrow('ENOENT')
    expect(f.calls()).toBe(1)
    expect(waits).toEqual([])
  })

  it('waits for real without a sleep given', () => {
    const f = flaky('EBUSY')
    const start = Date.now()
    expect(retryLocked(f.fn, { delayMs: 20 })).toBe('done')
    expect(Date.now() - start).toBeGreaterThanOrEqual(15)
  })
})
