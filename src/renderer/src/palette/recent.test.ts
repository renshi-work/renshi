import { describe, expect, it } from 'vitest'
import { withPick } from './recent'

describe('withPick', () => {
  it('puts the pick first, once', () => {
    expect(withPick(['a', 'b', 'c'], 'b')).toEqual(['b', 'a', 'c'])
    expect(withPick([], 'a')).toEqual(['a'])
  })
  it('keeps the last twenty', () => {
    const many = Array.from({ length: 20 }, (_, i) => `${i}`)
    expect(withPick(many, 'new')).toEqual(['new', ...many.slice(0, 19)])
  })
})
