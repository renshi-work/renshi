import { describe, expect, it } from 'vitest'
import { closesOnMove, keepsSelectOpen } from './select-open'

describe('keepsSelectOpen', () => {
  it('drops a close made on the window resize', () => {
    expect(keepsSelectOpen(false, 'resize')).toBe(true)
  })

  it('lets the user close it: a press, a key, the window losing focus, no event', () => {
    for (const type of ['pointerdown', 'pointerup', 'keydown', 'blur', 'click', undefined]) {
      expect(keepsSelectOpen(false, type)).toBe(false)
    }
  })

  it('always lets it open', () => {
    expect(keepsSelectOpen(true, 'resize')).toBe(false)
    expect(keepsSelectOpen(true, 'pointerdown')).toBe(false)
  })
})

describe('closesOnMove', () => {
  const at = { x: 24, y: 24, width: 160, height: 28 }

  it('keeps an item-aligned list open while its trigger stays put (the frame lifted, a sub-pixel jitter)', () => {
    expect(closesOnMove(true, at, { ...at })).toBe(false)
    expect(closesOnMove(true, at, { ...at, x: 24.2, y: 23.7 })).toBe(false)
  })

  it('closes an item-aligned list once its trigger moves, resizes or is gone', () => {
    expect(closesOnMove(true, at, { ...at, x: 280 })).toBe(true)
    expect(closesOnMove(true, at, { ...at, y: 64 })).toBe(true)
    expect(closesOnMove(true, at, { ...at, width: 120 })).toBe(true)
    expect(closesOnMove(true, at, null)).toBe(true)
  })

  it('never closes a popper list: it follows its trigger', () => {
    expect(closesOnMove(false, at, { ...at, x: 280 })).toBe(false)
    expect(closesOnMove(false, at, null)).toBe(false)
  })
})
