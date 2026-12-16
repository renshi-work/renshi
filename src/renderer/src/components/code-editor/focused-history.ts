/*
 * Edit › Undo / Redo are the menu's (commands/dispatch.ts): for a focused code editor App runs the editor's own
 * history. Apart from the editor so App does not import CodeMirror.
 */

export interface CodeEditorHistory {
  isDestroyed: boolean
  isEditable: boolean
  undo(): void
  redo(): void
}

const histories = new WeakMap<Element, CodeEditorHistory>()

/** An editor's history, found by its element (`.cm-editor`). */
export const registerHistory = (editor: Element, history: CodeEditorHistory) => void histories.set(editor, history)

/** The history of the code editor that holds `element`. */
export function codeEditorHistory(element: Element | null): CodeEditorHistory | undefined {
  const editor = element?.closest('.cm-editor')
  return editor ? histories.get(editor) : undefined
}
