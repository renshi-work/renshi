import { describe, expect, it, vi } from 'vitest'
import { historyStep, parseFrameOp } from '../shared/frame'
import { relayHistoryButtons } from './history-buttons'

/** A mouse event as the frame's window gets it: `isTrusted` only for the user's own press. */
const press = (type: string, button: number, trusted = true) => {
  const event = new Event(type, { cancelable: true })
  Object.defineProperty(event, 'button', { value: button })
  Object.defineProperty(event, 'isTrusted', { value: trusted })
  return event
}

describe("the mouse's Back / Forward over an app's page", () => {
  it('are buttons 3 and 4, no other', () => {
    expect([0, 1, 2, 3, 4, 5].map(historyStep)).toEqual([null, null, null, -1, 1, null])
  })

  it('tell Renshi a step on release, and keep Chromium from acting on them', () => {
    const win = new EventTarget()
    const port = { tell: vi.fn() }
    relayHistoryButtons(win as never, port)
    const events = [press('mousedown', 3), press('mouseup', 3), press('auxclick', 3), press('mouseup', 4)]
    for (const e of events) win.dispatchEvent(e)
    expect(port.tell.mock.calls).toEqual([
      ['step', { step: -1 }],
      ['step', { step: 1 }]
    ])
    expect(events.every((e) => e.defaultPrevented)).toBe(true)
    expect(parseFrameOp({ op: 'step', step: -1 })).toMatchObject({ ok: true })
  })

  it('leave the other buttons alone, and a press the page made up', () => {
    const win = new EventTarget()
    const port = { tell: vi.fn() }
    relayHistoryButtons(win as never, port)
    const left = press('mouseup', 0)
    const madeUp = press('mouseup', 3, false)
    win.dispatchEvent(left)
    win.dispatchEvent(madeUp)
    expect(port.tell).not.toHaveBeenCalled()
    expect(left.defaultPrevented || madeUp.defaultPrevented).toBe(false)
  })

  it('stop listening once removed', () => {
    const win = new EventTarget()
    const port = { tell: vi.fn() }
    relayHistoryButtons(win as never, port)()
    win.dispatchEvent(press('mouseup', 3))
    expect(port.tell).not.toHaveBeenCalled()
  })
})
