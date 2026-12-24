import { describe, expect, it } from 'vitest'
import { clipToFrame, dropSlot, endInSight, nearBox, segmentAt } from './table-geometry'

const rows = [
  { start: 0, size: 30 },
  { start: 30, size: 30 },
  { start: 60, size: 30 }
]

describe('table geometry', () => {
  it('finds the row under the pointer', () => {
    expect(segmentAt(rows, 45)).toBe(1)
    expect(segmentAt(rows, 95)).toBe(-1)
  })

  it('drops before the first, between rows and after the last', () => {
    expect(dropSlot(rows, 2, 5)).toEqual({ to: 0, line: 0 })
    expect(dropSlot(rows, 0, 50)).toEqual({ to: 1, line: 60 })
    expect(dropSlot(rows, 0, 89)).toEqual({ to: 2, line: 90 })
    expect(dropSlot(rows, 2, 40)).toEqual({ to: 1, line: 30 })
  })

  it('dropping on its own place is no move', () => {
    expect(dropSlot(rows, 1, 40).to).toBe(1)
    expect(dropSlot(rows, 1, 70).to).toBe(1)
  })

  it('keeps a column grip on the visible part of a wide table', () => {
    const frame = { start: 0, size: 100 }
    expect(clipToFrame({ start: 20, size: 40 }, frame, 24)).toBe(40)
    expect(clipToFrame({ start: 70, size: 100 }, frame, 24)).toBe(85)
    expect(clipToFrame({ start: 90, size: 100 }, frame, 24)).toBeNull()
    expect(clipToFrame({ start: -60, size: 100 }, frame, 24)).toBe(20)
  })

  it('shows the add-column bar only when the table ends in sight', () => {
    expect(endInSight({ start: 0, size: 100 }, { start: 0, size: 100 })).toBe(true)
    expect(endInSight({ start: -50, size: 300 }, { start: 0, size: 100 })).toBe(false)
  })

  it('counts the pointer as on the table up to the margin around it, where its bars are', () => {
    const table = { left: 100, top: 50, right: 400, bottom: 200 }
    expect(nearBox(table, 250, 120, 28)).toBe(true)
    // The add-column bar (right + 4 to + 20) and the add-row bar (bottom + 4 to + 20).
    expect(nearBox(table, 404, 120, 28)).toBe(true)
    expect(nearBox(table, 420, 120, 28)).toBe(true)
    expect(nearBox(table, 250, 220, 28)).toBe(true)
    // The grips half outside its left and top edges.
    expect(nearBox(table, 93, 120, 28)).toBe(true)
    expect(nearBox(table, 250, 43, 28)).toBe(true)
    expect(nearBox(table, 428, 120, 28)).toBe(false)
    expect(nearBox(table, 250, 228, 28)).toBe(false)
    expect(nearBox(table, 72, 120, 28)).toBe(false)
    expect(nearBox(table, 250, 22, 28)).toBe(false)
  })
})
