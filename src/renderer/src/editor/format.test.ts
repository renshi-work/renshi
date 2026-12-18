import { describe, expect, it } from 'vitest'
import { FOLDS, foldStep, LAST_FOLD } from './format'

/** The bar's steps measured in the writer: everything, blocks folded, Signature's word gone, marks folded, all folded. */
const WIDTHS = [470, 380, 316, 196, 70]

/** Steps from `start` until the step stays, measuring each as the bar does. */
function settle(room: number, start = 0, foldBelow = 0, needs: (number | undefined)[] = []) {
  let at = start
  for (let n = 0; n < 20; n++) {
    needs[at] = WIDTHS[at]
    const next = foldStep(at, room, needs, foldBelow)
    if (next === at) return at
    at = next
  }
  throw new Error('the bar never settles')
}

describe('the formatting bar’s folds', () => {
  it('folds one group at a time, size and colour last', () => {
    expect(FOLDS.map((f) => f.folded.includes('style' as never))).toEqual([false, false, false, false, true])
    expect(settle(600)).toBe(0)
    expect(settle(400)).toBe(1)
    expect(settle(330)).toBe(2)
    // The narrow inline reply: size and colour still in the row, beside ⋯ and Signature's icon.
    expect(settle(250)).toBe(3)
    expect(settle(120)).toBe(LAST_FOLD)
  })

  it('unfolds again as the room grows, and never goes past what fits', () => {
    const needs: (number | undefined)[] = []
    const narrow = settle(250, 0, 0, needs)
    expect(settle(600, narrow, 0, needs)).toBe(0)
    expect(settle(390, 0, 0, needs)).toBe(1)
  })

  it('folds all at once under `foldBelow`, and finds its step again above it', () => {
    expect(settle(500, 0, 520)).toBe(LAST_FOLD)
    expect(settle(500, LAST_FOLD, 420)).toBe(0)
  })
})
