import { describe, expect, it } from 'vitest'
import { getSchema } from '@tiptap/react'
import { MarkdownManager } from '@tiptap/markdown'
import { history, redo, undo, undoDepth, redoDepth } from '@tiptap/pm/history'
import { Node } from '@tiptap/pm/model'
import { EditorState, NodeSelection, TextSelection, type Command, type Transaction } from '@tiptap/pm/state'
import { keepDocument, resumeDocument } from './kept-document'
import { noteBlocks } from './note-schema'

/** An editor of its own: its schema and its history are no other's, as in the app. */
function editor(text: string): EditorState {
  const extensions = noteBlocks('markdown')
  const schema = getSchema(extensions)
  return EditorState.create({ doc: Node.fromJSON(schema, new MarkdownManager({ extensions, markedOptions: { gfm: true } }).parse(text)), plugins: [history({ newGroupDelay: 0 })] })
}

let clock = 1000
/** A change of the user's: a step of undo of its own. */
const type = (state: EditorState, change: (tr: Transaction) => Transaction) => state.apply(change(state.tr).setTime((clock += 1000)))
const run = (state: EditorState, command: Command) => {
  let next = state
  command(state, (tr) => void (next = state.apply(tr)))
  return next
}
/** Left, and opened again in another editor on `text`. */
const reopened = (left: EditorState, text: string) => {
  const state = editor(text)
  return state.apply(resumeDocument(state, keepDocument(left))!)
}

const TEXT = '# Title\n\nOne two\n\n- a\n- b\n'

describe('a document opened again', () => {
  it('has its text, its caret, and every step of undo and redo', () => {
    let left = editor(TEXT)
    left = type(left, (tr) => tr.insertText(' more', 16))
    left = type(left, (tr) => tr.delete(1, 3))
    left = type(left, (tr) => tr.insertText('X', 1))
    left = run(left, undo)
    left = left.apply(left.tr.setSelection(TextSelection.create(left.doc, 4)))

    const state = reopened(left, TEXT)
    expect(state.schema).not.toBe(left.schema)
    expect(state.doc.toJSON()).toEqual(left.doc.toJSON())
    expect(state.selection.head).toBe(4)
    expect([undoDepth(state), redoDepth(state)]).toEqual([2, 1])
    expect(run(state, redo).doc.textBetween(1, 5)).toBe('Xtle')
    const back = run(run(state, undo), undo)
    expect(back.doc.toJSON()).toEqual(editor(TEXT).doc.toJSON())
    expect(undoDepth(back)).toBe(0)
  })

  it('takes new steps on top of the old ones', () => {
    const left = type(editor(TEXT), (tr) => tr.insertText('A', 1))
    let state = reopened(left, TEXT)
    state = type(state, (tr) => tr.insertText('B', 1))
    expect(undoDepth(state)).toBe(2)
    expect(run(state, undo).doc.textBetween(1, 7)).toBe('ATitle')
  })

  it('opens on a text the edits are not in: the document is the kept one', () => {
    const left = type(editor(TEXT), (tr) => tr.setNodeMarkup(0, undefined, { level: 3 }))
    const state = reopened(left, 'Another text\n')
    expect(state.doc.firstChild!.attrs.level).toBe(3)
    expect(run(state, undo).doc.firstChild!.attrs.level).toBe(1)
  })

  it('opening is no step, and a selected block stays selected', () => {
    const plain = editor('One\n\n---\n')
    const left = plain.apply(plain.tr.setSelection(NodeSelection.create(plain.doc, 5)))
    const state = reopened(left, 'One\n\n---\n')
    expect(undoDepth(state)).toBe(0)
    expect(state.selection).toBeInstanceOf(NodeSelection)
  })

  it('is not taken by an editor whose blocks it does not fit', () => {
    const state = editor(TEXT)
    expect(resumeDocument(state, { ...keepDocument(state), doc: { type: 'doc', content: [{ type: 'unknown' }] } })).toBeNull()
  })
})
