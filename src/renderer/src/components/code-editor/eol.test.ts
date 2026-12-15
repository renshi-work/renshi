import { describe, expect, it } from 'vitest'
import { EditorState, Text } from '@codemirror/state'
import { history, undo } from '@codemirror/commands'
import { documentText, lineEndings, readLineEndings, setLineEndings, writeText } from './eol'

const open = (text: string) => EditorState.create({ doc: text, extensions: [history(), lineEndings(text)] })

describe('line endings', () => {
  it.each(['a\nb\n', 'a\r\nb\r\n', 'a\rb', 'one line', '', 'a\r\nb\nc\r\n', '\n\r\n\r', 'a\r\n\nb\r\r\n'])('come out of %j as they went in', (text) => {
    expect(documentText(open(text))).toBe(text)
    expect(writeText(Text.of(text.split(/\r\n?|\n/)), readLineEndings(text))).toBe(text)
  })

  it("gives a new line the file's own ending", () => {
    const state = open('a\r\nb').update({ changes: { from: 1, insert: '\nnew' } }).state
    expect(documentText(state)).toBe('a\r\nnew\r\nb')
  })

  it('keeps the odd ones at their lines while text moves around them', () => {
    let state = open('a\r\nb\nc\r\nd')
    state = state.update({ changes: [{ from: 0, insert: 'x\n' }, { from: 3, insert: 'B' }] }).state
    expect(documentText(state)).toBe('x\r\na\r\nbB\nc\r\nd')
  })

  it('brings a deleted odd one back with undo', () => {
    let state = open('a\r\nb\nc\r\nd')
    state = state.update({ changes: { from: 3, to: 4 }, userEvent: 'delete' }).state
    expect(documentText(state)).toBe('a\r\nbc\r\nd')
    undo({ state, dispatch: (tr) => (state = tr.state) })
    expect(documentText(state)).toBe('a\r\nb\nc\r\nd')
  })

  it('are those of the new text after a change from outside', () => {
    const state = open('a\r\nb').update({ effects: setLineEndings.of(readLineEndings('a\nb')) }).state
    expect(documentText(state)).toBe('a\nb')
  })
})
