import { describe, expect, it } from 'vitest'
import { placeStep } from './side-buttons'

/** A place holding `inside`: `contains` as the DOM's. */
const inside = {}
const place = { contains: (node: unknown) => node === place || node === inside }
const press = (button: number, target: unknown, isTrusted = true) => ({ button, target, currentTarget: place, isTrusted }) as never

describe("the mouse's Back / Forward over an app page's place in Renshi", () => {
  it('are a step over the row, buttons 3 and 4 only', () => {
    expect([placeStep(press(3, inside)), placeStep(press(4, inside)), placeStep(press(0, inside))]).toEqual([-1, 1, null])
  })

  it("leave a press in the row's popover, menu or dialog (a portal) alone, and one the page made up", () => {
    expect(placeStep(press(3, {}))).toBeNull()
    expect(placeStep(press(3, inside, false))).toBeNull()
  })
})
