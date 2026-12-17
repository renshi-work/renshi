# The TipTap editor stack

Core, entry `@/editor`; Notes, markdown artifacts and apps' `RichTextEditor` (`src/features/apps/frame/kit/`) use it.

- `NoteEditor` is TipTap v3 (its blocks and marks: `noteBlocks`, note-schema.ts; markdown mode for artifacts): markdown
  shortcuts, `NoteSlashMenu` (the "/" block menu, headings 1 to 3 of 6, the table's actions in a cell; `SlashCommand` in `note-editor.ts`), a
  drag handle (+ adds a block below, "/" menu open, `blockAdd={false}` drops the +, `blockHandle={false}` both; it hides once the pointer
  leaves ProseMirror's element, whose left gutter is as wide as the handle) and `NoteBubbleMenu` (marks + link over a
  selection), appended to `body`: the main area's entrance transform would capture `position: fixed`.
- `find-editor.ts`: find and replace in the editor (`FindHighlights` in its base list, `editorFindTarget`,
  `REPLACE_META`; see `src/features/find/CLAUDE.md`). `doc-text.ts` (`docText`): the document's text with the position
  of every character, also for comments' anchors.
- `editor/tiptap.css`: all the TipTap editors' styles (`note-prose`, `artifact-prose`, the message box).
- Markdown mode adds `MarkdownImage` (`markdown-image.ts`): an inline node wherever `![alt](src)` sits, an image, a video
  or a sound by its extension (`src/shared/core/media.ts`); without it TipTap crashes on images. `MarkdownParagraph`
  replaces StarterKit's paragraph in every mode, to keep an image alone on its line inside its paragraph.
- HTML mode (an app's text) has `MarkdownImage` too, for `<img>` and players: what is saved is `writtenHtml(editor.getHTML())`, which puts back the addresses as written
  (not those of `imageSrc`). `compact` drops the Notes tab's room below the
  text and gives `note-prose` the page's own size (`.note-compact`), and `placeholder` replaces the empty editor's words.
- `onChange` is the user's edits only: a transaction that changed the document, not one whose appended transactions
  merely tidied the text as loaded (TipTap's own `update` fires for those, and owners save on change).
- `mentions` (`mentions.ts`): "@" opens `NoteMentionMenu` with what the owner's `search` finds (async, debounced, by
  `@tiptap/suggestion`); the pick is replaced by the owner's `insert` HTML. Outside markdown, `selector` makes `MentionNode`:
  that element, an atom kept with its tag, attributes and text. Both menus are a `CaretMenu`.
- Tables: every action is a `TableOp` in `note-table.ts` (one transaction, one step of undo; a dry run on a
  throwaway transaction disables what cannot apply), used by the grip menus (`NoteTableMenu`), the "/" list in a cell
  and the keys. `NoteTableControls` draws the grips and add bars over the editor, in `NoteEditor`'s own wrapper (never
  in ProseMirror's DOM, nor in `EditorContent`'s, which TipTap empties on unmount; maths: `table-geometry.ts`).
  The header is always the first row (`fixHeaderRow` after every row change). Markdown mode offers only what a GFM
  file keeps: no Header row toggle, no column widths (resizing is JSON only), Enter goes to the cell below. No moves
  in tables with merged cells.
- `kept-document.ts`: the document, selection and undo history as JSON, for another editor (each has its own schema).
  prosemirror-history's branches are private: tests hold this to the installed version.
- The selection's toolbar has no words under 490 px. ⌘B is the sidebar's: bold is `**text**` or the toolbar.

## Links

- With `linkAuthor` (documents `agent`, Notes `user`: who wrote the links, `src/features/links/CLAUDE.md`), http(s) links look
  and open as the chat's. `note-links.ts`: which ones (`webLinks`), their icon and colour as decorations (nothing reaches
  the saved text). `NoteLinkCard`: a click opens the installed app that knows the link (its logo is then the icon:
  `setLinkApps`) else the browser chosen, ⌘/Ctrl-click the other, and the chat's card with Edit link (`LinkField` in the card's place, also the toolbar's) and Remove link, neither while read-only. `linkAddress` makes a typed address. The context-menu key or Shift+F10
  opens it from the caret.
