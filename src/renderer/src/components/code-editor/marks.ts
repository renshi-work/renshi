import { StateEffect, StateField, type ChangeDesc, type EditorState, type Extension, type Text } from '@codemirror/state'
import { invertedEffects } from '@codemirror/commands'

/** A passage marked in the code: a comment's. Lines count from 1. */
export interface CodeMark {
  id: string
  /** Its first and last line. */
  from: number
  to: number
  /** The passage. Where it is not in those lines any more, they are marked whole. */
  text: string
  /** Where the passage starts in its first line, from 0: tells two like it on one line apart. Without it, the first. */
  column?: number
  /** `draft`: being written, no sign in the number column yet. `active`: its comment is open. */
  tone?: 'draft' | 'active'
}

/** A mark at its place in the document; `from` = `to` once its text is deleted (undo brings it back). */
export interface PlacedMark {
  mark: CodeMark
  from: number
  to: number
  /** The places lately reported for it: one of them given back is an echo, not a move. */
  reported: CodeMark[]
}

const ECHOES = 20

const samePlace = (a: CodeMark, b: CodeMark) =>
  a.from === b.from && a.to === b.to && a.text === b.text && (a.column === b.column || a.column === undefined || b.column === undefined)

/** Where a mark goes in the document. */
export function locate(doc: Text, mark: CodeMark): { from: number; to: number } {
  const first = doc.line(Math.min(Math.max(mark.from, 1), doc.lines))
  const last = doc.line(Math.min(Math.max(mark.to, first.number), doc.lines))
  const lines = doc.sliceString(first.from, last.to)
  const text = mark.text.replace(/\r\n?/g, '\n')
  if (text) {
    const at = mark.column !== undefined && lines.startsWith(text, mark.column) ? mark.column : lines.indexOf(text)
    if (at >= 0) return { from: first.from + at, to: first.from + at + text.length }
  }
  return { from: first.from, to: last.to }
}

/** The mark as it is now: its lines, its column and its text. */
function describe(doc: Text, { mark, from, to }: PlacedMark): CodeMark {
  const line = doc.lineAt(from)
  return { ...mark, from: line.number, to: doc.lineAt(to).number, column: from - line.from, text: doc.sliceString(from, to) }
}

export const currentMarks = (state: EditorState): CodeMark[] => state.field(markField).map((placed) => describe(state.doc, placed))

/**
 * The marks given, at their places. One that was there stays where the edits took it, unless it was given another place
 * than before: an owner that saves the moves slowly, or not at all, never throws it back.
 */
export function placeMarks(doc: Text, marks: readonly CodeMark[], before: readonly PlacedMark[]): PlacedMark[] {
  return marks.map((mark) => {
    const was = before.find((p) => p.mark.id === mark.id)
    if (was && [was.mark, ...was.reported].some((place) => samePlace(place, mark))) return { ...was, mark }
    return { mark, ...locate(doc, mark), reported: [] }
  })
}

/** Text typed at either end stays outside. */
const move = (changes: ChangeDesc, from: number, to: number) => {
  const start = changes.mapPos(from, 1)
  return { from: start, to: Math.max(start, changes.mapPos(to, -1)) }
}

export const setMarks = StateEffect.define<readonly CodeMark[]>()
/** Undo puts the marks of the text it brings back where they were. */
const restoreMarks = StateEffect.define<{ id: string; from: number; to: number }[]>({
  map: (places, changes) => places.map((p) => ({ ...p, ...move(changes, p.from, p.to) }))
})

export const markField = StateField.define<readonly PlacedMark[]>({
  create: () => [],
  update(value, tr) {
    let next = value
    if (tr.docChanged && value.length > 0) next = next.map((p) => ({ ...p, ...move(tr.changes, p.from, p.to) }))
    for (const effect of tr.effects) {
      if (effect.is(restoreMarks)) {
        next = next.map((p) => {
          const place = effect.value.find((r) => r.id === p.mark.id)
          return place ? { ...p, from: place.from, to: place.to } : p
        })
      }
      if (effect.is(setMarks)) next = placeMarks(tr.newDoc, effect.value, next)
    }
    if (next === value || !tr.docChanged) return next
    return next.map((p) => {
      const now = describe(tr.newDoc, p)
      return samePlace(now, p.reported.at(-1) ?? p.mark) ? p : { ...p, reported: [...p.reported.slice(1 - ECHOES), now] }
    })
  }
})

const undoable = invertedEffects.of((tr) => {
  const marks = tr.docChanged ? tr.startState.field(markField) : []
  const touched = marks.filter((p) => tr.changes.touchesRange(p.from, p.to))
  return touched.length > 0 ? [restoreMarks.of(touched.map((p) => ({ id: p.mark.id, from: p.from, to: p.to })))] : []
})

export const marksState: Extension = [markField, undoable]
