import { describe, expect, it } from 'vitest'
import { EditorState, Text } from '@codemirror/state'
import { history, redo, undo } from '@codemirror/commands'
import { documentText, lineEndings, readLineEndings, setLineEndings, writeText } from './eol'
import { outsideChange, undoHistory } from './outside-change'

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

  it('never hides text typed over an odd one', () => {
    let state = open('a\nb\r\nc\nd\n')
    state = state.update({ changes: { from: 3, to: 4, insert: ' pasted ' } }).state
    expect(documentText(state)).toBe('a\nb pasted c\nd\n')
    undo({ state, dispatch: (tr) => (state = tr.state) })
    expect(documentText(state)).toBe('a\nb\r\nc\nd\n')
  })

  it('keeps two breaks apart when one is a lone carriage return', () => {
    const state = open('b\rb\n').update({ changes: { from: 2, to: 3 } }).state
    expect(documentText(state).replace(/\r\n?/g, '\n')).toBe(state.doc.toString())
  })

  it('what is saved is what is shown, after any edits, undo, and changes from outside', () => {
    const random = (seed: number) => () => ((seed = (seed * 48271) % 2147483647) % 1e6) / 1e6
    const text = (r: () => number) => Array.from({ length: Math.floor(r() * 7) }, () => ['', 'a', 'b', 'dd'][Math.floor(r() * 4)] + ['\n', '\r\n', '\r'][Math.floor(r() * 3)]).join('') + (r() < 0.5 ? 'z' : '')
    for (let seed = 1; seed <= 1500; seed++) {
      const r = random(seed)
      const first = text(r)
      const { doc } = EditorState.create({ doc: first })
      let state = EditorState.create({ doc, extensions: [lineEndings(first), undoHistory] })
      const run = (command: typeof undo) => command({ state, dispatch: (tr) => (state = tr.state) })
      let outside = false
      for (let step = 0; step < 6; step++) {
        const kind = r()
        const from = Math.floor(r() * (state.doc.length + 1))
        const to = Math.min(state.doc.length, from + Math.floor(r() * 4))
        if (kind < 0.6) state = state.update({ changes: { from, to, insert: state.toText(['', 'x', '\n', 'x\ny'][Math.floor(r() * 4)]) } }).state
        else if (kind < 0.85) run(kind < 0.75 ? undo : redo)
        else {
          const next = text(r)
          for (const spec of outsideChange(state, next)) state = state.update(spec).state
          expect(documentText(state), `seed ${seed}`).toBe(next)
          outside = true
        }
        expect(documentText(state).replace(/\r\n?/g, '\n'), `seed ${seed}`).toBe(state.doc.toString())
      }
      if (!outside) {
        while (run(undo));
        expect(documentText(state), `seed ${seed}`).toBe(first)
      }
    }
  })

  it('are those of the new text after a change from outside', () => {
    const state = open('a\r\nb').update({ effects: setLineEndings.of(readLineEndings('a\nb')) }).state
    expect(documentText(state)).toBe('a\nb')
  })
})
