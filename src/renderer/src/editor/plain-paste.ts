import { Extension } from '@tiptap/react'
import { Fragment, Slice, type Schema } from '@tiptap/pm/model'
import type { EditorState, Transaction } from '@tiptap/pm/state'
import { ignore } from '@/lib/report'

/**
 * Text as an email's paragraphs, none of the source's formatting: a blank line starts a paragraph, a single line break
 * is a line break in it. Open at both ends, so its first and last lines join the line at the caret.
 */
export function plainSlice(schema: Schema, text: string): Slice {
  const paragraphs = text
    .replace(/\r\n?/g, '\n')
    .split(/\n{2,}/)
    .map((block) => {
      const parts = block.split('\n').flatMap((line, i) => [...(i ? [schema.nodes.hardBreak.create()] : []), ...(line ? [schema.text(line)] : [])])
      return schema.nodes.paragraph.create(null, parts)
    })
  return new Slice(Fragment.from(paragraphs), 1, 1)
}

/** The selection replaced by `text` as plain paragraphs: one step of undo, typed marks kept off. */
export function plainPasteTr(state: EditorState, text: string): Transaction | null {
  if (!text) return null
  return state.tr.setStoredMarks([]).replaceSelection(plainSlice(state.schema, text)).scrollIntoView()
}

/** Paste as plain text (Mod-Shift-v, and the formatting bar's ⋯): the clipboard's text, its formatting left out. */
export function pastePlain(view: { state: EditorState; dispatch: (tr: Transaction) => void; editable: boolean }) {
  if (!view.editable || typeof navigator === 'undefined') return
  navigator.clipboard
    .readText()
    .then((text) => {
      const tr = plainPasteTr(view.state, text)
      if (tr) view.dispatch(tr)
    })
    .catch(ignore)
}

/** ⇧⌘V (Ctrl+Shift+V) in a mail editor. */
export const PlainPaste = Extension.create({
  name: 'plainPaste',
  addKeyboardShortcuts() {
    return {
      'Mod-Shift-v': () => {
        pastePlain(this.editor.view)
        return true
      }
    }
  }
})
