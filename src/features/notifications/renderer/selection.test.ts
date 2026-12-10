import { describe, expect, it } from 'vitest'
import { extendTo, selectAll, selectOne, step, toEdge, toggleIn } from './selection'

const shown = ['a', 'b', 'c', 'd', 'e']

describe('the Notifications list selection', () => {
  it('⌘A selects the whole list, from the open one', () => {
    expect(selectAll(shown, 'c')).toEqual({ selected: 'c', together: shown, lead: null })
    expect(selectAll(['a'], null)).toEqual(selectOne('a'))
    expect(selectAll([], 'a')).toEqual(selectOne(null))
  })

  it('Shift with a click selects the range from the open one, either way', () => {
    expect(extendTo(shown, 'b', 'd')).toEqual({ selected: 'b', together: ['b', 'c', 'd'], lead: 'd' })
    expect(extendTo(shown, 'd', 'b')).toEqual({ selected: 'd', together: ['b', 'c', 'd'], lead: 'b' })
    // Nothing open (or the open one no longer shown): the click opens that one.
    expect(extendTo(shown, null, 'c')).toEqual(selectOne('c'))
    expect(extendTo(shown, 'gone', 'c')).toEqual(selectOne('c'))
    // A range of one is simply open.
    expect(extendTo(shown, 'c', 'c')).toEqual(selectOne('c'))
  })

  it('⌘ with a click adds one or takes it out; one left is simply open', () => {
    expect(toggleIn(['b'], 'b', 'd')).toEqual({ selected: 'd', together: ['b', 'd'], lead: 'd' })
    expect(toggleIn(['b', 'd', 'e'], 'b', 'd')).toEqual({ selected: 'b', together: ['b', 'e'], lead: 'd' })
    // The range's start taken out: the next one starts it.
    expect(toggleIn(['b', 'd', 'e'], 'b', 'b')).toEqual({ selected: 'd', together: ['d', 'e'], lead: 'b' })
    expect(toggleIn(['b', 'd'], 'b', 'd')).toEqual(selectOne('b'))
  })

  it('Home / End open the first or last one, with Shift the range up to it', () => {
    expect(toEdge(shown, 'c', 'first', false)).toEqual(selectOne('a'))
    expect(toEdge(shown, 'c', 'last', false)).toEqual(selectOne('e'))
    expect(toEdge(shown, 'c', 'last', true)).toEqual({ selected: 'c', together: ['c', 'd', 'e'], lead: 'e' })
    expect(toEdge([], 'c', 'first', false)).toBeUndefined()
  })

  it('the arrows go on from where the last range ended, Shift growing it', () => {
    expect(step(shown, selectOne('b'), 1, false)).toEqual(selectOne('c'))
    expect(step(shown, selectOne('b'), -1, false)).toEqual(selectOne('a'))
    const range = { selected: 'b', together: ['b', 'c', 'd'], lead: 'd' }
    expect(step(shown, range, 1, true)).toEqual({ selected: 'b', together: ['b', 'c', 'd', 'e'], lead: 'e' })
    expect(step(shown, range, 1, false)).toEqual(selectOne('e'))
    // Nothing open: down opens the first one; past either end nothing changes.
    expect(step(shown, selectOne(null), 1, false)).toEqual(selectOne('a'))
    expect(step(shown, selectOne('e'), 1, false)).toBeUndefined()
    expect(step(shown, selectOne('a'), -1, true)).toBeUndefined()
  })
})
