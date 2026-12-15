/*
 * The smallest change from one text to another, for a text that was replaced from outside (the agent wrote the file,
 * the user reloaded it): what did not change keeps its place, so the caret, the scroll and the marks do too.
 */

export interface TextChange {
  from: number
  to: number
  insert: string
}

/** Past this many changed lines, what is left between the first and the last difference is replaced as one piece. */
const MAX_EDITS = 1000

/** The changes that turn `before` into `after`, in order, lines first and then the part of them that differs. */
export function textChanges(before: string, after: string): TextChange[] {
  if (before === after) return []
  const a = before.split('\n')
  const b = after.split('\n')
  let start = 0
  while (start < a.length && start < b.length && a[start] === b[start]) start++
  let endA = a.length
  let endB = b.length
  while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) {
    endA--
    endB--
  }
  const hunks = lineHunks(a.slice(start, endA), b.slice(start, endB))
  const atA = lineStarts(a)
  const changes: TextChange[] = []
  for (const hunk of hunks) {
    const fromA = start + hunk.fromA
    const toA = start + hunk.toA
    const old = a.slice(fromA, toA)
    const lines = b.slice(start + hunk.fromB, start + hunk.toB)
    if (old.length === lines.length) {
      // The same number of lines: each with its own change.
      old.forEach((line, i) => line !== lines[i] && changes.push(narrow(atA[fromA + i], line, lines[i])))
    } else if (lines.length === 0) {
      // Whole lines gone, with the break after them, or before them at the end of the text.
      const last = toA === a.length
      changes.push({ from: atA[fromA] - (last && fromA > 0 ? 1 : 0), to: last ? before.length : atA[toA], insert: '' })
    } else if (old.length === 0) {
      const last = fromA === a.length
      changes.push(
        last ? { from: before.length, to: before.length, insert: `\n${lines.join('\n')}` } : { from: atA[fromA], to: atA[fromA], insert: `${lines.join('\n')}\n` }
      )
    } else changes.push(narrow(atA[fromA], old.join('\n'), lines.join('\n')))
  }
  return changes
}

/** Where each line starts. */
function lineStarts(lines: string[]): number[] {
  const starts: number[] = []
  let at = 0
  for (const line of lines) {
    starts.push(at)
    at += line.length + 1
  }
  return starts
}

const highSurrogate = (text: string, at: number) => /[\uD800-\uDBFF]/.test(text.charAt(at))

/** One change without what both texts start and end with, never cutting a character in two. */
function narrow(at: number, old: string, text: string): TextChange {
  const most = Math.min(old.length, text.length)
  let head = 0
  while (head < most && old[head] === text[head]) head++
  if (head > 0 && highSurrogate(old, head - 1)) head--
  let tail = 0
  while (tail < most - head && old[old.length - 1 - tail] === text[text.length - 1 - tail]) tail++
  if (tail > 0 && highSurrogate(old, old.length - tail - 1)) tail--
  return { from: at + head, to: at + old.length - tail, insert: text.slice(head, text.length - tail) }
}

interface Hunk {
  fromA: number
  toA: number
  fromB: number
  toB: number
}

/** The runs of lines that differ: Myers' shortest edit script, one run for everything past `MAX_EDITS`. */
function lineHunks(a: string[], b: string[]): Hunk[] {
  const whole = [{ fromA: 0, toA: a.length, fromB: 0, toB: b.length }]
  if (a.length === 0 || b.length === 0) return a.length + b.length > 0 ? whole : []
  const most = Math.min(a.length + b.length, MAX_EDITS)
  // The furthest line of `a` reached on each diagonal, and every step's copy to walk back through.
  const reached = new Int32Array(2 * most + 3)
  const steps: Int32Array[] = []
  const mid = most + 1
  for (let d = 0; d <= most; d++) {
    steps.push(reached.slice(mid - d - 1, mid + d + 2))
    for (let k = -d; k <= d; k += 2) {
      const down = k === -d || (k !== d && reached[mid + k - 1] < reached[mid + k + 1])
      let x = down ? reached[mid + k + 1] : reached[mid + k - 1] + 1
      while (x < a.length && x - k < b.length && a[x] === b[x - k]) x++
      reached[mid + k] = x
      if (x >= a.length && x - k >= b.length) return walkBack(a, b, steps)
    }
  }
  return whole
}

function walkBack(a: string[], b: string[], steps: Int32Array[]): Hunk[] {
  const hunks: Hunk[] = []
  let x = a.length
  let y = b.length
  for (let d = steps.length - 1; d > 0; d--) {
    const before = steps[d]
    const at = (k: number) => before[k + d + 1]
    const k = x - y
    const down = k === -d || (k !== d && at(k - 1) < at(k + 1))
    const fromX = down ? at(k + 1) : at(k - 1)
    const fromY = fromX - (down ? k + 1 : k - 1)
    const toX = down ? fromX : fromX + 1
    const toY = down ? fromY + 1 : fromY
    const next = hunks[0]
    if (next && next.fromA === toX && next.fromB === toY) {
      next.fromA = fromX
      next.fromB = fromY
    } else hunks.unshift({ fromA: fromX, toA: toX, fromB: fromY, toB: toY })
    x = fromX
    y = fromY
  }
  return hunks
}
