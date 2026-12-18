# Email text and Ask agent

`NoteEditor`'s `mode: 'mail'` (an app's `RichTextEditor` with `mode="mail"`, Mail's compose) and its `ask` (the app's
`run`, usually `write()` of `@renshi/app`). Notes keep the editor as it was. Design: the "Mail, next" canvas, rows 6
and 7; plan: `docs/architecture/mail-next-plan.md`, part D.

## Mail mode

- `noteBlocks(…, 'mail')` (`../note-schema.ts`): no code, code block, table or to-do (nor in "/": `NOT_IN_MAIL`), and
  `TextStyle`, `Color`, `FontSize` of `@tiptap/extension-text-style` (MIT). `../format.ts` (`applyFormat`): the bar's
  formats, sizes and colours from `TEXT_SIZES` / `TEXT_COLOURS`, nothing else reaches a style.
- `NoteFormatBar`: B I U, link, (with `picture`) Add picture, lists, quote, Clear formatting, then size (Small, Normal,
  Large; a size written otherwise, Huge's 24 px too, shows by its name: `OLD_TEXT_SIZES`) and colour as dropdowns, then
  (with `signature`) Signature. It folds into the room it is given, measured, a step at a time (`FOLDS`, `foldStep`):
  lists, quote and clear behind ⋯, Signature's word, the marks ("Aa"), size and colour last; under `foldBelow` all at
  once. Add picture's file input sits outside the buttons (folded, they unmount while the picker is open). The kit's `RichTextToolbar` draws it.
- `../plain-paste.ts`: ⇧⌘V pastes the clipboard's text (blank lines are paragraphs, a newline a line break).
- `NoteBubbleMenu` sits under the selection in mail (`bottom-start`) and takes `slots`: Ask agent `after` the marks, the
  panel `below`, the proposal or the caret's line as a `takeover`, `pinned` while it shows.

## Signatures

Plan: `docs/architecture/mail-signatures-plan.md`.
- `mode: 'signature'` (`../signature-schema.ts`): mail's marks plus layout tables (`View: null`, no column group; cells
  keep `width`, `valign`, `bgcolor`, spans…), `style` on blocks, links, spans and pictures (`cleanStyle`, the plan's
  list), a `<div>` holding blocks (`signatureBox`) and lines written `<div>` (`<p>` when read from one). `../html-tree.ts`
  (pure, no DOM): `signatureInput` reads `font` / `center` and `<div><br></div>`, `signatureOutput` writes them back;
  `sameLayout` compares two HTML texts as laid out (the kit's `onFit`). Not in a signature: lists' own `<p>`s.
- The block (`../signature-block.ts`, mail mode in HTML): `div[data-renshi-signature]`, an atom kept last
  (`signatureFixTr`). Its inside rides in an attribute (`signatureMarked`) and is written back exactly
  (`writtenSignature`); shown inert in a shadow root on white, its pictures through `imageSrc`. Selected, a name button
  (`NoteSignatureButton`, in the node view's slot) opens `SignatureMenu`; `setSignature` is one step of undo.
- Tests: `../html-tree.test.ts`, `../signature-schema.test.ts` (rules given elements read by `htmlTree`, nodes written by
  their `toDOM`), `../signature-block.test.ts`. What a DOM does (paste, the shadow root) is `pnpm try`'s.

## Ask agent

- `ask-controller.ts` (`AskController`, one per editor, `askControls(editor)`): `open` (the selection: presets and a
  field; the caret: "Tell the agent what to write"), `submit` (an `AskRequest` to `run`, the selection as HTML; at the
  caret `onText` streams as a decoration), `stop`, `propose`, `answer`. Retry asks again with the same words.
- `answer-html.ts`: `safeAnswer` rebuilds the agent's HTML from a short list of tags (links http, https, mailto; spans
  only colour and size), `fitAnswer` opens the answer's ends into the paragraph it lands in.
- `proposal.ts`: the proposal is in the document (no history) with its words marked (`proposal-diff.ts`: prosemirror-
  changeset by word, `carryMarks` puts back the marks the answer dropped on text it kept). While shown nothing else edits
  the text; Accept is one step of undo, Discard gives back the text exactly, ⌘↵ / Esc answer, `onChange` sees neither
  (`isUserEdit`).
- Tests (Node, mail schema, a fake `run`): `proposal.test.ts`, `ask-controller.test.ts`.

## Keys

⌘B (bold) and ⌘J (Ask agent) are Renshi's menu keys (Toggle Sidebar, Toggle Terminal). A focused editor in a frame
claims them (`src/features/apps/frame/kit/editor-keys.ts`, op `editorKeys`): Renshi hides those items while it holds
them (`src/main/shell/CLAUDE.md`), so the keys reach the page. ⌘J with no editor's caret is the page's: Ask agent, while
it declares a screen context (`frame/runtime/frame-link.ts`).
