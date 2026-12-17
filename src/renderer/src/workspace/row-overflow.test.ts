import { describe, expect, it } from 'vitest'
import { rowOverflow } from './row-overflow'

/** The All tabs button's width. */
const ROOM = 28
/** The row as the DOM gives it: `content` px of tabs in `width` px of bar, the button (when drawn) taking its room. */
const row = (content: number, width: number, drawn: boolean, scrollLeft = 0) => {
  const clientWidth = Math.min(content, width - (drawn ? ROOM : 0))
  return { scrollLeft, scrollWidth: content, clientWidth }
}
const at = (content: number, width: number, drawn: boolean, scrollLeft = 0) => rowOverflow(row(content, width, drawn, scrollLeft), { drawn, room: ROOM })

describe('rowOverflow', () => {
  it('draws nothing while the tabs fit, to the pixel', () => {
    expect(at(300, 400, false)).toEqual({ overflows: false, before: false, after: false })
    expect(at(400, 400, false).overflows).toBe(false)
    expect(at(401, 400, false).overflows).toBe(false)
  })

  it('fades the sides that have more', () => {
    expect(at(600, 400, false)).toEqual({ overflows: true, before: false, after: true })
    expect(at(600, 400, true, 100)).toEqual({ overflows: true, before: true, after: true })
    expect(at(600, 400, true, 600 - 400 + ROOM)).toEqual({ overflows: true, before: true, after: false })
  })

  it('counts a fraction of a pixel left to scroll as the end', () => {
    expect(at(600, 400, true, 600 - 400 + ROOM - 0.5).after).toBe(false)
    expect(at(600, 400, true, 0.5).before).toBe(false)
  })

  it('never goes back and forth: at every width, the answer holds once the button it asks for is drawn, or gone', () => {
    for (let width = 100; width <= 400; width++) {
      for (const drawn of [false, true]) {
        const once = at(300, width, drawn).overflows
        expect(at(300, width, once).overflows).toBe(once)
      }
    }
  })

  it('gives the button up as soon as the tabs fit without it', () => {
    expect(at(300, 299, true).overflows).toBe(true)
    expect(at(300, 300, true)).toEqual({ overflows: false, before: false, after: false })
  })

  it('with no room sure to come back, keeps the button until the tabs fit beside it', () => {
    const beside = (width: number) => rowOverflow(row(300, width, true), { drawn: true, room: 0 }).overflows
    expect(beside(300)).toBe(true)
    expect(beside(300 + ROOM)).toBe(false)
  })
})
