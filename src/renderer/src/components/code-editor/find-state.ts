import { StateEffect, StateField, type ChangeSpec, type EditorState, type Text, type TransactionSpec } from '@codemirror/state'
import { Decoration, EditorView, type DecorationSet } from '@codemirror/view'
import { isolateHistory } from '@codemirror/commands'
import { FIND_LIMIT, matchBlock, type TextMatch } from '../../../../features/find/renderer'

/*
 * Find in the code editor: the matches of the find widget's pattern, the current one and the find-in-selection range.
 * The rules are features/find's (a line is its block: nothing matches across two); find-target.ts is the widget's side.
 */

interface Match {
  from: number
  to: number
  groups: string[]
}

interface FindState {
  pattern: RegExp | null
  matches: Match[]
  current: number
  capped: boolean
  range: { from: number; to: number } | null
}

interface FindChange {
  /** A new query (null: none), its current match the first at or after `near`. */
  pattern?: RegExp | null
  near?: number
  current?: number
  range?: { from: number; to: number } | null
}

const NOTHING: FindState = { pattern: null, matches: [], current: -1, capped: false, range: null }

export const changeFind = StateEffect.define<FindChange>()

/** Every match in the document, or in the range when there is one. */
export function search(doc: Text, pattern: RegExp, range: FindState['range']): { matches: Match[]; capped: boolean } {
  const found: TextMatch[] = []
  let at = 0
  for (const line of doc.iterLines()) {
    if (range && at > range.to) break
    if (line && (!range || at + line.length >= range.from)) {
      const before = found.length
      matchBlock(line, pattern, FIND_LIMIT + 1, found, at)
      // Outside the range they do not count towards the limit.
      if (range) found.push(...found.splice(before).filter((m) => m.index >= range.from && m.end <= range.to))
    }
    if (found.length > FIND_LIMIT) break
    at += line.length + 1
  }
  return { matches: found.slice(0, FIND_LIMIT).map((m) => ({ from: m.index, to: m.end, groups: m.groups })), capped: found.length > FIND_LIMIT }
}

/** The first match that ends after `pos` (after the last comes the first), or -1. */
const firstFrom = (matches: Match[], pos: number) => (matches.length === 0 ? -1 : Math.max(0, matches.findIndex((m) => m.to > pos)))

export const findField = StateField.define<FindState>({
  create: () => NOTHING,
  update(value, tr) {
    const change = tr.effects.find((e) => e.is(changeFind))?.value as FindChange | undefined
    if (!change && (!tr.docChanged || (!value.pattern && !value.range))) return value
    let { pattern, range } = value
    let near: number | null = null
    if (tr.docChanged) {
      if (range) range = { from: tr.changes.mapPos(range.from, -1), to: tr.changes.mapPos(range.to, 1) }
      const current = value.matches[value.current]
      if (current) near = tr.changes.mapPos(current.from)
      // Undo / redo: the text it brought back becomes the current match.
      if (tr.isUserEvent('undo') || tr.isUserEvent('redo')) {
        let first: number | null = null
        tr.changes.iterChangedRanges((_fromA, _toA, fromB) => (first ??= fromB))
        near = first ?? near
      }
    }
    if (change?.pattern !== undefined) {
      pattern = change.pattern
      near = change.near ?? 0
    }
    if (change?.range !== undefined) {
      range = change.range
      near = range?.from ?? near
    }
    if (change?.near !== undefined) near = change.near
    if (!pattern) return range ? { ...NOTHING, range } : NOTHING
    if (change?.current !== undefined && !tr.docChanged) return { ...value, current: change.current }
    const { matches, capped } = search(tr.newDoc, pattern, range)
    return { pattern, matches, capped, range, current: near !== null ? firstFrom(matches, near) : Math.min(value.current, matches.length - 1) }
  },
  provide: (field) => EditorView.decorations.from(field, draw)
})

// The classes of the TipTap editors' find, styled in theme.ts.
const MATCH = Decoration.mark({ class: 'renshi-find' })
const CURRENT = Decoration.mark({ class: 'renshi-find renshi-find-current' })
const RANGE = Decoration.mark({ class: 'renshi-find-range' })

function draw({ matches, current, range }: FindState): DecorationSet {
  if (matches.length === 0 && !range) return Decoration.none
  const ranges = matches.map((m, i) => (i === current ? CURRENT : MATCH).range(m.from, m.to))
  if (range && range.from < range.to) ranges.push(RANGE.range(range.from, range.to))
  return Decoration.set(ranges, true)
}

/** Replaces the current match, a step of its own to undo; the next one becomes current. */
export function replaceCurrent(state: EditorState, make: (groups: string[]) => string): TransactionSpec | null {
  const { matches, current } = state.field(findField)
  const match = matches[current]
  if (!match || state.readOnly) return null
  const insert = state.toText(make(match.groups))
  return {
    changes: { from: match.from, to: match.to, insert },
    effects: changeFind.of({ near: match.from + insert.length }),
    annotations: isolateHistory.of('full'),
    userEvent: 'input.replace'
  }
}

/** Replaces every match (those counted: `FIND_LIMIT` at most) in one step to undo. */
export function replaceEvery(state: EditorState, make: (groups: string[]) => string): TransactionSpec | null {
  const { matches } = state.field(findField)
  if (matches.length === 0 || state.readOnly) return null
  const changes: ChangeSpec[] = matches.map((m) => ({ from: m.from, to: m.to, insert: state.toText(make(m.groups)) }))
  return { changes, annotations: isolateHistory.of('full'), userEvent: 'input.replace.all' }
}
