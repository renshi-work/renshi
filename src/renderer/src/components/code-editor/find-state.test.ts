import { describe, expect, it } from 'vitest'
import { EditorState, Text, type TransactionSpec } from '@codemirror/state'
import { history, undo } from '@codemirror/commands'
import { changeFind, findField, replaceCurrent, replaceEvery, search } from './find-state'

const DOC = 'one two\ntwo ONE\none'

function finder(pattern: RegExp, { near = 0, readOnly = false } = {}) {
  let state = EditorState.create({ doc: DOC, extensions: [history(), findField, EditorState.readOnly.of(readOnly)] })
  const dispatch = (spec: TransactionSpec | null) => {
    if (spec) state = state.update(spec).state
    return !!spec
  }
  dispatch({ effects: changeFind.of({ pattern, near }) })
  return {
    dispatch,
    text: () => state.doc.toString(),
    found: () => state.field(findField).matches.map((m) => m.from),
    current: () => state.field(findField).current,
    replace: (text: string) => dispatch(replaceCurrent(state, () => text)),
    replaceAll: (make: (groups: string[]) => string) => dispatch(replaceEvery(state, make)),
    undo: () => undo({ state, dispatch: (tr) => void (state = tr.state) })
  }
}

describe('find in the code editor', () => {
  it('finds line by line, the first match on screen current', () => {
    const f = finder(/one/giu, { near: 5 })
    expect(f.found()).toEqual([0, 12, 16])
    expect(f.current()).toBe(1)
    expect(finder(/two\stwo/gu).found()).toEqual([])
  })

  it('starts over after the last match', () => expect(finder(/two/gu, { near: 12 }).current()).toBe(0))

  it('follows the edits, the same match current', () => {
    const f = finder(/one/giu, { near: 5 })
    f.dispatch({ changes: { from: 0, insert: 'one ' } })
    expect(f.found()).toEqual([0, 4, 16, 20])
    expect(f.current()).toBe(2)
  })

  it('stays inside a range, which grows with what is typed in it', () => {
    const f = finder(/one/giu)
    f.dispatch({ effects: changeFind.of({ range: { from: 8, to: 15 } }) })
    expect(f.found()).toEqual([12])
    f.dispatch({ changes: { from: 15, insert: ' one' } })
    expect(f.found()).toEqual([12, 16])
    f.dispatch({ effects: changeFind.of({ range: null }) })
    expect(f.found()).toEqual([0, 12, 16, 20])
  })

  it('replaces one and goes to the next, each a step to undo', () => {
    const f = finder(/one/giu)
    f.replace('one one')
    expect(f.text()).toBe('one one two\ntwo ONE\none')
    expect(f.current()).toBe(2)
    f.replace('1')
    expect(f.text()).toBe('one one two\ntwo 1\none')
    f.undo()
    expect(f.text()).toBe('one one two\ntwo ONE\none')
    f.undo()
    expect(f.text()).toBe(DOC)
    expect(f.current()).toBe(0)
  })

  it('replaces all in one step, with the groups of each', () => {
    const f = finder(/(o)ne/giu)
    f.replaceAll(([, o]) => `${o}${o}`)
    expect(f.text()).toBe('oo two\ntwo OO\noo')
    f.undo()
    expect(f.text()).toBe(DOC)
  })

  it('replaces nothing in a read-only text', () => {
    const f = finder(/one/giu, { readOnly: true })
    expect(f.replace('1')).toBe(false)
    expect(f.replaceAll(() => '1')).toBe(false)
  })

  it('stops counting at the limit', () => {
    const { matches, capped } = search(Text.of(['a'.repeat(700), 'a'.repeat(700)]), /a/gu, null)
    expect([matches.length, capped]).toEqual([1000, true])
    expect(search(Text.of(['a'.repeat(1000)]), /a/gu, null).capped).toBe(false)
  })
})
