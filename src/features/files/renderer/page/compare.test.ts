import { describe, expect, it } from 'vitest'
import { compareRows, type ComparedLine, type ComparedRow } from './compare'

/** Each row as "theirs | mine", a line as its number and who changed it. */
const shown = (rows: ComparedRow[] | null) => {
  const side = (line?: ComparedLine) => (line ? `${line.number}${line.by ? ` ${line.by}` : ''}` : '-')
  return rows?.map((row) => `${side(row.theirs)} | ${side(row.mine)}`)
}

describe('compareRows', () => {
  it('marks a change one side made on both, with its author', () => {
    expect(shown(compareRows('a\nb\nc\nd\n', 'a\nB\nc\nd\n', 'a\nb\nc\nD\n'))).toEqual(['1 | 1', '2 theirs | 2 theirs', '3 | 3', '4 mine | 4 mine', '5 | 5'])
  })

  it('keeps matching lines on one row across lines added and removed', () => {
    expect(shown(compareRows('a\nb\nc', 'a\nnew\nb\nc', 'a\nb'))).toEqual(['1 | 1', '2 theirs | -', '3 | 2', '4 mine | -'])
  })

  it('gives each side its own lines where both changed', () => {
    expect(shown(compareRows('a\nb\nc', 'a\nB1\nB2\nc', 'a\nmine\nc'))).toEqual(['1 | 1', '2 theirs | 2 mine', '3 theirs | -', '4 | 3'])
  })

  it('counts every line of both texts once', () => {
    const base = 'a\nb\nc\nd\ne\n'
    const [theirs, mine] = ['x\na\nc\nd\nE\n', 'a\nB\nc\ne\nf\n']
    const rows = compareRows(base, theirs, mine)!
    expect(rows.flatMap((r) => r.theirs?.number ?? [])).toEqual([1, 2, 3, 4, 5, 6])
    expect(rows.flatMap((r) => r.mine?.number ?? [])).toEqual([1, 2, 3, 4, 5, 6])
  })
})
