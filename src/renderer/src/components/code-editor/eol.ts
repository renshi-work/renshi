import { RangeSet, RangeSetBuilder, RangeValue, StateEffect, StateField, type ChangeSet, type EditorState, type Extension, type Text } from '@codemirror/state'
import { invertedEffects } from '@codemirror/commands'

/*
 * Line endings. CodeMirror's document has lines, not their endings, so a file's are kept beside it: the one most lines
 * use, and the line breaks that differ in a file that mixes them. A text goes in and comes out with the same endings;
 * a line break the user adds gets the file's own.
 */

type Eol = '\n' | '\r\n' | '\r'

/** A line break that is not the file's usual one; it sits on the break's character and goes with it. */
class OddBreak extends RangeValue {
  constructor(readonly eol: Eol) {
    super()
  }
  override eq(other: OddBreak) {
    return other.eol === this.eol
  }
}
// Text typed on either side stays outside, and a deleted break leaves nothing behind.
OddBreak.prototype.startSide = 1
OddBreak.prototype.endSide = -1

export interface LineEndings {
  usual: Eol
  odd: RangeSet<OddBreak>
}

/** The line endings of a text, at their positions in CodeMirror's document (every break one character). */
export function readLineEndings(text: string): LineEndings {
  if (!text.includes('\r')) return { usual: '\n', odd: RangeSet.empty }
  const breaks: { at: number; eol: Eol }[] = []
  const count: Record<Eol, number> = { '\n': 0, '\r\n': 0, '\r': 0 }
  let longer = 0
  for (const match of text.matchAll(/\r\n?|\n/g)) {
    const eol = match[0] as Eol
    breaks.push({ at: match.index - longer, eol })
    count[eol]++
    longer += eol.length - 1
  }
  const usual = (['\r\n', '\n', '\r'] as const).reduce((best, eol) => (count[eol] > count[best] ? eol : best))
  const odd = new RangeSetBuilder<OddBreak>()
  for (const { at, eol } of breaks) if (eol !== usual) odd.add(at, at + 1, new OddBreak(eol))
  return { usual, odd: odd.finish() }
}

/** The text with its line endings, as it goes to disk. */
export function writeText(doc: Text, { usual, odd }: LineEndings): string {
  if (odd.size === 0) return doc.sliceString(0, doc.length, usual)
  let text = ''
  let from = 0
  const add = (piece: string) => {
    // Old Mac breaks right before a "\n" would read as one break with it.
    if (piece.startsWith('\n') && text.endsWith('\r')) {
      let end = text.length
      while (text[end - 1] === '\r') end--
      text = text.slice(0, end) + '\n'.repeat(text.length - end)
    }
    text += piece
  }
  for (const cursor = odd.iter(); cursor.value; cursor.next()) {
    add(doc.sliceString(from, cursor.from, usual))
    add(cursor.value.eol)
    from = cursor.to
  }
  add(doc.sliceString(from, doc.length, usual))
  return text
}

/** The endings of a text that replaces the document from outside. */
export const setLineEndings = StateEffect.define<LineEndings>()
interface Odd {
  at: number
  eol: Eol
}

/**
 * Undo brings a deleted line break back: with the ending it had. `at` is its place once it is back. A change from outside
 * is mapped over as if that were its place now (CodeMirror's history does so): near enough, and checked by `restorable`.
 */
const restoreOdd = StateEffect.define<Odd[]>({
  map: (breaks, changes) => breaks.flatMap((b) => (b.at <= changes.length ? [{ ...b, at: changes.mapPos(b.at, 1) }] : []))
})

/** The odd breaks a change takes away: those in what it deletes or replaces, with another line break too. */
function deletedIn(odd: RangeSet<OddBreak>, changes: ChangeSet): Odd[] {
  const deleted: Odd[] = []
  changes.iterChangedRanges((from, to) => {
    odd.between(from, to, (at, end, value) => void (at >= from && end <= to && deleted.push({ at, eol: value.eol })))
  })
  return deleted
}

/** Those that can be put back in `doc`: on a line break, which a change from outside may have taken, and never twice. */
function restorable(breaks: readonly Odd[], odd: RangeSet<OddBreak>, doc: Text): Odd[] {
  const there = new Set<number>()
  for (const cursor = odd.iter(); cursor.value; cursor.next()) there.add(cursor.from)
  return breaks.filter(({ at }) => {
    if (at >= doc.length || there.has(at) || doc.sliceString(at, at + 1) !== '\n') return false
    there.add(at)
    return true
  })
}

const field = StateField.define<LineEndings>({
  create: () => ({ usual: '\n', odd: RangeSet.empty }),
  update(value, tr) {
    let next = value
    if (tr.docChanged && value.odd.size > 0) {
      // Left to `map`, a break typed over would stretch over the new text, and hide it from what is saved.
      const gone = new Set(deletedIn(value.odd, tr.changes).map((b) => b.at))
      next = { ...value, odd: (gone.size ? value.odd.update({ filter: (at) => !gone.has(at) }) : value.odd).map(tr.changes) }
    }
    for (const effect of tr.effects) {
      if (effect.is(setLineEndings)) next = effect.value
      if (effect.is(restoreOdd)) next = { ...next, odd: next.odd.update({ add: restorable(effect.value, next.odd, tr.newDoc).map((b) => new OddBreak(b.eol).range(b.at, b.at + 1)), sort: true }) }
    }
    return next
  }
})

const undoable = invertedEffects.of((tr) => {
  const { odd } = tr.startState.field(field)
  if (!tr.docChanged || odd.size === 0) return []
  const deleted = deletedIn(odd, tr.changes)
  return deleted.length > 0 ? [restoreOdd.of(deleted)] : []
})

/** The line endings alone, with no text to read them from: for a state that has them. */
export const lineEndingsField: Extension = field

/** Keeps the line endings of `text`, the document's first text. */
export const lineEndings = (text: string): Extension => [field.init(() => readLineEndings(text)), undoable]

/** The document as text, with its line endings. */
export const documentText = (state: EditorState): string => writeText(state.doc, state.field(field))
