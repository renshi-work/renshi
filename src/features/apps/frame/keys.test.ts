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

describe('Edit › Undo / Redo sent to a page', () => {
  vi.stubGlobal(
    'KeyboardEvent',
    class extends Event {
      constructor(type: string, { bubbles, cancelable, ...init }: KeyboardEventInit) {
        super(type, { bubbles, cancelable })
        Object.assign(this, init)
      }
    }
  )
  const page = (handler?: (e: KeyboardEvent) => void) => {
    const listeners: Record<string, (message: { action: 'undo' | 'redo' }) => void> = {}
    const port = { tell: vi.fn(), on: vi.fn((type: string, l: (message: { action: 'undo' | 'redo' }) => void) => void (listeners[type] = l)) }
    const body = new EventTarget()
    if (handler) body.addEventListener('keydown', handler as EventListener)
    relayKeys(Object.assign(new EventTarget(), { document: { activeElement: null, body } }) as never, port as never, () => false)
    return { history: listeners.history, port }
  }

  it("is the menu's key for the page's handlers: one that takes it ends it there", () => {
    let pressed: KeyboardEvent | undefined
    const { history, port } = page((e) => {
      pressed = e
      e.preventDefault()
    })
    history({ action: 'undo' })
    expect(pressed?.key).toBe('z')
    expect(port.tell).not.toHaveBeenCalled()
  })

  it("goes back to Renshi, for the focused field's own, when no handler takes it", () => {
    const { history, port } = page()
    history({ action: 'redo' })
    expect(port.tell).toHaveBeenCalledWith('history', { action: 'redo' })
  })
})
