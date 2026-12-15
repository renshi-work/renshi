import { describe, expect, it } from 'vitest'
import { EditorState, type TransactionSpec } from '@codemirror/state'
import { history, redo, undo } from '@codemirror/commands'
import { currentMarks, marksState, setMarks, type CodeMark } from './marks'

const DOC = 'one\ntwo two\nthree\nfour'

function editor(marks: CodeMark[], doc = DOC) {
  let state = EditorState.create({ doc, extensions: [history(), marksState] })
  const dispatch = (spec: TransactionSpec) => void (state = state.update(spec).state)
  const give = (next: CodeMark[]) => dispatch({ effects: setMarks.of(next) })
  give(marks)
  return {
    give,
    edit: (from: number, to: number, insert = '') => dispatch({ changes: { from, to, insert }, userEvent: 'input' }),
    undo: () => undo({ state, dispatch: (tr) => void (state = tr.state) }),
    redo: () => redo({ state, dispatch: (tr) => void (state = tr.state) }),
    marks: () => currentMarks(state)
  }
}
const at = (from: number, to: number, text: string, column?: number): CodeMark => ({ id: 'a', from, to, text, ...(column !== undefined && { column }) })

describe('marks', () => {
  it('sit on their passage', () => {
    expect(editor([at(2, 2, 'two')]).marks()).toEqual([at(2, 2, 'two', 0)])
    expect(editor([at(2, 2, 'two', 4)]).marks()).toEqual([at(2, 2, 'two', 4)])
    expect(editor([at(2, 3, 'two\r\nthree')]).marks()).toEqual([at(2, 3, 'two\nthree', 4)])
  })

  it('take their whole lines when the passage is not there, and stay inside the file', () => {
    expect(editor([at(3, 4, 'gone')]).marks()).toEqual([at(3, 4, 'three\nfour', 0)])
    expect(editor([at(9, 12, '')]).marks()).toEqual([at(4, 4, 'four', 0)])
  })

  it('move with the edits', () => {
    const e = editor([at(3, 3, 'three')])
    e.edit(0, 0, 'new\n')
    expect(e.marks()).toEqual([at(4, 4, 'three', 0)])
    e.edit(19, 19, 'RE')
    expect(e.marks()).toEqual([at(4, 4, 'thrREee', 0)])
  })

  it('leave out what is typed at their ends', () => {
    const e = editor([at(3, 3, 'three')])
    e.edit(17, 17, ';')
    e.edit(12, 12, '- ')
    expect(e.marks()).toEqual([at(3, 3, 'three', 2)])
  })

  it('come back with their text', () => {
    const e = editor([at(3, 3, 'three')])
    e.edit(4, 18)
    expect(e.marks()).toEqual([at(2, 2, '', 0)])
    e.undo()
    expect(e.marks()).toEqual([at(3, 3, 'three', 0)])
    e.redo()
    expect(e.marks()).toEqual([at(2, 2, '', 0)])
  })

  it('stay where they are when given again as they were, or as they were reported', () => {
    const first = at(3, 3, 'three')
    const e = editor([first])
    e.edit(0, 0, 'a\n')
    const reported = e.marks()
    e.edit(0, 0, 'b\n')
    e.give([first])
    expect(e.marks()).toEqual([at(5, 5, 'three', 0)])
    e.give(reported)
    expect(e.marks()).toEqual([at(5, 5, 'three', 0)])
    e.give([{ ...reported[0], tone: 'active' }, { id: 'b', from: 1, to: 1, text: 'b' }])
    expect(e.marks().map((m) => [m.id, m.from, m.tone])).toEqual([['a', 5, 'active'], ['b', 1, undefined]])
  })

  it('go where they are sent', () => {
    const e = editor([at(3, 3, 'three')])
    e.edit(0, 0, 'a\n')
    e.give([at(2, 2, 'one')])
    expect(e.marks()).toEqual([at(2, 2, 'one', 0)])
    e.give([])
    expect(e.marks()).toEqual([])
  })
})
