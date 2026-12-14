import { describe, expect, it, vi } from 'vitest'
import { claimSingleInstance, openLaunch } from './single-instance'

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

describe('the launch order', () => {
  it('moves the earlier folders before it takes the lock, which lives in the folder a move replaces', () => {
    const calls: string[] = []
    const launch = openLaunch({
      moveLegacyFolders: () => {
        calls.push('move')
        return { legacyAppOpen: false }
      },
      claim: () => {
        calls.push('lock')
        return false
      }
    })
    expect(calls).toEqual(['move', 'lock'])
    expect(launch).toEqual({ legacyAppOpen: false, primary: false })
  })
})
