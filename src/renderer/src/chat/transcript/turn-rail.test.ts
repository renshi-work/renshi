import { describe, expect, it } from 'vitest'
import type { TranscriptItem } from '../../../../shared/core/transcript'
import { railTicks, railTurns, railTurnsKeeper, searchTurns, stepTarget, turnOnScreen, type RailTurn } from './turn-rail'

const user = (id: string, text = 'Do it'): TranscriptItem => ({ id, kind: 'user', text, ts: 1 })
const say = (id: string, text = 'ok'): TranscriptItem => ({ id, kind: 'assistant', text, ts: 1 })
const turn = (id: string, text: string): RailTurn => ({ id, text, copied: false })

describe('railTurns: one tick per message the user sent', () => {
  it('lists the user messages only, on one line', () => {
    const turns = railTurns([say('a0'), user('u1', 'Check\nthe   login'), say('a1'), user('u2')])
    expect(turns).toEqual([
      { id: 'u1', text: 'Check the login', copied: false },
      { id: 'u2', text: 'Do it', copied: false }
    ])
  })

  it("marks a branch's copied messages", () => {
    const items = [user('u1'), say('a1'), user('u2')]
    expect(railTurns(items, { from: 'c' as never, fromName: 'x', items: 2 }).map((t) => t.copied)).toEqual([true, false])
  })

  it('keeps the same array while the user messages are unchanged', () => {
    const keep = railTurnsKeeper()
    const u1 = user('u1')
    const first = keep([u1, say('a1')])
    expect(keep([u1, say('a1'), say('a2')])).toBe(first)
    expect(keep([u1, say('a1'), user('u2')])).not.toBe(first)
  })
})

describe('searchTurns', () => {
  const turns = [turn('1', 'Test the Checkout flow'), turn('2', 'Fix the promo code'), turn('3', 'Run checkout on Firefox')]

  it('lists every turn when nothing is typed', () => {
    expect(searchTurns(turns, '  ').map((r) => r.turn.id)).toEqual(['1', '2', '3'])
  })

  it('ignores case and marks the matches', () => {
    const rows = searchTurns(turns, 'CHECKOUT')
    expect(rows.map((r) => r.turn.id)).toEqual(['1', '3'])
    expect(rows[0].marks).toEqual([[9, 17]])
  })

  it('keeps messages holding every word, in any order', () => {
    expect(searchTurns(turns, 'firefox run').map((r) => r.turn.id)).toEqual(['3'])
    expect(searchTurns(turns, 'firefox promo')).toEqual([])
  })

  it('starts a row near a match past the end of the line', () => {
    const long = turn('4', 'Please look at everything on the settings page and then the invoices')
    const [row] = searchTurns([long], 'invoices')
    expect(row.start).toBeGreaterThan(0)
    expect(row.text).toBe('and then the invoices')
    expect(row.text.slice(row.marks[0][0], row.marks[0][1])).toBe('invoices')
  })
})

describe('railTicks', () => {
  it('spaces 12 turns 8 px apart', () => {
    expect(railTicks(12, 400)).toEqual({ pitch: 8, per: 1, ticks: 12 })
  })
  it('closes up to 4 px', () => {
    expect(railTicks(64, 300)).toEqual({ pitch: 4, per: 1, ticks: 64 })
  })
  it('groups turns per tick past that', () => {
    const { pitch, per, ticks } = railTicks(300, 400)
    expect(pitch).toBe(4)
    expect(per).toBe(3)
    expect(ticks * pitch).toBeLessThanOrEqual(400)
  })
})

describe('stepTarget and turnOnScreen', () => {
  const ids = ['a', 'b', 'c']
  it('steps between turns', () => {
    expect(stepTarget(ids, 'b', -1)).toBe('a')
    expect(stepTarget(ids, 'b', 1)).toBe('c')
  })
  it('stops before the first, goes to the end after the last', () => {
    expect(stepTarget(ids, 'a', -1)).toBeNull()
    expect(stepTarget(ids, 'c', 1)).toBe('end')
  })
  it('with no turn on screen, Next goes to the first', () => {
    expect(stepTarget(ids, null, 1)).toBe('a')
    expect(stepTarget(ids, null, -1)).toBeNull()
    expect(stepTarget([], null, 1)).toBeNull()
  })
  it('the turn on screen is the last at the end of the thread', () => {
    expect(turnOnScreen('a', true, ids)).toBe('c')
    expect(turnOnScreen('b', false, ids)).toBe('b')
    expect(turnOnScreen('x', false, ids)).toBeNull()
  })
  it('the turn just gone to stays on screen while it is at the top, even at the end', () => {
    expect(turnOnScreen('b', true, ids, 'b')).toBe('b')
    expect(turnOnScreen('a', true, ids, 'b')).toBe('b')
    expect(turnOnScreen('c', true, ids, 'b')).toBe('c')
    expect(turnOnScreen('b', false, ids, 'a')).toBe('b')
  })
  it('at the end, each Previous goes one turn further back though the thread cannot move', () => {
    const turns = ['a', 'b', 'c', 'd', 'e']
    // The thread is at its end with b at the top: the last turns fit on screen.
    let went: string | null = null
    const visited: string[] = []
    for (let i = 0; i < 4; i++) {
      const target = stepTarget(turns, turnOnScreen('b', true, turns, went), -1)
      if (!target || target === 'end') break
      visited.push(target)
      went = target
    }
    expect(visited).toEqual(['d', 'c', 'b', 'a'])
  })
})
