# Artifacts tab UI

Kept deliberately plain. The model (writing, versions, comment anchors and states): `../CLAUDE.md`.

## The panel

- `ArtifactsPanel` holds what every layout shares: what is open in each folder (`openPathOf`: a file, a folder inside
  it, or "" for the folder itself; until one is picked `defaultFile`: a top-level README.md / index.md, else the first
  top-level markdown file, else the first file, else the folder itself), the Comments panel toggle, the version
  history, the dialogs and the actions. Empty state: a "Draft test cases" CTA, offered through the tab context's
  `draftCommand`.
- The actions sit in `DetailHeader`, the same in every layout: Comments (icon + unresolved count, `aria-pressed`,
  localStorage `renshi:artifact-comments`), Attach, ⋯ with Rename / Copy path / Version history… / Show in Finder /
  Delete. Attach, Copy path and Show in Finder act on what is open; Rename and Delete on the artifact, then reading
  "Rename folder" / "Delete folder". Paths use the OS's separators (`pathInFolder`).

## Layouts

- Three shapes (`listLayout`, computed by `WorkspacePanel` from its width): a session whose only artifact is a document
  shows it alone (`AgentArtifactView` = `DetailHeader` + body, no list, no toggle); **tree** (the default) or
  **strip**. Under 500 px of workspace the strip is forced and the toggle hidden. The choice is localStorage
  `renshi:list-layout`, shared with Uploads, switched by `ListLayoutToggle`, ⌥⌘L / Ctrl+Shift+L and the palette.
- Tree: `ListDetail` with `ItemTree` (artifacts at the first level, a folder artifact unfolding its files in place,
  every row 28 px at every depth). A folder row opens like a file, showing `FolderSummary`, and folds when clicked
  again or on its chevron. Trailing marks only (`ItemMarks`): unresolved comments, paperclip, agent dot. Every row drags
  to the composer. Keys: `role="tree"`, roving tabindex, arrows fold, Home/End, type-ahead, ↵/Space, F2 renames.
- Strip: `ItemStrip` (pills, double-click / F2 renames, ← → move, ↓ to the files) then, for a folder, `ItemFileStrip`
  (a folder button, top-level files as buttons, each top-level folder a chip with a `DropdownMenu`; ↑ back to the
  pills). The header has no line under it. Beside the tree it has no title (the selected row names it; F2 or ⋯
  renames): the actions alone. In the strip, with a file or folder inside a folder open, it is titled by its name alone.

## The body

- `AgentArtifactBody`: `ArtifactDocument`, a folder's `FolderSummary`, an app folder's `AppPreview` (apps), or the
  folder's open file in `ArtifactFileViewer` (md as a document, code/JSON in `CodeLines`, CSV in `CsvTable`,
  images/PDF, a player for the videos and sounds the window can play (`src/shared/core/media.ts`); no comments on non-markdown files). Its own `ErrorBoundary`, reset by another file or the agent's
  next write, keeps the list usable when a file cannot be shown.
- A markdown artifact is a Notes page: core's `NoteEditor` in markdown mode, editable, autosaved 600 ms after a real
  edit, reloaded when the agent writes (read-only while `writing`). Its images,
  videos and sounds load from beside the file, inside the artifact, over renshi-artifact:// (`artifactMediaSrc`, the one
  gate; tried again when the agent writes). Nothing loads from the web, whose address could carry the user's data out: it
  reads as a link, as in the chat.
- A save writes only what was edited (`src/renderer/src/editor/CLAUDE.md`, Saving markdown): `source` is made each time
  a body is put in the editor (opening, the agent's write, a version, a restore), and `flush` sends nothing when its
  text is the last one read or saved (`baseline`), so an edit undone gives the file back as it was. `ArtifactStatusBar`
  shows the conflict notice ("Restore mine") and a version being viewed; `ArtifactVersionsDialog` lists versions with
  View (read-only) / Restore.
- Find and replace in a document follows core's find (`src/features/find/CLAUDE.md`) and moves the comments'
  passages with it (`followPassages`; undoing a table move leaves them alone).

## Comments

- Like Google Docs: selecting text shows "Comment" in the bubble menu (⌘⌥C). Passages are highlighted by inline
  decorations (`artifact-editor.ts`, the `artifact-prose` utility in `editor/tiptap.css`), never marks; resolved ones
  are not highlighted.
- On a commented link the plain click opens the thread (`commentAt`, `claimsClick`; the link's icon counts as its first
  character, the rest of the link still opens); ⌘/Ctrl-click and the link's card open the link.
- One thread at a time opens in a `Popover` anchored to its passage. `ArtifactCommentThread` is the same card there and
  in `ArtifactCommentsPanel`, the side panel on the right: hidden by default; beside the page from 672 px, else laid
  over it (under 576 px, starting below the find widget and its callout while Find is open); all threads in document order, a Resolved toggle; clicking one scrolls to its passage.
- An artifact comment's "Add to chat" picks its chat like any capture: `src/renderer/src/chat/CLAUDE.md`.
