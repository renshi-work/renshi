import { describe, expect, it } from 'vitest'
import { keepsSelectOpen, listShift } from './select-open'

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

describe('listShift (an item-aligned list kept on its trigger)', () => {
  // Opened with the trigger at (24, 24) and the list placed at (20, 18): the list sits 4 px left, 6 px up of it.
  const offset = { x: -4, y: -6 }

  it('needs no shift while the trigger stays put (a normal frame lifted)', () => {
    expect(listShift(offset, { x: 24, y: 24 }, { x: 20, y: 18 })).toEqual({ x: 0, y: 0 })
  })

  it('follows a tall frame lifted: the viewport origin moved by the place’s top, the list was placed before', () => {
    // The place is 300 px down the window: the trigger is now at y 324 in the lifted viewport, the list still at 18.
    expect(listShift(offset, { x: 24, y: 324 }, { x: 20, y: 18 })).toEqual({ x: 0, y: 300 })
  })

  it('follows the trigger when the pane moves, and lets Radix place it again', () => {
    expect(listShift(offset, { x: 264, y: 24 }, { x: 20, y: 18 })).toEqual({ x: 240, y: 0 })
    // Radix placed it again over the moved trigger: no shift left to add.
    expect(listShift(offset, { x: 264, y: 24 }, { x: 260, y: 18 })).toEqual({ x: 0, y: 0 })
  })

  it('closes the list once its trigger is gone', () => {
    expect(listShift(offset, null, { x: 20, y: 18 })).toBeNull()
  })
})
