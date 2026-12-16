import { describe, expect, it } from 'vitest'
import { textChanges, type TextChange } from './text-changes'

const apply = (text: string, changes: TextChange[]) => {
  for (const c of [...changes].reverse()) text = text.slice(0, c.from) + c.insert + text.slice(c.to)
  return text
}

describe('textChanges', () => {
  it('finds nothing to change in the same text', () => expect(textChanges('a\nb', 'a\nb')).toEqual([]))

  it('changes only the part of a line that differs', () =>
    expect(textChanges('one\nconst a = 1\nthree', 'one\nconst a = 42\nthree')).toEqual([{ from: 14, to: 15, insert: '42' }]))

  it('leaves what is between two changes alone', () =>
    expect(textChanges('a\nb\nc\nd\ne', 'A\nb\nc\nd\nE')).toEqual([
      { from: 0, to: 1, insert: 'A' },
      { from: 8, to: 9, insert: 'E' }
    ]))

  it('adds and removes whole lines', () => {
    expect(textChanges('a\nb', 'a\nx\nb')).toEqual([{ from: 2, to: 2, insert: 'x\n' }])
    expect(textChanges('a\nx\nb', 'a\nb')).toEqual([{ from: 2, to: 4, insert: '' }])
    expect(textChanges('a', 'a\nb')).toEqual([{ from: 1, to: 1, insert: '\nb' }])
    expect(textChanges('a\nb', 'a')).toEqual([{ from: 1, to: 3, insert: '' }])
  })

  it('never cuts a character in two', () => {
    const [change] = textChanges('x 😀 y', 'x 😃 y')
    expect(change).toEqual({ from: 2, to: 4, insert: '😃' })
  })

  it('always gives the text asked for, in order and without overlap', () => {
    let seed = 7
    const random = (n: number) => (seed = (seed * 1103515245 + 12345) % 2147483648) % n
    for (let round = 0; round < 2000; round++) {
      const text = () => Array.from({ length: random(9) }, () => ['', 'a', 'b', 'ab', 'ba', 'aab'][random(6)]).join('\n')
      const [before, after] = [text(), text()]
      const changes = textChanges(before, after)
      expect(apply(before, changes), JSON.stringify([before, after])).toBe(after)
      changes.forEach((c, i) => expect(i === 0 || c.from >= changes[i - 1].to).toBe(true))
    }
  })

  it('replaces in one piece when almost everything differs', () => {
    const before = Array.from({ length: 4000 }, (_, i) => `old ${i}`).join('\n')
    const after = `${Array.from({ length: 3000 }, (_, i) => `new ${i}`).join('\n')}\nlast`
    const changes = textChanges(before, after)
    expect(changes).toHaveLength(1)
    expect(apply(before, changes)).toBe(after)
  })
})
