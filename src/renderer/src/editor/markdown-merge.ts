import { diffArrays } from 'diff'

/*
 * Carries an edit over to the text the user wrote. The editor writes markdown its own way; with the same block written
 * by it before the edit (`base`) and after (`edited`), the difference between the two is the edit alone, and is made in
 * `source`. Nothing here knows markdown: the caller checks what a result means before using it (markdown-source.ts).
 */

/** Past this many changed words, a line counts as rewritten. */
const MAX_WORDS = 2000
const MAX_PLACES = 50

interface Change {
  /** The tokens of the old text it replaces, `from` up to `to`. */
  from: number
  to: number
  with: string[]
}

function changesOf(before: string[], after: string[], maxEditLength = Infinity): Change[] | null {
  const parts = diffArrays(before, after, { maxEditLength })
  if (!parts) return null
  const changes: Change[] = []
  let at = 0
  let open: Change | null = null
  for (const part of parts) {
    if (!part.added && !part.removed) {
      at += part.value.length
      open = null
      continue
    }
    if (!open) changes.push((open = { from: at, to: at, with: [] }))
    if (part.added) open.with = open.with.concat(part.value)
    else open.to = at += part.value.length
  }
  return changes
}

const words = (text: string) => text.match(/[\p{L}\p{N}]+|[^\S\n]+|[^]/gu) ?? []
const linesOf = (text: string) => `${text}\n`.match(/.*\n/g) ?? []

/** What a line says, whatever its indentation, marker, escapes and link addresses: the same line in both ways of writing it. */
const lineKey = (line: string) =>
  line
    .replace(/^\s*(?:[-*+]|\d+[.)])\s/, '')
    .replace(/\]\([^()]*\)|\]\[[^[\]]*\]/g, ']')
    .replace(/&(?:amp|lt|gt|quot|nbsp);/g, '')
    .replace(/[^\p{L}\p{N}]+/gu, '')

/** For each line of `base`, its line in `source`, or -1. */
function matchLines(base: string[], source: string[]): number[] {
  const matches = base.map(() => -1)
  let b = 0
  let s = 0
  for (const part of diffArrays(base.map(lineKey), source.map(lineKey))) {
    if (part.added) s += part.value.length
    else if (part.removed) b += part.value.length
    else part.value.forEach(() => (matches[b++] = s++))
  }
  return matches
}

/**
 * Words added or removed after the same word they end with could as well be before it: `a b` made `a c b` adds `c ` or
 * ` c`. `floor`: where the change before ends.
 */
function earlier(change: Change, tokens: string[], floor: number): Change {
  let { from, to } = change
  const added = [...change.with]
  if (from < to && added.length) return change
  while (from > floor && tokens[from - 1] === (added.length ? added[added.length - 1] : tokens[to - 1])) {
    if (added.length) added.unshift(added.pop()!)
    from--
    to--
  }
  return { from, to, with: added }
}

/** Both sets of changes to `base`, or null where both changed the same words. `first`: whose text leads where both only add. */
function mergeWords(base: string, source: string, edited: string, first: 'source' | 'edited'): string | null {
  const old = words(base)
  const theirs = changesOf(old, words(source), MAX_WORDS)
  const mine = changesOf(old, words(edited), MAX_WORDS)?.map((c, i, all) => (first === 'edited' ? earlier(c, old, all[i - 1]?.to ?? 0) : c))
  if (!theirs || !mine) return null
  if (mine.some((m) => theirs.some((t) => m.from < t.to && t.from < m.to))) return null
  const rank = (c: Change, edit: boolean) => (c.from === c.to ? 0 : 2) + (edit === (first === 'edited') ? 0 : 1)
  const all = [...theirs.map((c) => ({ ...c, rank: rank(c, false) })), ...mine.map((c) => ({ ...c, rank: rank(c, true) }))]
  all.sort((a, b) => a.from - b.from || a.rank - b.rank)
  let at = 0
  let out = ''
  for (const change of all) {
    out += old.slice(at, change.from).join('') + change.with.join('')
    at = Math.max(at, change.to)
  }
  return out + old.slice(at).join('')
}

/**
 * One change made wherever `source` has the words it is at: which one is the edited place, the caller can tell (a link's
 * text, not its address).
 */
function mergeAnywhere(base: string, source: string, edited: string): string[] {
  const old = words(base)
  const [change, ...others] = changesOf(old, words(edited), MAX_WORDS) ?? []
  if (!change || others.length) return []
  // Words only added are found by the one before them.
  const from = change.from === change.to ? Math.max(change.from - 1, 0) : change.from
  const sought = old.slice(from, change.to)
  const by = [...old.slice(from, change.from), ...change.with].join('')
  const src = words(source)
  const places = src.flatMap((_, i) => (sought.length && sought.every((word, j) => src[i + j] === word) ? [i] : []))
  return places.slice(0, MAX_PLACES).map((i) => src.slice(0, i).join('') + by + src.slice(i + sought.length).join(''))
}

/**
 * `source` with the edit made in it, best first: the edited words alone, then the edited lines as the editor writes
 * them. Any of them may be wrong.
 */
export function mergeEdit(base: string, source: string, edited: string): string[] {
  const b = linesOf(base)
  const s = linesOf(source)
  const e = linesOf(edited)
  const inSource = matchLines(b, s)

  // The edited lines, widened to lines whose place in `source` is known on both sides.
  const spans: { from: number; to: number; editedFrom: number; editedTo: number }[] = []
  let shift = 0
  for (const change of changesOf(b, e) ?? []) {
    let { from, to } = change
    const start = from + shift
    const end = start + change.with.length
    shift += change.with.length - (to - from)
    while (from > 0 && inSource[from - 1] < 0) from--
    while (to < b.length && inSource[to] < 0) to++
    const span = { from, to, editedFrom: start - (change.from - from), editedTo: end + (to - change.to) }
    const last = spans.at(-1)
    if (last && span.from < last.to) Object.assign(last, { to: Math.max(last.to, span.to), editedTo: Math.max(last.editedTo, span.editedTo) })
    else spans.push(span)
  }

  const write = (segment: (base: string, source: string, edited: string) => string) => {
    let at = 0
    let out = ''
    for (const span of spans) {
      const from = span.from > 0 ? inSource[span.from - 1] + 1 : 0
      const to = span.to < b.length ? inSource[span.to] : s.length
      out += s.slice(at, from).join('')
      out += segment(b.slice(span.from, span.to).join(''), s.slice(from, to).join(''), e.slice(span.editedFrom, span.editedTo).join(''))
      at = to
    }
    return (out + s.slice(at).join('')).slice(0, -1)
  }
  let clash = false
  const byWords = (first: 'source' | 'edited') =>
    write((old, src, now) => {
      const merged = mergeWords(old, src, now, first)
      clash ||= merged === null
      return merged ?? now
    })
  const merged = [byWords('source'), byWords('edited')]
  const anywhere = mergeAnywhere(base, source, edited)
  // Lines written anew where both changed the same words: only if the edit finds no place.
  return [...new Set([...(clash ? [...anywhere, ...merged] : [...merged, ...anywhere]), write((_old, _src, now) => now)])]
}
