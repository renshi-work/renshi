import { describe, expect, it, vi } from 'vitest'
import { claimSingleInstance } from './single-instance'

describe('the single-instance gate', () => {
  it('lets the first instance go on', () => {
    const exit = vi.fn()
    expect(claimSingleInstance({ mac: false, requestLock: () => true, exit })).toBe(true)
    expect(exit).not.toHaveBeenCalled()
  })

  it('exits a second instance, which goes no further', () => {
    const exit = vi.fn()
    expect(claimSingleInstance({ mac: false, requestLock: () => false, exit })).toBe(false)
    expect(exit).toHaveBeenCalledTimes(1)
  })

  it('never asks for the lock on macOS', () => {
    const requestLock = vi.fn(() => false)
    const exit = vi.fn()
    expect(claimSingleInstance({ mac: true, requestLock, exit })).toBe(true)
    expect(requestLock).not.toHaveBeenCalled()
    expect(exit).not.toHaveBeenCalled()
  })
})
