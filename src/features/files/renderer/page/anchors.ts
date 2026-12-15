import type { CommentAnchor } from '../../shared'

/*
 * Where a comment is in a text: found again after edits, in the file's lines or, loosely, between a document and its
 * source. Pure.
 */

export type LineAnchor = Extract<CommentAnchor, { type: 'line' }>

/** Lines count from 1. `text` is the passage, `column` where it starts in its first line. */
export interface Lines {
  from: number
  to: number
  column: number
  text: string
}

const lf = (text: string) => text.replace(/\r\n?/g, '\n')

/** An anchor for text selected in the file: whole lines without a column, as a passage of them is marked with one. */
export function lineAnchor(text: string, { from, to, column, text: selected }: Lines): LineAnchor {
  const whole = lf(text).split('\n').slice(from - 1, to).join('\n')
  const anchor = { type: 'line' as const, line: from, ...(to > from && { end: to }) }
  return selected.trim() === whole.trim() ? { ...anchor, text: whole } : { ...anchor, text: selected, column }
}

/**
 * Where an anchor's lines are now: in place when they still say the same, else the nearest place that does, else null
 * (the text is gone). A blank passage is only looked for in place.
 */
export function findLines(text: string, anchor: LineAnchor): Lines | null {
  const doc = lf(text)
  const passage = lf(anchor.text)
  const starts = [0]
  for (let at = doc.indexOf('\n'); at >= 0; at = doc.indexOf('\n', at + 1)) starts.push(at + 1)
  const lineAt = (offset: number) => {
    let [low, high] = [0, starts.length - 1]
    while (low < high) {
      const middle = (low + high + 1) >> 1
      if (starts[middle] <= offset) low = middle
      else high = middle - 1
    }
    return low
  }
  const placed = (at: number): Lines => {
    const line = lineAt(at)
    return { from: line + 1, to: lineAt(at + passage.length) + 1, column: at - starts[line], text: passage }
  }
  const start = starts[anchor.line - 1]
  if (start !== undefined) {
    const column = anchor.column ?? 0
    if (doc.startsWith(passage, start + column)) return placed(start + column)
    const inLine = doc.indexOf(passage, start)
    if (passage.trim() && inLine >= 0 && lineAt(inLine) === anchor.line - 1) return placed(inLine)
  }
  if (!passage.trim()) return null
  let best: Lines | null = null
  for (let at = doc.indexOf(passage); at >= 0; at = doc.indexOf(passage, at + 1)) {
    const here = placed(at)
    if (!best || Math.abs(here.from - anchor.line) < Math.abs(best.from - anchor.line)) best = here
  }
  return best
}

/** Letters and digits only, with the place of each: what a document and its markdown have in common. */
function words(text: string): { text: string; at: number[] } {
  const at: number[] = []
  let kept = ''
  for (const match of text.matchAll(/[\p{L}\p{N}]/gu)) {
    for (let i = 0; i < match[0].length; i++) at.push(match.index + i)
    kept += match[0]
  }
  return { text: kept, at }
}

/**
 * Where `passage` is in `text` when only its markup differs (a document's "Rules" for the source's "## Rules"): the place
 * nearest `near`, a share of the text from 0 to 1. Null when it is not there, or too short to tell.
 */
export function findLoosely(text: string, passage: string, near = 0): { from: number; to: number } | null {
  const needle = words(passage).text
  if (needle.length < 3) return null
  const hay = words(text)
  let best = -1
  const distance = (at: number) => Math.abs(hay.at[at] / Math.max(1, text.length) - near)
  for (let at = hay.text.indexOf(needle); at >= 0; at = hay.text.indexOf(needle, at + 1)) if (best < 0 || distance(at) < distance(best)) best = at
  return best < 0 ? null : { from: hay.at[best], to: hay.at[best + needle.length - 1] + 1 }
}

/** What a comment points at, in one line: the passage, or "apply-promo.ts:14 · <line>". `name`: the file's. */
export function anchorLabel(anchor: CommentAnchor, name?: string): string {
  switch (anchor.type) {
    case 'text':
      return anchor.quote.replace(/\s+/g, ' ').trim()
    case 'line': {
      const lines = anchor.end && anchor.end > anchor.line ? `${anchor.line}–${anchor.end}` : `${anchor.line}`
      return `${name ? `${name}:` : 'L'}${lines} · ${anchor.text.trim().split('\n')[0]}`
    }
    case 'file':
      return 'Whole file'
  }
}

export function sameAnchor(a: CommentAnchor, b: CommentAnchor): boolean {
  if (a.type === 'text') return b.type === 'text' && a.quote === b.quote && a.prefix === b.prefix && a.suffix === b.suffix
  if (a.type === 'line') return b.type === 'line' && a.line === b.line && (a.end ?? a.line) === (b.end ?? b.line) && a.text === b.text && (a.column ?? 0) === (b.column ?? 0)
  return b.type === 'file'
}
