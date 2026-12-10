import { describe, expect, it } from 'vitest'
import { launcherKeyStep, nextPill, pillKeyMove } from './pill-keys'

describe('nextPill', () => {
  it('moves with the arrows, wrapping around', () => {
    expect(nextPill(1, 'ArrowRight', 3)).toBe(2)
    expect(nextPill(2, 'ArrowRight', 3)).toBe(0)
    expect(nextPill(1, 'ArrowLeft', 3)).toBe(0)
    expect(nextPill(0, 'ArrowLeft', 3)).toBe(2)
  })
  it('Home and End go to the first and last', () => {
    expect(nextPill(1, 'Home', 4)).toBe(0)
    expect(nextPill(1, 'End', 4)).toBe(3)
  })
  it('ignores other keys and empty rows', () => {
    expect(nextPill(1, 'Enter', 3)).toBeNull()
    expect(nextPill(0, 'ArrowUp', 3)).toBeNull()
    expect(nextPill(0, 'ArrowRight', 0)).toBeNull()
  })
})

describe('pillKeyMove', () => {
  it('moves only for a key the pill itself had', () => {
    expect(pillKeyMove({ onPill: true, handled: false }, 0, 'ArrowRight', 3)).toBe(1)
    expect(pillKeyMove({ onPill: true, handled: false }, 2, 'End', 3)).toBe(2)
  })

  it('leaves keys from a pill’s context menu or rename field, or already handled ones, alone', () => {
    expect(pillKeyMove({ onPill: false, handled: false }, 0, 'End', 3)).toBeNull()
    expect(pillKeyMove({ onPill: false, handled: true }, 0, 'ArrowRight', 3)).toBeNull()
    expect(pillKeyMove({ onPill: true, handled: true }, 0, 'Home', 3)).toBeNull()
  })

  it('does nothing with no pill to start from', () => {
    expect(pillKeyMove({ onPill: true, handled: false }, -1, 'ArrowRight', 3)).toBeNull()
  })
})

describe('launcherKeyStep', () => {
  it('steps through the rows on ↑/↓ pressed on a row', () => {
    expect(launcherKeyStep({ onRow: true, handled: false }, 'ArrowDown')).toBe(1)
    expect(launcherKeyStep({ onRow: true, handled: false }, 'ArrowUp')).toBe(-1)
    expect(launcherKeyStep({ onRow: true, handled: false }, 'Enter')).toBe(0)
  })

  it('leaves keys from the New browser menu, or already handled ones, alone', () => {
    expect(launcherKeyStep({ onRow: false, handled: false }, 'ArrowDown')).toBe(0)
    expect(launcherKeyStep({ onRow: false, handled: true }, 'ArrowDown')).toBe(0)
    expect(launcherKeyStep({ onRow: true, handled: true }, 'ArrowUp')).toBe(0)
  })
})