- A drag, a shift-click, a middle click and the second click of a double click open nothing. Every click on an `<a>` is
  cancelled: in a read-only page the browser would follow it too. `claimsClick` lets the owner keep a plain click (a
  commented passage).
- With `onOpenFile`, links to files (`isFileLink`) are links too: a page icon, opened by a click, a card with Open.
- Other links (an anchor, mailto, a file without it) lead nowhere: quiet look, the caret's pointer. Without `linkAuthor` links are
  plain and open on ⌘-click.

## Media

- `NoteEditor`'s `imageSrc` is the one gate for what a document loads: it gives the address to load, or "" to refuse.
  `media-view.ts` (the node view) asks it for every file, source and poster; no tag or attribute of the file reaches the
  page. A refused web address reads as a link with its kind's icon; anything else refused, and what fails to load, is a
  placeholder with the path, a box when alone on its line (`retryMedia` tries the failed ones again). What a copy or a drag carries never holds a
  refused address as a `src` either.
- The players never start by themselves, keep their clicks and keys, and are selected with the block handle.
- `media` (`NoteMedia`; documents only) takes pasted and dropped files: `media-paste.ts` has the owner copy each, a placeholder
  holding its place through edits and text from outside (`media-insert.ts`), then inserts them as one step of undo, not
  while read-only (`settleMedia`). `web-media.ts`: the refused web addresses, swapped for the copies `saveWebMedia`
  makes, only on the user's click.
- Saving keeps them: `markdown-media.ts` reads `<img>`, `<picture>`, `<video>` and `<audio>` in markdown (TipTap dropped
  them), and a node keeps its source text (`raw`), written back as it was, its line breaks
  made spaces unless it is alone in a paragraph that can hold them (`keepsLines`: not in a heading, a link, a table
  cell, beside text). Media that was pasted, dragged from elsewhere or wrapped in other HTML is written from a short
  list of attributes (`mediaToHtml`). A copy carries its source in `data-renshi-media`. Spaces in a row in an address
  become `%20` (`keepSpaces`).
- Marks on a media node are taken off before serializing (`liftMediaMarks`), its link written around it: TipTap's
  serializer leaves a stray `[` or `**` otherwise. `MarkdownLink` (`markdown-link.ts`) replaces StarterKit's link to put
  the mark on images too, and to write addresses with spaces or parentheses as `<…>`.

## Saving markdown

- The editor's own markdown (`editor.getMarkdown()`) reformats a whole file and drops what has no node. Owners save with
  `openedMarkdown(editor, body).save(doc)` instead, made right after `body` was put in the editor and kept until the
  next body: it always starts from that text, so undoing everything gives it back. `splitFrontMatter` and
  `joinFrontMatter` hold what the editor is not given.
- `markdown-source.ts`: the text is cut into marked's tokens, each parsed alone; their nodes must be the document's, one
  for one, else the stretch that differs is one block. Blocks whose nodes are still there are copied (line endings and
  blank lines too), even moved. Blocks without nodes (comments, reference definitions) stay.
- An edited block keeps its own text with the edit made in it (`markdown-merge.ts`: the difference between the editor's
  writing of the block before and after, carried over). Only a result that reads back as the edited nodes is used; else
  the block is written by the serializer. So one item, cell or word changes alone.
- ProseMirror reads typed text back from the page, which changes what the schema forbids: `SoftLineBreaks` keeps a
  wrapped paragraph's line breaks, `MarkdownCode` lets code be bold or a link.
- Changed beyond the edit: the numbers after an item added or removed; a block no merge fits (its HTML tags are lost,
  its comments put after it); two lists left side by side read as one.
- In the tests (Node) HTML is text: check a change on HTML in the built app (`pnpm try`).
