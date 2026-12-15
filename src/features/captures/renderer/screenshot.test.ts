import { describe, expect, it } from 'vitest'
import type { ScreenshotMark } from '../shared'
import { arrowGeometry, COMPACT_WIDTH, escapeAction, NARROW_WIDTH, toolbarFolds, BLUR_RADIUS, blurRadius, clampBox, draftArea, draftMarks, draggedTo, dragMoved, hitTest, mappedMark, markBounds, markHistory, movedMark, numberLabels, penPath, PIN_RADIUS, PIN_RING, resized, resizedPen, simplifyPoints, spanBox, type MarkDrag, type PenMark } from './screenshot'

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

describe('freehand drawings', () => {
  type Pt = [number, number]
  // A circle of radius 50 round (100, 100), ending where it began.
  const circle: Pt[] = Array.from({ length: 33 }, (_, i) => [100 + 50 * Math.cos((i / 32) * 2 * Math.PI), 100 + 50 * Math.sin((i / 32) * 2 * Math.PI)])
  const pen = (points: Pt[]): PenMark => ({ id: 'p', kind: 'pen', color: 'red', points })

  it('is picked by its line, not inside a circle, so what it rings stays clickable', () => {
    const marks: ScreenshotMark[] = [{ id: 'under', kind: 'highlight', color: 'red', x: 90, y: 90, w: 20, h: 20 }, pen(circle)]
    expect(hitTest(marks, { x: 152, y: 100 }, 1, 'sans', 6)?.id).toBe('p')
    expect(hitTest(marks, { x: 100, y: 100 }, 1, 'sans', 6)?.id).toBe('under')
    expect(hitTest(marks, { x: 125, y: 100 }, 1, 'sans', 6)).toBeNull()
  })

  it('spans the box of its points, moves and carries all of them', () => {
    const m = pen([[10, 20], [30, 5], [50, 40]])
    expect(markBounds(m, 1, 'sans')).toEqual({ x: 10, y: 5, w: 40, h: 35 })
    expect(movedMark(m, 5, -5)).toEqual(pen([[15, 15], [35, 0], [55, 35]]))
    expect(mappedMark(m, (p) => ({ x: p.x * 2, y: p.y + 100 }), 2)).toEqual(pen([[20, 120], [60, 105], [100, 140]]))
  })

  it('scales its points with a handle, flips past the opposite edge, and leaves a straight stroke straight', () => {
    const m = pen([[0, 0], [10, 20], [20, 10]])
    expect(resizedPen(m, 'se', 20, 20).points).toEqual([[0, 0], [20, 40], [40, 20]])
    expect(resizedPen(m, 'w', 30, 0).points).toEqual([[30, 0], [25, 20], [20, 10]])
    const flat = pen([[0, 5], [10, 5], [20, 5]])
    expect(resizedPen(flat, 'se', 20, 30).points).toEqual([[0, 5], [20, 5], [40, 5]])
    expect(draftMarks([m], { kind: 'resize', id: 'p', handle: 'se', x0: 0, y0: 0, x: 20, y: 20 }, 'red')).toEqual([resizedPen(m, 'se', 20, 20)])
  })

  it('keeps every point of the drag, and counts how far it ever went, so a closed circle is kept', () => {
    let drag: MarkDrag = { kind: 'pen', points: [circle[0]], x0: circle[0][0], y0: circle[0][1], x: circle[0][0], y: circle[0][1] }
    for (const [x, y] of circle.slice(1)) drag = draggedTo(drag, x, y)
    drag = draggedTo(drag, drag.x, drag.y)
    expect(drag.kind === 'pen' && drag.points.length).toBe(33)
    expect(Math.hypot(drag.x - drag.x0, drag.y - drag.y0)).toBeLessThan(1)
    expect(dragMoved(drag, 4)).toBe(true)
    expect(draftMarks([], drag, 'blue')).toEqual([{ id: 'draft', kind: 'pen', color: 'blue', points: (drag as { points: Pt[] }).points }])
  })

  it('keeps a straight stroke with no height, and drops a click', () => {
    const line: MarkDrag = { kind: 'pen', points: [[0, 10], [30, 10]], x0: 0, y0: 10, x: 30, y: 10 }
    expect(dragMoved(line, 4)).toBe(true)
    const click: MarkDrag = { kind: 'pen', points: [[0, 10], [1, 11]], x0: 0, y0: 10, x: 1, y: 11 }
    expect(dragMoved(click, 4)).toBe(false)
  })

  it('simplifies a stroke to fewer points that stay on its path', () => {
    const wobbly: Pt[] = Array.from({ length: 101 }, (_, i) => [i, i % 2 ? 0.3 : 0])
    expect(simplifyPoints(wobbly, 1)).toEqual([[0, 0], [100, 0]])
    const corner: Pt[] = [[0, 0], [5, 0], [10, 0], [10, 5], [10, 10]]
    expect(simplifyPoints(corner, 1)).toEqual([[0, 0], [10, 0], [10, 10]])
    const simple = simplifyPoints(circle, 1)
    expect(simple.length).toBeLessThan(circle.length)
    expect(simple[0]).toEqual(circle[0])
    expect(simple[simple.length - 1]).toEqual(circle[circle.length - 1])
  })

  it('draws a straight line through two points and curves through the midpoints of more', () => {
    expect(penPath([[0, 0], [10, 5]])).toBe('M0 0L10 5')
    expect(penPath([[0, 0], [10, 0], [10, 10]])).toBe('M0 0Q10 0 10 5L10 10')
  })
})

describe('the toolbar folding', () => {
  it('folds the colours and the scope under the compact width, and the tools under the narrow one', () => {
    expect(toolbarFolds(1200)).toEqual({ colours: false, scope: false, tools: false })
    expect(toolbarFolds(COMPACT_WIDTH - 1)).toEqual({ colours: true, scope: true, tools: false })
    // The browser beside the chat on a 1440 px window keeps its tools in view.
    expect(toolbarFolds(733)).toEqual({ colours: true, scope: true, tools: false })
    expect(toolbarFolds(NARROW_WIDTH - 1)).toEqual({ colours: true, scope: true, tools: true })
    expect(toolbarFolds(492).tools).toBe(true)
  })

  it('folds nothing before the editor is measured', () => {
    expect(toolbarFolds(0)).toEqual({ colours: false, scope: false, tools: false })
  })
})

describe('Escape in the editor', () => {
  it('leaves the editor open when a tooltip, menu or popover took it', () => {
    expect(escapeAction({ taken: true, dragging: false, selected: false })).toBe('none')
    expect(escapeAction({ taken: true, dragging: true, selected: true })).toBe('none')
  })

  it('drops the drag, then the selection, then closes', () => {
    expect(escapeAction({ taken: false, dragging: true, selected: true })).toBe('drop-drag')
    expect(escapeAction({ taken: false, dragging: false, selected: true })).toBe('deselect')
    expect(escapeAction({ taken: false, dragging: false, selected: false })).toBe('close')
  })
})
