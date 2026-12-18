import { describe, expect, it } from 'vitest'
import { getSchema } from '@tiptap/react'
import { Node } from '@tiptap/pm/model'
import { EditorState, TextSelection } from '@tiptap/pm/state'
import { noteBlocks } from './note-schema'
import { plainPasteTr, plainSlice } from './plain-paste'

const schema = getSchema(noteBlocks('html', undefined, 'mail'))

describe('paste as plain text', () => {
  it('makes paragraphs of blank-line blocks and line breaks of single ones', () => {
    const slice = plainSlice(schema, 'Hi Rui,\r\n\r\nFriday at 10:00\nworks.\n\n\nSam')
    expect(slice.content.childCount).toBe(3)
    expect(slice.content.child(1).toJSON()).toEqual({ type: 'paragraph', content: [{ type: 'text', text: 'Friday at 10:00' }, { type: 'hardBreak' }, { type: 'text', text: 'works.' }] })
  })

  it('puts the text in place of the selection without the marks at the caret', () => {
    const doc = Node.fromJSON(schema, { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Hello there', marks: [{ type: 'bold' }] }] }] })
    let state = EditorState.create({ doc, schema })
    state = state.apply(state.tr.setSelection(TextSelection.create(doc, 7, 12)))
    const next = state.apply(plainPasteTr(state, 'Rui')!)
    expect(next.doc.textContent).toBe('Hello Rui')
    expect(next.doc.firstChild!.child(1).marks).toEqual([])
    expect(plainPasteTr(state, '')).toBeNull()
  })
})
