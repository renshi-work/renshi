import { describe, expect, it } from 'vitest'
import { createDictationKeys, type KeyInput } from './keys'

const key = (type: 'keyDown' | 'keyUp', k: string, flags: Partial<KeyInput> = {}): KeyInput => ({
  type,
  key: k,
  isAutoRepeat: false,
  meta: false,
  control: false,
  alt: false,
  shift: false,
  ...flags
})

function setup(mac = true) {
  const sent: unknown[] = []
  let t = 0
  const keys = createDictationKeys({ keys: 'mod+shift+d', mac, send: (c) => sent.push(c), now: () => t })
  return { keys, sent, at: (ms: number) => (t = ms) }
}

describe('createDictationKeys', () => {
  it('sends down once per press and up with how long it was held', () => {
    const { keys, sent, at } = setup()
    expect(keys.input(key('keyDown', 'D', { meta: true, shift: true }))).toBe(true)
    at(120)
    expect(keys.input(key('keyDown', 'D', { meta: true, shift: true, isAutoRepeat: true }))).toBe(true)
    at(450)
    expect(keys.input(key('keyUp', 'd', { meta: true, shift: true }))).toBe(true)
    expect(sent).toEqual([
      { type: 'dictate', press: 'down' },
      { type: 'dictate', press: 'up', heldMs: 450 }
    ])
  })

  it('ends the press when a modifier is let go (macOS sends no key-up for the letter under ⌘), and leaves that key-up to the page', () => {
    const { keys, sent, at } = setup()
    keys.input(key('keyDown', 'D', { meta: true, shift: true }))
    at(800)
    expect(keys.input(key('keyUp', 'Meta', { shift: true }))).toBe(false)
    expect(sent.at(-1)).toEqual({ type: 'dictate', press: 'up', heldMs: 800 })
    // The letter's late key-up is not a second release.
    expect(keys.input(key('keyUp', 'd', { shift: true }))).toBe(false)
    expect(sent).toHaveLength(2)
  })

  it('leaves other keys alone', () => {
    const { keys, sent } = setup()
    expect(keys.input(key('keyDown', 'D', { meta: true }))).toBe(false)
    expect(keys.input(key('keyDown', 'D', { meta: true, shift: true, alt: true }))).toBe(false)
    expect(keys.input(key('keyDown', 'e', { meta: true, shift: true }))).toBe(false)
    expect(keys.input(key('keyUp', 'Shift'))).toBe(false)
    expect(sent).toEqual([])
  })

  it('is Ctrl+Shift+D off macOS', () => {
    const { keys, sent } = setup(false)
    expect(keys.input(key('keyDown', 'D', { meta: true, shift: true }))).toBe(false)
    expect(keys.input(key('keyDown', 'D', { control: true, shift: true }))).toBe(true)
    expect(sent).toEqual([{ type: 'dictate', press: 'down' }])
  })

  it('releases on blur, once', () => {
    const { keys, sent, at } = setup()
    keys.input(key('keyDown', 'D', { meta: true, shift: true }))
    at(50)
    keys.blur()
    keys.blur()
    expect(sent).toEqual([
      { type: 'dictate', press: 'down' },
      { type: 'dictate', press: 'up', heldMs: 50 }
    ])
  })
})
