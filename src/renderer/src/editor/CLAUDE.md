# The TipTap editor stack

Core, entry `@/editor`; Notes and markdown artifacts both use it.

- `NoteEditor` is TipTap v3 (StarterKit + task list + table + placeholder; markdown mode for artifacts): markdown
  shortcuts, `NoteSlashMenu` (the "/" block menu, the table's actions in a cell; blocks and the `SlashCommand`
  suggestion extension in `note-editor.ts`), a drag handle (+ adds a block below with the "/" menu open; it hides once the pointer leaves ProseMirror's element, so that
  element has a left gutter as wide as the handle, and pages leave room for it) and `NoteBubbleMenu` (marks + link
  over a selection), appended to `body` because the main area's entrance transform would capture `position: fixed`.
- `find-editor.ts`: find and replace in the editor (`FindHighlights` in its base list, `editorFindTarget`,
  `REPLACE_META`; see `src/features/find/CLAUDE.md`). `doc-text.ts` (`docText`): the document's text with the position
  of every character, also read by the artifact comments' anchors.
- Styles: `editor/tiptap.css` holds all the TipTap editors' styles (`note-prose`, `artifact-prose`, the message box),
  imported by `globals.css`.
- Markdown mode adds `MarkdownImage` (`markdown-image.ts`): an inline image wherever `![alt](src)` sits, loaded from
  `NoteEditor`'s `imageSrc` (the file keeps `src` as written). Without a node for images, TipTap left their alt text
  loose in the document, which crashed it. `MarkdownParagraph` replaces StarterKit's paragraph in every mode; its one
  change, in `parseMarkdown` (so markdown only), keeps an image alone on its line inside its paragraph.
- Tables: every action is a `TableOp` in `note-table.ts` (one transaction, one step of undo; a dry run on a
  throwaway transaction disables what cannot apply), used by the grip menus (`NoteTableMenu`), the "/" list in a cell
  and the keys. `NoteTableControls` draws the grips and add bars over the editor, in `NoteEditor`'s own wrapper (never
  in ProseMirror's DOM, nor in `EditorContent`'s, which TipTap empties on unmount); `table-geometry.ts` holds its maths.
  The header is always the first row (`fixHeaderRow` after every row change). Markdown mode offers only what a GFM
  file keeps: no Header row toggle, no column widths (resizing is JSON only), Enter goes to the cell below. Moves are
  off in tables with merged cells. Alignment is the cells' `align`, a width their `colwidth`: no new schema.
- ⌘B is the sidebar accelerator, so bold is `**text**` or the bubble button; ⌘-click opens links.
