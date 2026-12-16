import { diffArrays } from 'diff'

/**
 * Line-based merging of two sets of edits to one file, and the line endings a save puts back. Pure: main keeps a
 * file's own endings with it, the interface offers "Keep both" when `mergeEdits` gives a text.
 */

/** Edits further apart than this many lines added and removed are not compared (the work grows with its square). */
const MAX_EDITS = 4000

interface Lines {
  /** Each line without its ending; the last one is "" when the text ends with a line break. */
  text: string[]
  /** Each line's own ending ("\n", "\r\n" or "\r"); the last line has none (""). */
  ends: string[]
}

function splitLines(text: string): Lines {
  const lines: Lines = { text: [], ends: [] }
  let from = 0
  for (const match of text.matchAll(/\r\n|\n|\r/g)) {
    lines.text.push(text.slice(from, match.index))
    lines.ends.push(match[0])
    from = match.index + match[0].length
  }
  lines.text.push(text.slice(from))
  lines.ends.push('')
  return lines
}

/** The text as an editor holds it: every line ends with "\n". */
export const withLf = (text: string) => text.replace(/\r\n?/g, '\n')

/** The line ending most of the text's lines have; undefined for a single line. */
export function lineEnding(text: string): string | undefined {
  return mostOf(splitLines(text).ends)
}

function mostOf(ends: string[]): string | undefined {
  const counts = new Map<string, number>()
  for (const end of ends) if (end) counts.set(end, (counts.get(end) ?? 0) + 1)
  return [...counts].sort((a, b) => b[1] - a[1])[0]?.[0]
}

/** Lines `start` to `end` of the base (from 0, end excluded, equal for an insertion) became lines `from` to `to` of one side. */
export interface LineEdit {
  start: number
  end: number
  from: number
  to: number
}

/** What changed from `base` to `side`, in order, with at least one kept line between two edits; null past `MAX_EDITS`. */
function edits(base: string[], side: string[]): LineEdit[] | null {
  const changes = diffArrays(base, side, { maxEditLength: MAX_EDITS })
  if (!changes) return null
  const found: LineEdit[] = []
  let at = 0
  let sideAt = 0
  let open: LineEdit | undefined
  for (const { added, removed, count } of changes) {
    if (!added && !removed) {
      at += count
      sideAt += count
      open = undefined
      continue
    }
    if (!open) found.push((open = { start: at, end: at, from: sideAt, to: sideAt }))
    if (removed) open.end = at += count
    else open.to = sideAt += count
  }
  return found
}

/** What changed from `base` to `side`, line by line whatever their endings; null when they are too different to compare. */
export const lineEdits = (base: string, side: string): LineEdit[] | null => edits(splitLines(base).text, splitLines(side).text)

/** The lines of a side that stand for base lines `start` to `end`, given its edits in there (one at least). */
function sideRange(inside: LineEdit[], start: number, end: number): [number, number] {
  const first = inside[0]
  const last = inside[inside.length - 1]
  return [first.from - (first.start - start), last.to + (end - last.end)]
}

/**
 * `mine` and `theirs`, both edited from `base`, as one text: each side's edits when at least one unchanged line lies
 * between them, or when both made the same one. Null when they overlap or touch, and when a side is too different from
 * the base to compare. Lines are compared without their endings: the result keeps `theirs` as it is on disk (its
 * endings, and whether its last line has one, unless my edits changed that), and my lines take its usual ending.
 */
export function mergeEdits(base: string, mine: string, theirs: string): string | null {
  const baseText = splitLines(base).text
  const [my, their] = [splitLines(mine), splitLines(theirs)]
  const myEdits = edits(baseText, my.text)
  const theirEdits = edits(baseText, their.text)
  if (!myEdits || !theirEdits) return null

  const ending = mostOf(their.ends) ?? mostOf(my.ends) ?? '\n'
  const merged: Lines = { text: [], ends: [] }
  const takeTheirs = (from: number, to: number) => {
    for (let i = from; i < to; i++) {
      merged.text.push(their.text[i])
      merged.ends.push(their.ends[i] || ending)
    }
  }

  let theirAt = 0
  let i = 0
  let j = 0
  while (i < myEdits.length || j < theirEdits.length) {
    // The next edit, and every edit of either side that overlaps or touches it.
    const start = Math.min(myEdits[i]?.start ?? Infinity, theirEdits[j]?.start ?? Infinity)
    let end = start
    const mineHere: LineEdit[] = []
    const theirsHere: LineEdit[] = []
    for (;;) {
      if (i < myEdits.length && myEdits[i].start <= end) {
        end = Math.max(end, myEdits[i].end)
        mineHere.push(myEdits[i++])
      } else if (j < theirEdits.length && theirEdits[j].start <= end) {
        end = Math.max(end, theirEdits[j].end)
        theirsHere.push(theirEdits[j++])
      } else break
    }
    const before = theirsHere.length ? sideRange(theirsHere, start, end) : undefined
    // Their lines up to here: unchanged ones, so their place follows from their last edit.
    const last = theirEdits[j - 1 - theirsHere.length]
    const theirStart = before ? before[0] : start + (last ? last.to - last.end : 0)
    const theirEnd = before ? before[1] : theirStart + (end - start)
    takeTheirs(theirAt, theirStart)
    if (!mineHere.length) takeTheirs(theirStart, theirEnd)
    else {
      const [from, to] = sideRange(mineHere, start, end)
      const same = theirsHere.length > 0 && to - from === theirEnd - theirStart && my.text.slice(from, to).every((line, n) => line === their.text[theirStart + n])
      if (same) takeTheirs(theirStart, theirEnd)
      else if (theirsHere.length) return null
      else {
        for (let n = from; n < to; n++) {
          merged.text.push(my.text[n])
          merged.ends.push(ending)
        }
      }
    }
    theirAt = theirEnd
  }
  takeTheirs(theirAt, their.text.length)
  if (merged.ends.length) merged.ends[merged.ends.length - 1] = ''
  return merged.text.map((line, n) => line + merged.ends[n]).join('')
}

/**
 * `text` with the line endings of the file it replaces: unchanged lines keep their own (a file may mix them), the others
 * take the file's usual one, `fallback` when it has none (a single line).
 */
export function withEndingsOf(disk: string, text: string, fallback?: string): string {
  const ends = new Set(splitLines(disk).ends)
  ends.delete('')
  const usual = lineEnding(disk) ?? fallback ?? lineEnding(text) ?? '\n'
  const uniform = () => withLf(text).replaceAll('\n', usual)
  return ends.size > 1 ? (mergeEdits(disk, text, disk) ?? uniform()) : uniform()
}
