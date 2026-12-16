import { describe, expect, it } from 'vitest'
import { createKeeper } from './kept-views'

describe('what the editors leave', () => {
  it('goes the least used first, past the number kept', () => {
    const keeper = createKeeper(2, 100)
    keeper.set('a', 1, 1)
    keeper.set('b', 2, 1)
    keeper.get('a')
    keeper.set('c', 3, 1)
    expect(['a', 'b', 'c'].map((key) => keeper.get(key))).toEqual([1, undefined, 3])
  })

  it('stays within a size in all, a newer state in place of the older one', () => {
    const keeper = createKeeper(10, 10)
    keeper.set('a', 1, 6)
    keeper.set('a', 2, 4)
    keeper.set('b', 3, 6)
    expect([keeper.get('a'), keeper.get('b')]).toEqual([2, 3])
    keeper.set('c', 4, 5)
    expect([keeper.get('a'), keeper.get('b'), keeper.get('c')]).toEqual([undefined, undefined, 4])
  })

  it('does not keep what is over the limit alone, nor lose the others to it', () => {
    const keeper = createKeeper(10, 10)
    keeper.set('a', 1, 3)
    keeper.set('b', 2, 11)
    expect([keeper.get('a'), keeper.get('b')]).toEqual([1, undefined])
  })
})
