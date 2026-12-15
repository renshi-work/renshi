import { describe, expect, it } from 'vitest'
import { EditorState, type TransactionSpec } from '@codemirror/state'
import { redo, undo, undoDepth } from '@codemirror/commands'
import { documentText, lineEndings } from './eol'
import { outsideChange, undoHistory } from './outside-change'

function editor(text: string) {
  let state = EditorState.create({ doc: text, extensions: [undoHistory, lineEndings(text)] })
  const dispatch = (spec: TransactionSpec) => void (state = state.update(spec).state)
  const run = (command: typeof undo) => command({ state, dispatch: (tr) => void (state = tr.state) })
  return {
    get state() {
      return state
    },
    text: () => documentText(state),
    type: (from: number, insert: string, to = from) => dispatch({ changes: { from, to, insert }, selection: { anchor: from + insert.length }, userEvent: 'input.type' }),
    outside: (next: string) => outsideChange(state, next).forEach(dispatch),
    undo: () => run(undo),
    redo: () => run(redo)
  }
}

describe('a text replaced from outside', () => {
  it('keeps the caret at its text', () => {
    const e = editor('one\ntwo\nthree')
    e.type(7, '!')
    e.outside('zero\none\ntwo!\nthree\nfour')
    expect(e.text()).toBe('zero\none\ntwo!\nthree\nfour')
    expect(e.state.selection.main.head).toBe(13)
  })

  it('is not a step to undo, and leaves the steps made elsewhere', () => {
    const e = editor('one\ntwo\nthree')
    e.outside('ONE\ntwo\nthree')
    expect(e.undo()).toBe(false)
    e.type(13, '!')
    e.outside('1\ntwo\nthree!')
    expect(e.undo()).toBe(true)
    expect(e.text()).toBe('1\ntwo\nthree')
    expect(e.redo()).toBe(true)
    expect(e.text()).toBe('1\ntwo\nthree!')
  })

  it('starts undo afresh when it changes what the user changed', () => {
    const e = editor('foo bar')
    e.type(0, '', 3)
    expect(undoDepth(e.state)).toBe(1)
    // The user's deletion is dropped for the file on disk: undo must not write "foo" a second time.
    e.outside('foo bar')
    expect(e.undo()).toBe(false)
    expect(e.text()).toBe('foo bar')
    e.type(7, '!')
    e.undo()
    expect(e.text()).toBe('foo bar')
  })

  it('takes the line endings of the new text', () => {
    const e = editor('a\r\nb')
    e.outside('a\nb')
    expect(e.text()).toBe('a\nb')
    e.outside('a\r\nb\r\nc')
    expect(e.text()).toBe('a\r\nb\r\nc')
  })
})
