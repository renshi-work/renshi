import { describe, expect, it } from 'vitest'
import { wheelToScroll } from './wheel-scroll'

describe('wheelToScroll', () => {
  it('turns a vertical wheel into a sideways scroll while the row overflows', () => {
    expect(wheelToScroll(0, 40, true)).toBe(40)
    expect(wheelToScroll(0, -40, true)).toBe(-40)
    expect(wheelToScroll(5, 40, true)).toBe(40)
  })
  it('leaves the event alone when the row fits or the swipe is sideways', () => {
    expect(wheelToScroll(0, 40, false)).toBeNull()
    expect(wheelToScroll(30, 10, true)).toBeNull()
    expect(wheelToScroll(0, 0, true)).toBeNull()
  })
})
