/**
 * The Renshi menu keys a focused app page claims (SDK 1.6, `SHORTCUTS[…].editorKey`): ⌘B for bold in a mail editor, ⌘J
 * for Ask (the editor's at its caret, else Ask agent). Here, not in `features/apps`: `shortcuts.ts` and the system
 * contract name it, and the preload reaches it, so it imports nothing and runs no zod.
 */
export const EDITOR_KEYS = ['bold', 'ask'] as const
export type EditorKey = (typeof EDITOR_KEYS)[number]
