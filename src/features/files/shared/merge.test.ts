import { describe, expect, it } from 'vitest'
import { lineEnding, mergeEdits, withEndingsOf } from './merge'

const base = 'one\ntwo\nthree\nfour\nfive\n'

describe('mergeEdits', () => {
  it('keeps both sets of edits when an unchanged line lies between them', () => {
    expect(mergeEdits(base, 'ONE\ntwo\nthree\nfour\nfive\n', 'one\ntwo\nthree\nFOUR\nfive\nsix\n')).toBe('ONE\ntwo\nthree\nFOUR\nfive\nsix\n')
    expect(mergeEdits(base, 'two\nthree\nfour\nfive\n', 'one\ntwo\nthree\nnew\nfour\nfive\n')).toBe('two\nthree\nnew\nfour\nfive\n')
  })

  it('is null when the edits overlap, touch, or insert at the same place', () => {
    expect(mergeEdits(base, 'one\nMINE\nthree\nfour\nfive\n', 'one\nTHEIRS\nthree\nfour\nfive\n')).toBeNull()
    expect(mergeEdits(base, 'one\nMINE\nthree\nfour\nfive\n', 'one\ntwo\nTHEIRS\nfour\nfive\n')).toBeNull()
    expect(mergeEdits(base, 'one\ntwo\nmine\nthree\nfour\nfive\n', 'one\ntwo\ntheirs\nthree\nfour\nfive\n')).toBeNull()
    expect(mergeEdits(base, 'one\nfive\n', 'one\ntwo\nTHREE\nfour\nfive\n')).toBeNull()
    expect(mergeEdits('', 'mine', 'theirs')).toBeNull()
  })

  it('takes the same edit once, beside edits only one side made', () => {
    const both = 'ONE\ntwo\nthree\nfour\nfive\n'
    expect(mergeEdits(base, both, both)).toBe(both)
    expect(mergeEdits(base, both, 'ONE\ntwo\nthree\nfour\nFIVE\n')).toBe('ONE\ntwo\nthree\nfour\nFIVE\n')
    expect(mergeEdits(base, 'ONE\ntwo\nthree\nfour\nFIVE\n', both)).toBe('ONE\ntwo\nthree\nfour\nFIVE\n')
    expect(mergeEdits(base, base + 'six\n', base + 'six\n')).toBe(base + 'six\n')
    expect(mergeEdits(base, '', '')).toBe('')
  })

  it('gives the other side when one changed nothing', () => {
    expect(mergeEdits(base, base, 'x')).toBe('x')
    expect(mergeEdits(base, 'x', base)).toBe('x')
    expect(mergeEdits(base, base, base)).toBe(base)
    expect(mergeEdits(base, '', base)).toBe('')
  })

  it('compares lines without their endings, and keeps those on disk', () => {
    const crlf = (text: string) => text.replaceAll('\n', '\r\n')
    expect(mergeEdits(crlf(base), crlf('ONE\ntwo\nthree\nfour\nfive\n'), crlf('one\ntwo\nthree\nfour\nFIVE\n'))).toBe(crlf('ONE\ntwo\nthree\nfour\nFIVE\n'))
    // The editor holds "\n", the file "\r\n"; or the agent changed every line ending.
    expect(mergeEdits(base, 'ONE\nextra\ntwo\nthree\nfour\nfive\n', crlf(base))).toBe(crlf('ONE\nextra\ntwo\nthree\nfour\nfive\n'))
    expect(mergeEdits(crlf(base), crlf('ONE\ntwo\nthree\nfour\nfive\n'), base)).toBe('ONE\ntwo\nthree\nfour\nfive\n')
  })

  it('handles a missing final line break on any side', () => {
    expect(mergeEdits('a\nb\nc', 'A\nb\nc', 'a\nb\nC')).toBe('A\nb\nC')
    // One side adds the final line break, the other edits further up.
    expect(mergeEdits('a\nb\nc', 'A\nb\nc', 'a\nb\nc\n')).toBe('A\nb\nc\n')
    expect(mergeEdits('a\nb\nc', 'a\nb\nc\n', 'A\nb\nc')).toBe('A\nb\nc\n')
    // Or removes it.
    expect(mergeEdits('a\nb\nc\n', 'A\nb\nc\n', 'a\nb\nc')).toBe('A\nb\nc')
    expect(mergeEdits('a\nb\nc\n', 'a\nb\nc', 'A\nb\nc\n')).toBe('A\nb\nc')
    // Both add at the end.
    expect(mergeEdits('a\nb', 'a\nb\nmine', 'a\nb\ntheirs')).toBeNull()
  })

  it('gives both sides\' edits for any edits apart from each other (random ones, against the answer known by construction)', () => {
    let seed = 7
    const random = (n: number) => (seed = (seed * 48271) % 2147483647) % n
    for (let round = 0; round < 300; round++) {
      const lines = Array.from({ length: 5 + random(40) }, (_, i) => `line ${i}`)
      const sides = { mine: [...lines] as (string | null)[], theirs: [...lines] as (string | null)[], both: [...lines] as (string | null)[] }
      // An edit every other line at most: replaced, deleted, or with a line added after it.
      for (let i = random(3); i < lines.length; i += 2 + random(5)) {
        const edit = [`${lines[i]} edited`, null, `${lines[i]}\nadded after ${i}`][random(3)]
        sides[random(2) ? 'mine' : 'theirs'][i] = edit
        sides.both[i] = edit
      }
      const end = random(2) ? '\n' : ''
      // (Deleting the last line is what removes its line break too: kept out of the construction.)
      const text = (side: (string | null)[]) => [...side, 'last'].filter((line) => line !== null).join('\n') + end
      expect(mergeEdits([...lines, 'last'].join('\n') + end, text(sides.mine), text(sides.theirs))).toBe(text(sides.both))
    }
  })

  it('gives up on two texts with nothing in common past a size, quickly', () => {
    const lines = (word: string) => Array.from({ length: 20_000 }, (_, i) => `${word} ${i}`).join('\n')
    const started = performance.now()
    expect(mergeEdits(lines('a'), lines('b'), lines('a') + '\nmore')).toBeNull()
    expect(performance.now() - started).toBeLessThan(5000)
  })
})

describe('withEndingsOf', () => {
  it('puts the file\'s own endings back, line by line when it mixes them', () => {
    expect(withEndingsOf('a\r\nb\r\n', 'a\nB\nc\n')).toBe('a\r\nB\r\nc\r\n')
    expect(withEndingsOf('a\nb\n', 'a\r\nB\r\n')).toBe('a\nB\n')
    expect(withEndingsOf('a\r\nb\nc\r\nd\re\r\n', 'a\nb\nnew\nc\nd\ne\n')).toBe('a\r\nb\nnew\r\nc\r\nd\re\r\n')
  })

  it('takes the fallback for a file of one line', () => {
    expect(withEndingsOf('a', 'a\nb', '\r\n')).toBe('a\r\nb')
    expect(withEndingsOf('', 'a\nb')).toBe('a\nb')
    expect(lineEnding('a')).toBeUndefined()
  })
})
