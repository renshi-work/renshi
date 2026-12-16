import { EditorState, type Extension } from '@codemirror/state'
import { redo, undo, undoDepth } from '@codemirror/commands'
import { describe, expect, it } from 'vitest'
import { documentText, lineEndings } from './eol'
import { keptState, resumedState } from './kept'
import { currentMarks, marksState, setMarks } from './marks'
import { outsideChange, undoHistory } from './outside-change'

/** The extensions of one editor: made anew for each. */
const editor = (text: string): Extension => [lineEndings(text), undoHistory, marksState, EditorState.allowMultipleSelections.of(true)]

const run = (state: EditorState, command: typeof undo) => {
  let next = state
  command({ state, dispatch: (tr) => void (next = tr.state) })
  return next
}

/** Typed in an editor, left, and opened again in another. */
function reopened(text: string, type: (state: EditorState) => EditorState) {
  const left = keptState(type(EditorState.create({ doc: text, extensions: editor(text) })))
  return resumedState(left, editor(documentText(left)))
}

describe('an editor opened again on its file', () => {
  const typed = (state: EditorState) => state.update({ changes: { from: 3, insert: '!' }, selection: { anchor: 4 }, userEvent: 'input.type' }).state

  it('has the text, the caret and undo as they were left', () => {
    let state = reopened('one\r\ntwo\n', typed)
    expect(documentText(state)).toBe('one!\r\ntwo\n')
    expect(state.selection.main.head).toBe(4)
    state = run(state, undo)
    expect(documentText(state)).toBe('one\r\ntwo\n')
    expect(documentText(run(state, redo))).toBe('one!\r\ntwo\n')
  })

  it('keeps redo too, and takes new steps', () => {
    let state = reopened('one\n', (s) => run(typed(s), undo))
    expect(undoDepth(state)).toBe(0)
    expect(run(state, redo).doc.toString()).toBe('one!\n')
    state = state.update({ changes: { from: 0, insert: 'x' }, userEvent: 'input.type' }).state
    expect(run(state, undo).doc.toString()).toBe('one\n')
  })

  it('text from outside meanwhile keeps the steps it leaves alone, and drops them where it touches them', () => {
    const apply = (state: EditorState, text: string) => outsideChange(state, text).reduce((s, spec) => s.update(spec).state, state)
    const apart = apply(reopened('one\ntwo\nthree\n', typed), 'one!\ntwo\nthree, changed\n')
    expect(run(apart, undo).doc.toString()).toBe('one\ntwo\nthree, changed\n')
    const same = apply(reopened('one\ntwo\n', typed), 'one\ntwo\n')
    expect(undoDepth(same)).toBe(0)
  })

  it('leaves the rest behind: the marks are given again', () => {
    const state = reopened('one\n', (s) => s.update({ effects: setMarks.of([{ id: 'c', from: 1, to: 1, text: 'one' }]) }).state)
    expect(currentMarks(state)).toEqual([])
  })
})
