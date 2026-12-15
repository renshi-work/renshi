import { lineEdits, type LineEdit } from '../../shared'

/** A line of one side. `by`: who changed it there. */
export interface ComparedLine {
  /** From 1. */
  number: number
  by?: 'mine' | 'theirs'
}

/** A row of the two columns: the same line on both sides, or a line one side has no match for. */
export interface ComparedRow {
  theirs?: ComparedLine
  mine?: ComparedLine
}

/**
 * Two edited texts side by side, lines that match on the same row. A change only one side made is marked with its author
 * on both; where both changed, each side's lines are its own. Null when they are too different from `base` to compare.
 */
export function compareRows(base: string, theirs: string, mine: string): ComparedRow[] | null {
  const theirEdits = lineEdits(base, theirs)
  const myEdits = lineEdits(base, mine)
  if (!theirEdits || !myEdits) return null
  const rows: ComparedRow[] = []
  const count = lineCount(base)
  let [at, theirAt, myAt, i, j] = [0, 0, 0, 0, 0]
  while (at < count || i < theirEdits.length || j < myEdits.length) {
    const start = Math.min(theirEdits[i]?.start ?? Infinity, myEdits[j]?.start ?? Infinity, count)
    for (; at < start; at++) rows.push({ theirs: { number: ++theirAt }, mine: { number: ++myAt } })
    if (i >= theirEdits.length && j >= myEdits.length) continue
    // The next change, with every one of either side that overlaps it.
    let end = start
    const [theirsHere, mineHere]: [LineEdit[], LineEdit[]] = [[], []]
    for (;;) {
      const their = theirEdits[i]
      const my = myEdits[j]
      if (their && their.start <= end) {
        end = Math.max(end, their.end)
        theirsHere.push(their)
        i++
      } else if (my && my.start <= end) {
        end = Math.max(end, my.end)
        mineHere.push(my)
        j++
      } else break
    }
    const length = (edits: LineEdit[]) => end - start + edits.reduce((sum, e) => sum + (e.to - e.from) - (e.end - e.start), 0)
    const [left, right] = [length(theirsHere), length(mineHere)]
    for (let n = 0; n < Math.max(left, right); n++) {
      rows.push({
        ...(n < left && { theirs: { number: ++theirAt, by: theirsHere.length ? 'theirs' : 'mine' } }),
        ...(n < right && { mine: { number: ++myAt, by: mineHere.length ? 'mine' : 'theirs' } })
      })
    }
    at = end
  }
  return rows
}

/** The rows that differ, as runs: a change with every line next to it. */
export function differences(rows: ComparedRow[]): { from: number; to: number }[] {
  const runs: { from: number; to: number }[] = []
  rows.forEach((row, i) => {
    if (!row.theirs?.by && !row.mine?.by && row.theirs && row.mine) return
    const last = runs.at(-1)
    if (last?.to === i) last.to = i + 1
    else runs.push({ from: i, to: i + 1 })
  })
  return runs
}

const lineCount = (text: string) => (text.match(/\r\n|\n|\r/g)?.length ?? 0) + 1
