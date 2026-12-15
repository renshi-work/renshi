import { EditorView } from '@codemirror/view'

const mix = (color: string, percent: number) => `color-mix(in oklab, var(--${color}) ${percent}%, transparent)`

/**
 * The editor drawn as `CodeLines`: its font, rows, number column and wrapping, in the app's tokens (so the theme
 * switches live). Text colours are the highlighter's (highlight.ts).
 */
export const theme = EditorView.theme({
  '&': { flex: '1', minHeight: '0', minWidth: '0' },
  // The caret and the line marked under it show the focus, as in the app's other documents.
  '&.cm-focused': { outline: 'none' },
  '.cm-scroller': { fontFamily: 'var(--font-mono)', fontSize: 'var(--text-xs)', lineHeight: 'calc(var(--spacing) * 5)', overflowX: 'hidden', overflowY: 'auto' },
  '.cm-content': { padding: 'var(--spacing) 0', caretColor: 'var(--foreground)' },
  '.cm-line': { padding: '0 calc(var(--spacing) * 4) 0 0' },

  '.cm-gutters.cm-gutters-before': { border: 'none', background: 'transparent', color: 'color-mix(in oklab, var(--muted-foreground) 60%, transparent)' },
  // CodeLines' 3rem up to line 999, then as wide as the numbers; the first 14 px are the signs'.
  '.cm-lineNumbers .cm-gutterElement': { minWidth: 'calc(var(--spacing) * 12)', padding: '0 calc(var(--spacing) * 3) 0 calc(var(--spacing) * 3.5)', textAlign: 'right' },
  '.cm-gutter.cm-marks': { width: '0', overflow: 'visible', zIndex: '1' },

  '.cm-activeLine, .cm-activeLineGutter': { backgroundColor: 'transparent' },
  '&.cm-focused .cm-activeLine, &.cm-focused .cm-lineNumbers .cm-activeLineGutter': { backgroundColor: mix('foreground', 5) },

  '&.cm-focused .cm-matchingBracket': { backgroundColor: mix('foreground', 14), borderRadius: '2px' },
  // Brackets are matched without knowing the language: one alone may be right (in a text, a pattern).
  '&.cm-focused .cm-nonmatchingBracket': { backgroundColor: 'transparent' },

  // Find, as in the TipTap editors (editor/tiptap.css): over a marked passage it takes the fill.
  '.renshi-find': { borderRadius: '2px', backgroundColor: 'color-mix(in oklab, var(--find) 32%, var(--background))' },
  '.renshi-find-current': { backgroundColor: 'var(--find)', outline: '2px solid var(--find)' },
  '.renshi-find-current, .renshi-find-current span': { color: 'var(--find-foreground)' },
  '.renshi-find-range': { backgroundColor: mix('find', 10) }
})
