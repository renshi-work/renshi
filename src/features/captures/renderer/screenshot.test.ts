import { describe, expect, it } from 'vitest'
import type { ScreenshotMark } from '../shared'
import { arrowGeometry, BLUR_RADIUS, blurRadius, clampBox, draftArea, draftMarks, hitTest, mappedMark, markBounds, markHistory, movedMark, numberLabels, PIN_RADIUS, PIN_RING, resized, spanBox, type MarkDrag } from './screenshot'

const box = (id: string, x: number, y: number, w: number, h: number): ScreenshotMark => ({ id, kind: 'box', color: 'red', x, y, w, h })

describe('screenshot geometry', () => {
  it('spans a box from two corners in any order', () => {
    expect(spanBox(30, 40, 10, 5)).toEqual({ x: 10, y: 5, w: 20, h: 35 })
  })

  it('keeps a crop inside the picture, in whole pixels', () => {
    expect(clampBox({ x: -5.4, y: 10.6, w: 120, h: 300 }, 100, 200)).toEqual({ x: 0, y: 11, w: 100, h: 189 })
    expect(clampBox({ x: 150, y: 0, w: 20, h: 20 }, 100, 200)).toEqual({ x: 100, y: 0, w: 0, h: 20 })
  })

  it('moves only the edges a handle holds, flipping past the opposite edge', () => {
    const start = { x: 10, y: 10, w: 40, h: 20 }
    expect(resized(start, 'se', 5, 5)).toEqual({ x: 10, y: 10, w: 45, h: 25 })
    expect(resized(start, 'n', 99, 5)).toEqual({ x: 10, y: 15, w: 40, h: 15 })
    expect(resized(start, 'w', 60, 0)).toEqual({ x: 50, y: 10, w: 20, h: 20 })
  })

  it("puts an arrow's head at its end, never longer than 60% of a short arrow", () => {
    const long = arrowGeometry({ x1: 0, y1: 0, x2: 100, y2: 0 }, 16)
    expect(long.tip).toEqual({ x: 100, y: 0 })
    expect(long.base.x).toBeCloseTo(100 - 16 * 0.8)
    expect(long.left.x).toBeCloseTo(long.right.x)
    expect(long.left.y).toBeCloseTo(-long.right.y)
    const short = arrowGeometry({ x1: 0, y1: 0, x2: 10, y2: 0 }, 16)
    expect(short.base.x).toBeCloseTo(10 - 6 * 0.8)
  })

  it('numbers the number marks by rank, so deleting one renumbers the rest', () => {
    const marks: ScreenshotMark[] = [
      { id: 'a', kind: 'number', color: 'red', x: 0, y: 0 },
      box('b', 0, 0, 10, 10),
      { id: 'c', kind: 'number', color: 'blue', x: 5, y: 5 }
    ]
    expect([...numberLabels(marks)]).toEqual([['a', 1], ['c', 2]])
    expect([...numberLabels(marks.slice(1))]).toEqual([['c', 1]])
  })

  it('picks the topmost mark; an empty box only by its outline', () => {
    const arrow: ScreenshotMark = { id: 'arrow', kind: 'arrow', color: 'red', x1: 0, y1: 50, x2: 100, y2: 50 }
    const highlight: ScreenshotMark = { id: 'hl', kind: 'highlight', color: 'yellow', x: 0, y: 0, w: 40, h: 40 }
    const outline = box('box', 0, 0, 100, 100)
    const marks = [highlight, outline, arrow]
    expect(hitTest(marks, { x: 50, y: 51 }, 1, 'sans', 2)?.id).toBe('arrow')
    expect(hitTest(marks, { x: 1, y: 70 }, 1, 'sans', 2)?.id).toBe('box')
    expect(hitTest(marks, { x: 20, y: 20 }, 1, 'sans', 2)?.id).toBe('hl')
    expect(hitTest(marks, { x: 70, y: 80 }, 1, 'sans', 2)).toBeNull()
  })

  it("bounds a number mark by its pin, scaled by the page's unit", () => {
    const r = (PIN_RADIUS + PIN_RING) * 2
    expect(markBounds({ id: 'n', kind: 'number', color: 'red', x: 50, y: 50 }, 2, 'sans')).toEqual({ x: 50 - r, y: 50 - r, w: 2 * r, h: 2 * r })
  })

  it('moves and maps marks to another picture of the page, scaling lengths', () => {
    const arrow: ScreenshotMark = { id: 'a', kind: 'arrow', color: 'red', x1: 1, y1: 2, x2: 3, y2: 4 }
    expect(movedMark(arrow, 10, 20)).toMatchObject({ x1: 11, y1: 22, x2: 13, y2: 24 })
    const to = ({ x, y }: { x: number; y: number }) => ({ x: x * 2 + 1, y: y * 2 })
    expect(mappedMark(box('b', 5, 5, 10, 20), to, 2)).toMatchObject({ x: 11, y: 10, w: 20, h: 40 })
    expect(mappedMark({ id: 't', kind: 'text', color: 'red', x: 1, y: 1, text: 'Hi', size: 20 }, to, 0.5)).toMatchObject({ x: 3, y: 2, size: 10 })
    expect(mappedMark(arrow, to, 2)).toMatchObject({ x1: 3, y1: 4, x2: 7, y2: 8 })
  })
})

