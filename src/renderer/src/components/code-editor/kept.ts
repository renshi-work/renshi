import { StateEffect, type EditorState, type Extension } from '@codemirror/state'
import { lineEndingsField } from './eol'
import { undoHistory } from './outside-change'

/** What an editor leaves for the next one on the same file: its text, its caret, what undo holds, and where it was scrolled to. */
export interface KeptCode {
  /** Without its extensions: they belong to the editor that made them. */
  state: EditorState
  scroll: StateEffect<unknown>
  /** It had the focus as it went. */
  focused: boolean
}

/** A state with only what an editor leaves: undo, with the places it changed, and the line endings. */
export const keptState = (state: EditorState): EditorState => state.update({ effects: StateEffect.reconfigure.of([undoHistory, lineEndingsField]) }).state

/** A kept state in a new editor's extensions. */
export const resumedState = (kept: EditorState, extensions: Extension): EditorState => kept.update({ effects: StateEffect.reconfigure.of(extensions) }).state
