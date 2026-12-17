# The code editor

`CodeEditor`: code, config or Markdown source edited in place, on CodeMirror 6 (MIT). It looks like `CodeLines`, but for
a number column 4 px wider; that one stays the read-only view outside a file's page. No autocompletion, folding, minimap or lint, and
CodeMirror's own search panel never opens.

## Using it

```tsx
const [editor, setEditor] = useState<CodeEditorHandle | null>(null)
const find = useFind({ target: editor?.find ?? null, scroller: editor?.scroller ?? null, replace: 'enabled' })
<div className="relative flex min-h-0 flex-1 flex-col">
  {find.bar}
  <CodeEditor value={text} path={path} onChange={setText} marks={marks} onMarksMoved={setMarks} onReady={setEditor} />
  {find.marks}
</div>
```

- `value` is the text as on disk. Give back what `onChange` said. Any other text is a change from outside (the agent
  wrote the file, the user reloaded it): the smallest change, so the caret, the scroll and the marks stay
  (`text-changes.ts`), never a step of undo. Undo keeps the user's steps unless the new text changes a place they
  changed; then it starts afresh, as running one backwards would write text twice (`outside-change.ts`).
- Line endings (`eol.ts`): `value` and `onChange` carry the file's own, CRLF included. Every line keeps the one it had,
  also in a file that mixes them; a new line gets the file's usual one. Find, marks and selections see `\n`.
- `path` gives the language and the accessible name. Another path is another editor: no undo history, no selection.
- `keep` gives the next editor on the file what this one leaves (`kept.ts`: undo, the caret, the scroll, the line endings;
  not the extensions, which are each editor's own). `showsChange`: text from outside is shown where it changed.
- `readOnly` keeps the caret, selecting, copying, find and comments; Tab then moves the focus.
- Marks (`marks.ts`): lines from 1, `text` the passage, `column` where it starts in its first line. They move with the
  edits and `onMarksMoved` reports all of them; `text: ''` means the passage was deleted (undo brings it back). The
  same marks given again, or an earlier report, never throw a mark back: the owner may save them as slowly as it likes.
  `tone`: `draft` (no sign yet), `active` (its comment is open).
- `onSelection` gives a toolbar the lines, the column, the text and a window rectangle that follows the scroll, also
  out of the pane. A mouse selection is reported once it is let go. Losing the focus does not end a selection.
- `onComment`: the comment key (`COMMENT_SELECTION_KEYS`) with a selection, as in documents.
- `CodeEditorHandle` (`onReady`): `find` and `scroller` for `useFind`, `focus()`, `markRect(id)` for a popover,
  `showMark(id)` to scroll to one, `showCaret()`, `showLine(line)`, `replaceText(text)` as an edit undo takes back.

## How it works

- `editor.ts` puts the extensions together; `CodeEditor.tsx` only passes props on. The rules are in plain modules with
  Node tests beside them; what needs a page was tried with `pnpm try`.
- Highlighting (`highlight.ts`, `line-states.ts`): the app's Shiki (`lib/highlighter.tsx`), a line at a time, both
  themes' colours as variables on each token, so a theme switch needs no work. An edited line is coloured in its own
  update; what follows goes in 8 ms pieces behind input and drawing (`scheduler.postTask`) and stops at the first line
  that ends in the grammar state it had. Lines wait in their old colours. Far past what is coloured, the lines on
  screen are coloured from a guess first. Off above `HIGHLIGHT_LIMIT`, and for a line over 20,000 characters.
- Keys (`keys.ts`): the platform's, and a few for code (Tab, move or copy a line, comment, matching bracket). An app
  shortcut (`SHORTCUTS`) is left out, since a key the editor takes never reaches the menu; only the caret's ⌘ arrows
  stay, as in every text field, and in an empty file they go to the app. Escape, then Tab leaves the editor.
- Edit › Undo / Redo: `focused-history.ts` gives App the history of the focused editor, without importing CodeMirror.
- Find (`find-state.ts`, `find-target.ts`): features/find's rules, a line as its block. That feature never imports this.
- The signs are buttons in CodeMirror's gutter, which is otherwise hidden from screen readers: `editor.ts` lifts that
  and hides the numbers alone. They share the number column (52 px to line 999, then as wide as the numbers).
- Styles: `theme.ts`, in the app's tokens; a mark has documents' `comment-highlight`.
- Two differences from `CodeLines`: the empty line after a last line break is there (the caret goes to it), and a space
  at the end of a row takes room, so a line that just fits may wrap one word earlier.
