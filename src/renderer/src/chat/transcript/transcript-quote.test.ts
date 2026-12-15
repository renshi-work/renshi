import { describe, expect, it } from 'vitest'
import { caretRect } from './transcript-quote'

const box = (left: number, top: number, width: number, height: number) => ({ left, top, width, height })
const lines = [box(40, 100, 600, 20), box(40, 120, 600, 20), box(40, 140, 250, 20)]

describe('caretRect: where the Reply button goes', () => {
  it('takes the last line\'s right edge when selected downward', () => {
    expect(caretRect(lines, false)).toMatchObject({ left: 290, right: 290, width: 0, top: 140, bottom: 160, height: 20 })
  })

  it("takes the first line's left edge when selected upward", () => {
    expect(caretRect(lines, true)).toMatchObject({ left: 40, right: 40, width: 0, top: 100, bottom: 120, height: 20 })
  })

  it('skips empty boxes (a line break selected past the end)', () => {
    expect(caretRect([box(0, 80, 0, 20), ...lines, box(40, 160, 0, 20)], false)).toMatchObject({ left: 290, top: 140 })
    expect(caretRect([box(0, 80, 0, 20), ...lines], true)).toMatchObject({ left: 40, top: 100 })
  })

  it('is null with no line', () => {
    expect(caretRect([], false)).toBeNull()
    expect(caretRect([box(10, 10, 0, 0)], true)).toBeNull()
  })
})
