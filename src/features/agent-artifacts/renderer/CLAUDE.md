# Artifacts tab UI

Kept deliberately plain. The model (writing, versions, comment states): `../CLAUDE.md`. The page of an open file, its strip, its
comments: `src/features/files/CLAUDE.md`.

## The panel

- `ArtifactsPanel` holds what every layout shares: what is open in each folder (`openPathOf`: a file, a folder inside
  it, or "" for the folder itself; until one is picked `defaultFile`: a top-level README.md / index.md, else the first
  top-level markdown file, else the first file, else the folder itself), the dialogs and the header's actions. A file
  deleted while it held unsaved edits stays open (its strip: Save it again, Close). Empty state: a "Draft test cases"
  CTA, offered through the tab context's `draftCommand`.
- What is open shows on one of three bodies under the same `FileHeader`: a file on `ArtifactFilePage`, a folder's
  `FolderSummary`, an app folder's `AppPreview` (apps; its key's line under the header, Install app before the icons).
  An `ErrorBoundary`, reset by another file or the agent's next write, keeps the list usable.
- The path is the artifact, the folders (each opens a menu of its files), the file; a title alone renames on a click.
  Attach, Copy path and Show in Finder act on what is open; Rename and Delete on the artifact, then reading "Rename
  folder" / "Delete folder". Paths use the OS's separators (`pathInFolder`).
- With none picked the newest shows, and stays while others are written: none takes its place under the user. A row's
  right-click menu in the tree has ⋯'s entries for that row (`rowMenu`).
- Two seconds on screen count as having seen the artifact's latest state (`seen`).

## Layouts

- The shapes (`listLayout`, computed by `WorkspacePanel` from its width): a session whose only artifact is a file shows
  it alone (no list, no menu); **tree** (the default), **strip**, or the open artifact with the list hidden. Under
  500 px of workspace the strip is forced. The choice, its menu and its shortcut:
  `src/renderer/src/workspace/list-tab/CLAUDE.md`.
- Tree: `ListDetail` with `ItemTree` (artifacts at the first level, a folder artifact unfolding its files in place,
  every row 28 px at every depth). A folder row opens like a file and folds when clicked again or on its chevron.
  Trailing marks only (`ItemMarks`): unresolved comments, paperclip, agent dot. Every row drags to the composer. Keys:
  every tree's, and F2 renames.
- Strip: `ItemStrip` (pills, double-click / F2 renames, ← → move, ↓ to the files) then, for a folder, `ItemFileStrip`
  (a folder button, top-level files as buttons, each top-level folder a chip with a `DropdownMenu`; ↑ back to the
  pills). Under it the path is the open file's name alone.

## A file

- `artifact-files.ts` is the tab's `FilesAdapter`: saved 600 ms after an edit, a file's `mtime` as its version. A save
  the agent was ahead of is refused by main, which keeps the user's text as a version; the strip then asks.
  `ArtifactFilePage` tells the page what the agent does (`updatedAt`, `writing`).
- The artifact on screen stays while it holds unsaved edits, also once the agent took it away (`held`): its strip offers
  Save it again and Close, which asks. Restoring a version first keeps what could not be saved, or restores nothing.
- Every text file is edited, commented and versioned, whatever its type. `ArtifactVersionsDialog` lists versions with
  View (shown on the page, read-only) / Restore.
- A document's images, videos and sounds load from beside the file, inside the artifact, over renshi-artifact://, and
  are tried again when the agent writes. Nothing loads from the web, whose address could carry the user's data out: it
  reads as a link, as in the chat. Media pasted or dropped is copied beside it (`addMedia`, markdown only).
- A link to a file opens it: another artifact here, a project file in Files (`openFileLink` of the tab's context).
- Comments: like Google Docs, in a popover at the passage or the line and in the Comments panel. One made goes to a chat
  like any capture ("Add to chat": `src/renderer/src/chat/CLAUDE.md`).