describe('the marks history', () => {
  const a = [box('a', 0, 0, 10, 10)]
  const ab = [...a, box('b', 20, 20, 10, 10)]
  const empty = { marks: [], past: [], future: [] }

  it('undo restores the marks before a commit, and redo replays it', () => {
    const done = markHistory(markHistory(empty, { type: 'commit', marks: a }), { type: 'commit', marks: ab })
    const undone = markHistory(done, { type: 'undo' })
    expect(undone.marks).toEqual(a)
    expect(markHistory(undone, { type: 'undo' }).marks).toEqual([])
    expect(markHistory(undone, { type: 'redo' })).toEqual(done)
  })

  it('a new commit after an undo clears what redo would have replayed', () => {
    const undone = markHistory(markHistory(empty, { type: 'commit', marks: ab }), { type: 'undo' })
    const branched = markHistory(undone, { type: 'commit', marks: a })
    expect(branched.future).toEqual([])
    expect(markHistory(branched, { type: 'redo' })).toBe(branched)
  })

  it('undo with nothing to undo, and redo with nothing to redo, change nothing', () => {
    expect(markHistory(empty, { type: 'undo' })).toBe(empty)
    expect(markHistory(empty, { type: 'redo' })).toBe(empty)
  })

  it('maps every state when the marks move to the other picture', () => {
    const h = markHistory(markHistory(empty, { type: 'commit', marks: a }), { type: 'commit', marks: ab })
    const shifted = markHistory(h, { type: 'map', map: (ms) => ms.map((m) => movedMark(m, 5, 0)) })
    expect(shifted.marks.map((m) => (m as { x: number }).x)).toEqual([5, 25])
    expect(markHistory(shifted, { type: 'undo' }).marks).toEqual([box('a', 5, 0, 10, 10)])
  })
})

describe('the marks while dragging', () => {
  const at = (x0: number, y0: number, x: number, y: number) => ({ x0, y0, x, y })
  const arrow: ScreenshotMark = { id: 'r', kind: 'arrow', color: 'blue', x1: 0, y1: 0, x2: 50, y2: 50 }
  const marks = [box('a', 10, 10, 40, 20), arrow]

  it('a box being drawn is added, spanned from where the drag started', () => {
    const drag: MarkDrag = { kind: 'draw', tool: 'box', ...at(30, 40, 10, 5) }
    expect(draftMarks(marks, drag, 'green').at(-1)).toEqual({ id: 'draft', kind: 'box', color: 'green', x: 10, y: 5, w: 20, h: 35 })
  })

  it('an arrow being drawn goes from where the drag started to the pointer', () => {
    const drag: MarkDrag = { kind: 'draw', tool: 'arrow', ...at(1, 2, 3, 4) }
    expect(draftMarks([], drag, 'red')).toEqual([{ id: 'draft', kind: 'arrow', color: 'red', x1: 1, y1: 2, x2: 3, y2: 4 }])
  })

  it('moves the dragged mark only', () => {
    const shown = draftMarks(marks, { kind: 'move', id: 'a', ...at(0, 0, 5, -5) }, 'red')
    expect(shown).toEqual([box('a', 15, 5, 40, 20), arrow])
  })

  it('a resize past the opposite edge flips the box', () => {
    const shown = draftMarks(marks, { kind: 'resize', id: 'a', handle: 'w', ...at(10, 0, 70, 0) }, 'red')
    expect(shown[0]).toEqual(box('a', 50, 10, 20, 20))
  })

  it("moves only the arrow's end that was grabbed", () => {
    expect(draftMarks(marks, { kind: 'end', id: 'r', end: 1, ...at(0, 0, 10, 20) }, 'red')[1]).toEqual({ ...arrow, x1: 10, y1: 20 })
    expect(draftMarks(marks, { kind: 'end', id: 'r', end: 2, ...at(0, 0, 10, 20) }, 'red')[1]).toEqual({ ...arrow, x2: 60, y2: 70 })
  })

  it('no drag (or one that has not moved yet) shows the marks as they are', () => {
    expect(draftMarks(marks, null, 'red')).toBe(marks)
  })

  it('an area being picked or resized stays inside the picture, in whole pixels', () => {
    expect(draftArea({ kind: 'area', ...at(80.4, 50, 130, -10) }, null, 100, 100)).toEqual({ x: 80, y: 0, w: 20, h: 50 })
    const start = { x: 10, y: 10, w: 40, h: 20 }
    expect(draftArea({ kind: 'area-resize', handle: 'se', start, ...at(0, 0, 200, 0) }, start, 100, 100)).toEqual({ x: 10, y: 10, w: 90, h: 20 })
  })

  it('without an area drag, the area is the one there was', () => {
    const crop = { x: 1, y: 2, w: 3, h: 4 }
    expect(draftArea(null, crop, 100, 100)).toBe(crop)
    expect(draftArea({ kind: 'move', id: 'a', ...at(0, 0, 5, 5) }, crop, 100, 100)).toBe(crop)
  })
})

describe('blurRadius', () => {
  const blur = (w: number, h: number) => ({ id: 'b', kind: 'blur' as const, color: 'red' as const, x: 0, y: 0, w, h })

  it('blurs a small area by the base radius, in picture pixels', () => {
    expect(blurRadius(blur(200, 20), 2)).toBe(BLUR_RADIUS * 2)
  })

  it('blurs a tall area by a quarter of its short side, so big text is hidden too', () => {
    expect(blurRadius(blur(400, 160), 1)).toBe(40)
    expect(blurRadius(blur(120, 600), 1)).toBe(30)
  })
})
