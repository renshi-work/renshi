import { describe, expect, it, vi } from 'vitest'
import { hideWindow, keepsWindow } from './kept-window'

describe('keepsWindow', () => {
  it('only while a routine waits; off macOS the setting decides', () => {
    expect(keepsWindow({ mac: true, waiting: false, keepRunning: true })).toBe(false)
    expect(keepsWindow({ mac: true, waiting: true, keepRunning: false })).toBe(true)
    expect(keepsWindow({ mac: false, waiting: true, keepRunning: true })).toBe(true)
    expect(keepsWindow({ mac: false, waiting: true, keepRunning: false })).toBe(false)
  })
})

describe('hideWindow', () => {
  const window = (fullScreen: boolean) => {
    let left = () => {}
    const win = { isDestroyed: vi.fn(() => false), isFullScreen: () => fullScreen, setFullScreen: vi.fn(), once: (_: string, listener: () => void) => void (left = listener), hide: vi.fn() }
    return { win, left: () => left() }
  }

  it('hides at once', () => {
    const { win } = window(false)
    const hidden = vi.fn()
    hideWindow(win, hidden)
    expect([win.hide.mock.calls.length, hidden.mock.calls.length]).toEqual([1, 1])
    expect(win.setFullScreen).not.toHaveBeenCalled()
  })

  it('leaves full screen first, unless the window went meanwhile', () => {
    const { win, left } = window(true)
    const hidden = vi.fn()
    hideWindow(win, hidden)
    expect(win.setFullScreen).toHaveBeenCalledWith(false)
    expect(win.hide).not.toHaveBeenCalled()
    expect(hidden).not.toHaveBeenCalled()
    left()
    expect(win.hide).toHaveBeenCalledOnce()
    win.isDestroyed.mockReturnValue(true)
    left()
    expect([win.hide.mock.calls.length, hidden.mock.calls.length]).toEqual([1, 1])
  })
})
