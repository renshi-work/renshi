import { describe, expect, it, vi } from 'vitest'
import { relayKeys } from './keys'

vi.stubGlobal('Element', class {})

describe("a page's keys to Renshi", () => {
  it('are only the keys the user pressed in it, never one the page dispatched itself', async () => {
    const win = new EventTarget()
    const port = { tell: vi.fn(), on: vi.fn() }
    relayKeys(win as never, port as never, { open: () => false, holdsKeys: () => false })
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
    relayKeys(Object.assign(new EventTarget(), { document: { activeElement: null, body } }) as never, port as never, { open: () => false, holdsKeys: () => false })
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

describe("a page's command keys", () => {
  vi.stubGlobal(
    'KeyboardEvent',
    class extends Event {
      constructor(type: string, { bubbles, cancelable, ...init }: KeyboardEventInit) {
        super(type, { bubbles, cancelable })
        Object.assign(this, init)
      }
    }
  )
  /** An element of the page: a text field, a button, or neither. */
  class Target {
    isContentEditable = false
    constructor(private is: 'field' | 'button' | 'plain' = 'plain') {}
    closest(selector: string) {
      return (this.is === 'field' && selector.includes('input')) || (this.is === 'button' && selector.includes('button')) ? this : null
    }
  }
  vi.stubGlobal('HTMLElement', Target)
  vi.stubGlobal('Element', Target)

  const setup = ({ holdsKeys = false } = {}) => {
    const listeners: Record<string, (e: unknown) => void> = {}
    const down: Record<string, (message: never) => void> = {}
    const port = { tell: vi.fn(), on: vi.fn((type: string, l: (message: never) => void) => void (down[type] = l)) }
    const body = new EventTarget()
    const win = { addEventListener: (type: string, l: (e: unknown) => void) => void (listeners[type] = l), document: { activeElement: null, body } }
    const commands = { press: vi.fn((e: { key: string }) => e.key === 'e') }
    relayKeys(win as never, port as never, { open: () => holdsKeys, holdsKeys: () => holdsKeys }, commands as never)
    /** A key the user pressed in the page, on `target`. */
    const type = (key: string, target = new Target(), prevented = false) => {
      const e = { key, code: '', altKey: false, ctrlKey: false, metaKey: false, shiftKey: false, repeat: false, isTrusted: true, isComposing: false, target, defaultPrevented: prevented, preventDefault: vi.fn() }
      listeners.keydown(e)
      return e
    }
    /** A key Renshi relays down (pressed on Renshi, not in a field). */
    const relayed = (key: string, prevented = false) => down.key({ type: 'key', key, code: '', altKey: false, ctrlKey: false, metaKey: false, shiftKey: false, repeat: false, prevented } as never)
    return { type, relayed, port, commands, body }
  }
  const settle = () => new Promise((resolve) => setTimeout(resolve, 5))

  it('run on the page and are taken: prevented, never relayed up to Renshi', async () => {
    const { type, port, commands } = setup()
    const e = type('e')
    await settle()
    expect(commands.press).toHaveBeenCalledOnce()
    expect(e.preventDefault).toHaveBeenCalled()
    expect(port.tell).not.toHaveBeenCalled()
    // A key no command has goes up as before.
    type('x')
    await settle()
    expect(port.tell).toHaveBeenCalledWith('key', expect.objectContaining({ key: 'x' }))
  })

  it('do nothing typed in a field, on a button for Enter, or once the page took the key', async () => {
    const { type, port, commands } = setup()
    type('e', new Target('field'))
    type('Enter', new Target('button'))
    type('e', new Target(), true)
    await settle()
    expect(commands.press).not.toHaveBeenCalled()
    expect(port.tell).toHaveBeenCalledWith('key', expect.objectContaining({ key: 'e', field: true }))
    expect(port.tell).toHaveBeenCalledTimes(2)
  })

  it('wait while a menu or dialog of the page is open', () => {
    const { type, commands } = setup({ holdsKeys: true })
    type('e')
    expect(commands.press).not.toHaveBeenCalled()
  })

  it('run on keys Renshi relays down, after the page’s handlers, unless Renshi or the page took them', () => {
    const { relayed, commands, body } = setup()
    relayed('e')
    expect(commands.press).toHaveBeenCalledOnce()
    relayed('e', true)
    expect(commands.press).toHaveBeenCalledOnce()
    body.addEventListener('keydown', (e) => e.preventDefault())
    relayed('e')
    expect(commands.press).toHaveBeenCalledOnce()
  })
})
