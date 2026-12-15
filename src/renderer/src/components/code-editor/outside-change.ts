import { Annotation, Compartment, StateEffect, StateField, Transaction, type EditorState, type Extension, type TransactionSpec } from '@codemirror/state'
import { history } from '@codemirror/commands'
import { readLineEndings, setLineEndings } from './eol'
import { textChanges } from './text-changes'

/*
 * The text replaced from outside: the agent wrote the file, the user reloaded it or took one side of a conflict. Never
 * an undoable step. Undo keeps the user's own steps as long as the new text leaves the places they changed alone;
 * where it does not, running one of them backwards would write text nobody asked for (a deletion the new text already
 * put back would come twice), so undo starts afresh.
 */

const undoSteps = new Compartment()
/** Marks the transaction of a text that came from outside: not the user's, so not reported by `onChange`. */
export const fromOutside = Annotation.define<true>()
const forgetEdits = StateEffect.define<null>()

interface Place {
  from: number
  to: number
}

const touches = (a: Place, b: Place) => a.from <= b.to && a.to >= b.from

/** Where the steps undo holds changed the text. */
const editedPlaces = StateField.define<Place[]>({
  create: () => [],
  update(places, tr) {
    if (tr.effects.some((e) => e.is(forgetEdits))) return []
    if (!tr.docChanged) return places
    const next = places.map((p) => ({ from: tr.changes.mapPos(p.from, -1), to: tr.changes.mapPos(p.to, 1) }))
    if (tr.annotation(Transaction.addToHistory) === false) return next
    tr.changes.iterChangedRanges((_from, _to, from, to) => next.push({ from, to }))
    next.sort((a, b) => a.from - b.from)
    // One place for those that meet: typing a word is one place, not one per letter.
    const merged: Place[] = []
    for (const place of next) {
      const last = merged.at(-1)
      if (last && touches(last, place)) last.to = Math.max(last.to, place.to)
      else merged.push({ ...place })
    }
    return merged
  }
})

/** The undo history, with what `outsideChange` needs to know about it. */
export const undoHistory: Extension = [undoSteps.of(history()), editedPlaces]

/** What makes the document `text` (any line endings). */
export const changesTo = (state: EditorState, text: string) => textChanges(state.doc.toString(), text.replace(/\r\n?/g, '\n'))

/** The transactions that make the document `text` (any line endings), one after the other. */
export function outsideChange(state: EditorState, text: string): TransactionSpec[] {
  const changes = changesTo(state, text)
  const places = state.field(editedPlaces)
  const clash = changes.some((change) => places.some((place) => touches(change, place)))
  const replacement = {
    changes,
    effects: setLineEndings.of(readLineEndings(text)),
    annotations: [fromOutside.of(true), Transaction.addToHistory.of(false)]
  }
  if (!clash) return [replacement]
  // The text last: the view keeps its scroll over the last transaction only.
  return [{ effects: [undoSteps.reconfigure([]), forgetEdits.of(null)] }, { effects: undoSteps.reconfigure(history()) }, replacement]
}
