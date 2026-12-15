import { describe, expect, it } from 'vitest'
import { sanitizeMarks, summarizeMarks } from './write'

describe('screenshot marks from the renderer', () => {
  it('keeps well-formed marks, fixing colours, sizes and missing numbers, and drops the rest', () => {
    const marks = sanitizeMarks([
      { id: 'b', kind: 'box', color: 'purple', x: 1, y: 2, w: -10, h: 5 },
      { id: 'a', kind: 'arrow', color: 'blue', x1: 0, y1: 'x', x2: 3, y2: 4 },
      { id: 't', kind: 'text', color: 'green', x: 0, y: 0, text: '  ', size: 20 },
      { id: 't2', kind: 'text', color: 'green', x: 0, y: 0, text: 'Too small', size: -3 },
      { kind: 'circle' },
      null
    ])
    expect(marks).toEqual([
      { id: 'b', kind: 'box', color: 'red', x: 1, y: 2, w: 10, h: 5 },
      { id: 'a', kind: 'arrow', color: 'blue', x1: 0, y1: 0, x2: 3, y2: 4 },
      { id: 't2', kind: 'text', color: 'green', x: 0, y: 0, text: 'Too small', size: 1 }
    ])
    expect(sanitizeMarks('nope')).toEqual([])
  })

  it('tells the agent how many of each there are and what was written', () => {
    const marks = sanitizeMarks([
      { id: '1', kind: 'number', color: 'red', x: 0, y: 0 },
      { id: '2', kind: 'number', color: 'red', x: 0, y: 0 },
      { id: '3', kind: 'blur', color: 'red', x: 0, y: 0, w: 1, h: 1 },
      { id: '4', kind: 'text', color: 'red', x: 0, y: 0, text: ' Wrong price ', size: 20 }
    ])
    expect(summarizeMarks(marks)).toEqual({ boxes: 0, arrows: 0, blurs: 1, numbers: 2, highlights: 0, pens: 0, texts: ['Wrong price'] })
  })

  it("keeps a pen's points, rounded, and drops a pen with fewer than two good ones", () => {
    const marks = sanitizeMarks([
      { id: 'p', kind: 'pen', color: 'blue', points: [[1.234, 2.25], ['x', 3], [4, Infinity], [5.06, 6], 7] },
      { id: 'one', kind: 'pen', color: 'red', points: [[1, 1], [2, 'y']] },
      { id: 'none', kind: 'pen', color: 'red', points: 'nope' }
    ])
    expect(marks).toEqual([{ id: 'p', kind: 'pen', color: 'blue', points: [[1.2, 2.3], [5.1, 6]] }])
    expect(summarizeMarks(marks).pens).toBe(1)
  })

  it('keeps at most 2000 points of a pen', () => {
    const points = Array.from({ length: 2500 }, (_, i) => [i, i])
    const [pen] = sanitizeMarks([{ id: 'p', kind: 'pen', color: 'red', points }])
    expect(pen.kind === 'pen' && pen.points.length).toBe(2000)
  })
})
