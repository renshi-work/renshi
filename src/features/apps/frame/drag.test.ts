import { describe, expect, it } from 'vitest'
import { relayDrags } from './drag'

/** The frame's window as `relayDrags` uses it: events on a target, a root element with attributes. */
function fakeFrame() {
  const win = new EventTarget() as EventTarget & { document: unknown }
  const attrs = new Map<string, string>()
  const root = { setAttribute: (k: string, v: string) => attrs.set(k, v), removeAttribute: (k: string) => attrs.delete(k) }
  win.document = { documentElement: root, body: {} }
  const told: string[] = []
  const port = { tell: (op: string) => told.push(op), on: () => () => {} }
  relayDrags(win as never, port as never)
  return { win, attrs, told }
}

const event = (type: string) => {
  const e = new Event(type, { cancelable: true })
  Object.defineProperty(e, 'isTrusted', { value: true })
  Object.defineProperty(e, 'dataTransfer', { value: { types: [], getData: () => '', effectAllowed: 'copy' } })
  return e
}

describe('the item highlight during a drag out of the page', () => {
  it('is off from dragstart to dragend', () => {
    const { win, attrs, told } = fakeFrame()
    win.dispatchEvent(event('dragstart'))
    expect(told).toContain('dragStart')
    expect(attrs.has('data-renshi-dragging')).toBe(true)
    win.dispatchEvent(event('dragend'))
    expect(attrs.has('data-renshi-dragging')).toBe(false)
  })
})
