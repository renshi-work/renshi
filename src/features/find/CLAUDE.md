# Find

Find (and replace) in documents: a small widget floating in the document's top right corner, as VS Code's; the browser
has the same controls docked as a row. Renderer only: it has no IPC contract of its own.

## Behaviour

⌘F Find, ⌥⌘F / Ctrl+H Find and Replace, ⌘G / ⇧⌘G (F3 / ⇧F3 elsewhere, hidden twins on macOS) next / previous, ⌘E
(macOS) use selection: Edit menu items (core's `src/main/shell/menu.ts`), enabled while something can be searched (`updateMenu`
`find` = a browser on screen or the renderer's `system.setFindAvailable`, which `registerFindHost` keeps up to date).
The commands reach the renderer as `AppCommand`s (`FindCommand`, declared in `shared/` and composed into core's
`shared/events.ts`) and `App` gives them to the find host on screen.

- Matching (`find.ts`): `findPattern` (escaped unless regex, `giu`/`gu`, whole word = no letter/digit/underscore
  around in any script, accents never ignored), one block at a time (`matchBlock`: nothing matches across two),
  `FIND_LIMIT` 1000 then "1000+" (`countLabel`), `replacementFor` ($1…$99/$&/$$ with regex, then Preserve case:
  `withCaseOf`).
- Memory until quit (`useFindMemory`, `setFindMemory`): open, unfolded, query, replacement, options, Preserve case,
  focus request (`claimFocusRequest`: a row mounted later does not take the caret again); histories of 20 for ↑ / ↓
  (`rememberFind`, `historyEntry`); `seedQuery` (a one-line selection, escaped with regex).
- Host registry: the view on screen registers a `FindHost` (`registerFindHost`, the last one wins; scope `workspace`
  hidden while the workspace is collapsed or off screen, `setFindScopeHidden`). Hosts: the browser on screen
  (features/browsers `useWorkspaceBrowsers`, Chromium's find), else a document's `useFind`, else Settings' search
  (`SettingsSidebar`, which also keeps its own ⌘F keydown) and the Notifications screen.
- `useFind({ target, scroller, replace })` (`use-find.tsx`): drives a `FindTarget` and returns the `FindBar` widget and the
  `FindMarks` scrollbar lane for the view to place in a `relative` wrapper of the scroller (the widget before it). `replace` absent = no replace row; `'disabled'` keeps it greyed.
- Placement (`FindBar`, `use-find-room.ts`): under 30rem of pane the widget spans it, the field shrinks to 6rem, then
  the count goes (`sr-only`). While open, the scroller gets a blank band of the widget's height: its inline
  `padding-top`, and `scroll-padding-top`, which `coveredTop` reads. At the very top the text slides down by it;
  scrolled, `scrollTop` makes up for it and nothing moves. `reveal` and a target's first match on screen count what is
  behind the widget as off screen. The message ("Replaced 12") goes with the next key, wherever it is pressed.
- Targets: core's `editorFindTarget` (`editor/find-editor.ts`, TipTap: the `FindHighlights` plugin in `NoteEditor`'s
  base list, decorations `renshi-find`/`-current`/`-range` styled in `note-prose`; Replace = one transaction with
  `closeHistory`, Replace all = one transaction, both tagged `REPLACE_META`) for Notes and markdown artifacts
  (`ArtifactDocument`, never over the Comments panel: beside it, or above it under 36rem (`useFind`'s `bottom`); replace `disabled` while the agent writes or a version
  is shown). The editor's side stays with the TipTap stack so this feature never imports TipTap or the editor.
- The code editor's target (`components/code-editor/find-target.ts`, CodeMirror) works the same way, replace included.
- `useDomFind` (`use-dom-find.ts`, CSS Custom Highlight API over `[data-find-block]`s, skipping `[data-find-skip]`) for
  a folder's code / JSON / CSV (`ArtifactFileViewer`, no replace). Images, PDFs: none.
- Tokens `find` / `find-foreground` (mixes in oklab, `@renshi/design` theme.css; the `::highlight` rules in `globals.css`); comments stay amber, find takes the fill where
  both meet. The row stays open between artifacts and files; changing tab, session or collapsing the workspace closes
  it.
- Undo: Edit › Undo / Redo are core's own menu items (`installMenu`'s `history`): a focused page or DevTools gets
  `webContents.undo()`, else the renderer gets `edit-history`: `forwardToFind('undo' | 'redo')` (right after a
  replacement, until that field is typed in again) → the document's undo, else the focused editor's (TipTap or the code editor), else
  `system.editHistory` (main undoes the focused field natively).
- Why not `beforeinput`: Chromium sends no historyUndo to an input with nothing of its own to undo (and undoes another
  element's step through the frame-wide stack). `FindBar` also handles ⌘Z / ⇧⌘Z / Ctrl+Y in its fields.
- The agent's writes and versions load through `loadWithoutHistory`
  (`src/features/agent-artifacts/renderer/artifact-editor.ts`: not an undoable step, history reset).
- Comments survive replacements: `ArtifactDocument` maps each unresolved passage through a replace / undo / redo
  transaction (`followPassages`, widened to a replacement across its edges), re-derives its anchor (`quoteAnchor`) and
  saves it (`comments:update` `anchor`); undo / redo put back exactly the anchors of a state seen around a replacement
  (snapshots by `doc.eq`).
- Shortcuts moved for it: Open changes is ⌃⇧G on macOS; ⌥⌘W (Close chat) and ⌥⌘L (list on the side / on top) mean
  Whole word and Find in selection while a find field has the focus: their handlers call
  `forwardToFind('whole-word' | 'in-selection')` first (it never lets those keys fall through from a find field), and
  `FindBar`'s own keydown matches `event.code`. Tooltips on the row's controls are an accepted exception to the
  no-tooltip rule.

## Seams

- `shared/`: `FindCommand` (types only), composed into `AppCommand` by core.
- `renderer/`: `FindBar` (`docked` for the browser's `BrowserFindBar`, which stays with the browsers), `useFind`,
  `useDomFind`, the matching helpers a target needs (`matchBlock`, `FIND_LIMIT`, `NO_RESULT`, `reveal`, `coveredTop`, `countLabel`,
  `FindTarget`, `FindResult`, `TextMatch`), the host registry (`registerFindHost`, `findHost`, `setFindScopeHidden`,
  `forwardToFind`, `setFindMemory`). `FindMarks` and the memory's internals stay inside.
- No main side: the menu items and their state stay core menu code; `system.setFindAvailable` stays in the core
  `system` contract.
- Tests (`renderer/find.test.ts`, Node): patterns, replacements, histories, the host registry with a stubbed window.
