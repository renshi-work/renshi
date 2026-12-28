import { describe, expect, it } from 'vitest'
import { Schema } from '@tiptap/pm/model'
import { EditorState, TextSelection, type Transaction } from '@tiptap/pm/state'
import type { EditorView } from '@tiptap/pm/view'
import { clearTentative, dictationTextPlugin, draftHasContent, dictationTextState, landText, showTentative, spacing, unland } from './tentative'

const schema = new Schema({
  nodes: { doc: { content: 'paragraph+' }, paragraph: { content: 'text*', toDOM: () => ['p', 0] }, text: {} }
})

/** A view over a one-line document, the caret at `caret` (a text offset), or the selection `[from, to]`. */
function view(text: string, caret: number | [number, number] = text.length) {
  const doc = schema.node('doc', null, [schema.node('paragraph', null, text ? [schema.text(text)] : [])])
  const [from, to] = typeof caret === 'number' ? [caret, caret] : caret
  let state = EditorState.create({ doc, plugins: [dictationTextPlugin()] })
  state = state.apply(state.tr.setSelection(TextSelection.create(state.doc, from + 1, to + 1)))
  const v = {
    get state() {
      return state
    },
    isDestroyed: false,
    dispatch(tr: Transaction) {
      state = state.apply(tr)
    }
  }
  return v as unknown as EditorView & { state: EditorState }
}

const text = (v: EditorView) => v.state.doc.textContent

describe('spacing', () => {
  it('spaces the words from those around them, as typed', () => {
    expect(spacing('', '')).toEqual({ lead: '', trail: '' })
    expect(spacing('n', 'K')).toEqual({ lead: ' ', trail: ' ' })
    expect(spacing(' ', ' ')).toEqual({ lead: '', trail: '' })
    expect(spacing('d', '.')).toEqual({ lead: ' ', trail: '' })
    expect(spacing('(', ')')).toEqual({ lead: '', trail: '' })
  })
})

describe('the tentative words', () => {
  it('are not in the document, and grow at the caret', () => {
    const v = view('Go with the second option.')
    showTentative(v, 'Add a test')
    showTentative(v, 'Add a test that adds two items')
    expect(text(v)).toBe('Go with the second option.')
    expect(dictationTextState(v.state)).toMatchObject({ text: 'Add a test that adds two items', anchor: { from: 27, to: 27 } })
    // In the undo history neither.
    expect(v.state.doc.eq(view('Go with the second option.').state.doc)).toBe(true)
  })

  it('go on cancel: nothing lands', () => {
    const v = view('Hello')
    showTentative(v, 'world')
    clearTentative(v)
    expect(text(v)).toBe('Hello')
    expect(dictationTextState(v.state)?.anchor).toBeNull()
  })

  it('stay where they were while the user types elsewhere', () => {
    const v = view('ab', 1)
    showTentative(v, 'x')
    // Before them: they move along. At the caret (after them on screen): they stay before what is typed.
    v.dispatch(v.state.tr.insertText('zz', 1, 1))
    expect(dictationTextState(v.state)?.anchor).toEqual({ from: 4, to: 4 })
    v.dispatch(v.state.tr.insertText('y', 4, 4))
    expect(dictationTextState(v.state)?.anchor).toEqual({ from: 4, to: 4 })
  })
})

describe('landText', () => {
  it('puts the final words in place of the tentative ones, spaced, the caret after them, tinted', () => {
    const v = view('Go with the second option.Keep the first test.', 26)
    showTentative(v, 'add a tset')
    landText(v, ' Add a test. ')
    expect(text(v)).toBe('Go with the second option. Add a test. Keep the first test.')
    expect(v.state.selection.head).toBe(1 + 'Go with the second option. Add a test.'.length)
    const landed = dictationTextState(v.state)?.landed
    expect(landed && v.state.doc.textBetween(landed.from, landed.to)).toBe('Add a test.')
    unland(v)
    expect(dictationTextState(v.state)?.landed).toBeNull()
  })

  it('replaces a selection, as typing would', () => {
    const v = view('Make it red now', [8, 11])
    showTentative(v, 'blue')
    // The selection is hidden while the words are tentative, not deleted.
    expect(text(v)).toBe('Make it red now')
    landText(v, 'blue')
    expect(text(v)).toBe('Make it blue now')
  })

  it('lands at the caret in an empty box, without spaces', () => {
    const v = view('')
    landText(v, 'Hello there')
    expect(text(v)).toBe('Hello there')
  })

  it('lands nothing for empty words', () => {
    const v = view('Hi')
    showTentative(v, 'uh')
    landText(v, '  ')
    expect(text(v)).toBe('Hi')
    expect(dictationTextState(v.state)?.anchor).toBeNull()
  })
})

describe('draftHasContent', () => {
  it('is the draft’s words, never blanks or the tentative words alone', () => {
    expect(draftHasContent(view('Hello'))).toBe(true)
    expect(draftHasContent(view('   '))).toBe(false)
    const empty = view('')
    showTentative(empty, 'bonjour')
    expect(draftHasContent(empty)).toBe(false)
    expect(draftHasContent(undefined)).toBe(false)
  })
})
