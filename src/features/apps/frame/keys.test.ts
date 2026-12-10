import { describe, expect, it, vi } from 'vitest'
import { relayKeys } from './keys'

vi.stubGlobal('Element', class {})

describe("a page's keys to Renshi", () => {
  it('are only the keys the user pressed in it, never one the page dispatched itself', async () => {
    const win = new EventTarget()
    const port = { tell: vi.fn(), on: vi.fn() }
    relayKeys(win as never, port as never, () => false)
    // A page's own `dispatchEvent(new KeyboardEvent('keydown', { key: 'Backspace' }))`: untrusted.
    win.dispatchEvent(Object.assign(new Event('keydown'), { key: 'Backspace', code: 'Backspace' }))
    await new Promise((resolve) => setTimeout(resolve, 10))
    expect(port.tell).not.toHaveBeenCalled()
  })
})
