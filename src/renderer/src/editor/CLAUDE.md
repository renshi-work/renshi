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
- Markdown mode adds `MarkdownImage` (`markdown-image.ts`): an inline node wherever `![alt](src)` sits, an image, a video
  or a sound by its extension (`src/shared/core/media.ts`). Without a node for images, TipTap left their alt text
  loose in the document, which crashed it. `MarkdownParagraph` replaces StarterKit's paragraph in every mode; its one
  change, in `parseMarkdown` (so markdown only), keeps an image alone on its line inside its paragraph.
- Tables: every action is a `TableOp` in `note-table.ts` (one transaction, one step of undo; a dry run on a
  throwaway transaction disables what cannot apply), used by the grip menus (`NoteTableMenu`), the "/" list in a cell
  and the keys. `NoteTableControls` draws the grips and add bars over the editor, in `NoteEditor`'s own wrapper (never
  in ProseMirror's DOM, nor in `EditorContent`'s, which TipTap empties on unmount); `table-geometry.ts` holds its maths.
  The header is always the first row (`fixHeaderRow` after every row change). Markdown mode offers only what a GFM
  file keeps: no Header row toggle, no column widths (resizing is JSON only), Enter goes to the cell below. Moves are
  off in tables with merged cells. Alignment is the cells' `align`, a width their `colwidth`: no new schema.
- ⌘B is the sidebar accelerator, so bold is `**text**` or the bubble button.

## Links

- With `linkAuthor` (documents `agent`, Notes `user`: who wrote the links, `src/features/links/CLAUDE.md`), http(s) links look
  and open as the chat's. `note-links.ts`: which ones (`webLinks`), their icon and colour as decorations (nothing reaches
  the saved text). `NoteLinkCard`: a click opens the installed app that knows the link (its logo is then the icon:
  `setLinkApps`) else the default browser, ⌘/Ctrl-click Renshi's (`onOpenInApp`), and the chat's card with an Edit row (the link's words selected; none while read-only). The context-menu key or Shift+F10
  opens the card from the caret.
- A drag, a shift-click, a middle click and the second click of a double click open nothing. Every click on an `<a>` is
  cancelled: in a read-only page the browser would follow it too. `claimsClick` lets the owner keep a plain click (a
  commented passage).
- Other links (a file, an anchor, mailto) lead nowhere: quiet look, the caret's pointer. Without `linkAuthor` links are
  plain and open on ⌘-click.

## Media

- `NoteEditor`'s `imageSrc` is the one gate for what a document loads: it gives the address to load, or "" to refuse.
  `media-view.ts` (the node view) asks it for every file, source and poster; no tag or attribute of the file reaches the
  page. A refused web address reads as a link with its kind's icon; anything else refused, and what fails to load, is a
  placeholder with the path (`retryMedia` tries the failed ones again). What a copy or a drag carries never holds a
  refused address as a `src` either.
- The players never start by themselves, keep their own clicks and keys, and are selected with the block handle.
- Saving keeps them: `markdown-media.ts` reads `<img>`, `<picture>`, `<video>` and `<audio>` in markdown (TipTap dropped
  them), and a node keeps its source text (`raw`), written back as it was, its line breaks
  made spaces unless it is alone in a paragraph that can hold them (`keepsLines`: not in a heading, a link, a table
  cell, beside text). Media that was pasted, dragged from elsewhere or wrapped in other HTML is written from a short
  list of attributes (`mediaToHtml`). A copy carries its source in `data-renshi-media`. Spaces in a row in an address
  become `%20` (`keepSpaces`): TipTap makes them one in a table cell.
- Marks on a media node are taken off before serializing (`liftMediaMarks`), its link written around it: TipTap's
  serializer leaves a stray `[` or `**` otherwise. `MarkdownLink` (`markdown-link.ts`) replaces StarterKit's link to put
  the mark on images too, and to write addresses with spaces or parentheses as `<…>`.
- Still lost or flattened at the next edit: HTML comments, `<iframe>`, `<details>`.
