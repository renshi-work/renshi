# The TipTap editor stack

Core, entry `@/editor`; Notes, markdown artifacts and apps' `RichTextEditor` (`src/features/apps/frame/kit/`) use it.

- `NoteEditor` is TipTap v3 (StarterKit + task list + table + placeholder; markdown mode for artifacts): markdown
  shortcuts, `NoteSlashMenu` (the "/" block menu; blocks and the `SlashCommand` suggestion extension in
  `note-editor.ts`), a drag handle (+ adds a block below with the "/" menu open; `blockHandle={false}` drops it) and `NoteBubbleMenu` (marks + link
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
- HTML mode (an app's text) has `MarkdownImage` too, for `<img>`; `compact` drops the Notes tab's room below the
  text and gives `note-prose` the page's own size (`.note-compact`), and `placeholder` replaces the empty editor's words.
- `onChange` is the user's edits only: a transaction that changed the document, not one whose appended transactions
  merely tidied the text as loaded (TipTap's own `update` fires for those, and owners save on change).
- `mentions` (`mentions.ts`): "@" opens `NoteMentionMenu` with what the owner's `search` finds (async, debounced, by
  `@tiptap/suggestion`); the pick is replaced by the owner's `insert` HTML. Outside markdown, `selector` makes `MentionNode`:
  that element, an atom kept with its tag, attributes and text. Both menus are a `CaretMenu`.
- ⌘B is the sidebar accelerator, so bold is `**text**` or the bubble button; ⌘-click opens links.
