import { RangeSet, RangeSetBuilder, RangeValue, StateEffect, StateField, type EditorState, type Extension, type Text } from '@codemirror/state'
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
  for (const cursor = odd.iter(); cursor.value; cursor.next()) {
    text += doc.sliceString(from, cursor.from, usual) + cursor.value.eol
    from = cursor.to
  }
  return text + doc.sliceString(from, doc.length, usual)
}

/** The endings of a text that replaces the document from outside. */
export const setLineEndings = StateEffect.define<LineEndings>()
/** Undo brings a deleted line break back: with the ending it had. */
const restoreOdd = StateEffect.define<{ at: number; eol: Eol }[]>({
  map: (breaks, changes) => breaks.map((b) => ({ ...b, at: changes.mapPos(b.at) }))
})

const field = StateField.define<LineEndings>({
  create: () => ({ usual: '\n', odd: RangeSet.empty }),
  update(value, tr) {
    let next = value
    if (tr.docChanged && value.odd.size > 0) next = { ...value, odd: value.odd.map(tr.changes) }
    for (const effect of tr.effects) {
      if (effect.is(setLineEndings)) next = effect.value
      if (effect.is(restoreOdd)) next = { ...next, odd: next.odd.update({ add: effect.value.map((b) => new OddBreak(b.eol).range(b.at, b.at + 1)), sort: true }) }
    }
    return next
  }
})

const undoable = invertedEffects.of((tr) => {
  const { odd } = tr.startState.field(field)
  if (!tr.docChanged || odd.size === 0) return []
  const deleted: { at: number; eol: Eol }[] = []
  tr.changes.iterChangedRanges((from, to) => {
    odd.between(from, to, (at, end, value) => void (at >= from && end <= to && deleted.push({ at, eol: value.eol })))
  })
  return deleted.length > 0 ? [restoreOdd.of(deleted)] : []
})

/** The line endings alone, with no text to read them from: for a state that has them. */
export const lineEndingsField: Extension = field

/** Keeps the line endings of `text`, the document's first text. */
export const lineEndings = (text: string): Extension => [field.init(() => readLineEndings(text)), undoable]

/** The document as text, with its line endings. */
export const documentText = (state: EditorState): string => writeText(state.doc, state.field(field))
