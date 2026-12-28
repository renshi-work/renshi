import { describe, expect, it } from 'vitest'
import { heldInPlace, keepsSelectOpen, listShift } from './select-open'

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

describe('heldInPlace (the release of the opening press, from the trigger)', () => {
  // Pressed 30 px into the trigger, 14 px down. The lift then moved both the pointer's and the trigger's page y by 340.
  const press = { x: 30, y: 14 }

  it('is the same press within 10 px of where it was on the trigger, whatever the lift did to the page coordinates', () => {
    expect(heldInPlace(press, { x: 30, y: 14 })).toBe(true)
    expect(heldInPlace(press, { x: 33, y: 16 })).toBe(true)
    expect(heldInPlace(press, { x: 40, y: 4 })).toBe(true)
  })

  it('is a drag beyond 10 px', () => {
    expect(heldInPlace(press, { x: 41, y: 14 })).toBe(false)
    expect(heldInPlace(press, { x: 30, y: 74 })).toBe(false)
  })
})

describe('listShift (an item-aligned list kept on its trigger)', () => {
  // Opened with the trigger at (24, 24) and the list placed at (20, 18): the list sits 4 px left, 6 px up of it.
  const offset = { x: -4, y: -6 }
  const size = { width: 160, height: 100 }
  const viewport = { width: 1440, height: 900 }

  it('needs no shift while the trigger stays put (a normal frame lifted)', () => {
    expect(listShift(offset, { x: 24, y: 24 }, { x: 20, y: 18 }, size, viewport)).toEqual({ x: 0, y: 0 })
  })

  it('follows a tall frame lifted: the viewport origin moved by the place’s top, the list was placed before', () => {
    // The place is 300 px down the window: the trigger is now at y 324 in the lifted viewport, the list still at 18.
    expect(listShift(offset, { x: 24, y: 324 }, { x: 20, y: 18 }, size, viewport)).toEqual({ x: 0, y: 300 })
  })

  it('follows the trigger when the pane moves, and lets Radix place it again', () => {
    expect(listShift(offset, { x: 264, y: 24 }, { x: 20, y: 18 }, size, viewport)).toEqual({ x: 240, y: 0 })
    // Radix placed it again over the moved trigger: no shift left to add.
    expect(listShift(offset, { x: 264, y: 24 }, { x: 260, y: 18 }, size, viewport)).toEqual({ x: 0, y: 0 })
  })

  it('stays inside the viewport, 10 px from its edges', () => {
    // The trigger near the bottom: the list would end at 880 + 100; it stops 10 px above the bottom.
    expect(listShift(offset, { x: 24, y: 880 }, { x: 20, y: 18 }, size, viewport)).toEqual({ x: 0, y: 790 - 18 })
    // Past the right edge: 10 px from it.
    expect(listShift(offset, { x: 1400, y: 24 }, { x: 20, y: 18 }, size, viewport)).toEqual({ x: 1270 - 20, y: 0 })
    // Above the top and left of the left edge: 10 px in.
    expect(listShift(offset, { x: -50, y: -50 }, { x: 20, y: 18 }, size, viewport)).toEqual({ x: -10, y: -8 })
  })

  it('closes the list once its trigger is gone', () => {
    expect(listShift(offset, null, { x: 20, y: 18 }, size, viewport)).toBeNull()
  })
})
