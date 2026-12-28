# The Files tab

`tab.tsx`: `ListDetail` with `FileList` beside `ProjectFilePage`, the selected file on the page every tab shares
(`src/features/files/CLAUDE.md`). Under 500 px the list fills the tab. `FilesTabContext` adds the session folder's git
`status`, polled by the core.

## Before the first message

On the new session page (`SessionMeta.draft`, docs/adr/0009) the tab shows the folder the draft starts from, read-only:
`FileList`, `FileTree` and `FileMenu` get no `onCreate`, `onRename`, `onDelete` (no +, no New, Rename or Delete, F2
and Delete do nothing), the page no Rename, Delete or media, and `FilePage`'s `readOnly` badge says "Read-only until the
first message". Main refuses the writes too (`ProjectFilesHost.draft`). Sent, the same tab becomes writable. A
separate copy chosen closes the pill (`src/renderer/src/sessions/use-draft-place.tsx`).

## The list

- `FileList`: the search field, Collapse all, the layout menu, over `FileTree`. The tree lists the session's folder one
  open folder at a time (`useFolders`: again when the uncommitted files change or a document's media was added, `listFoldersAgain`; the open folders are kept until Renshi
  quits; the selected file's open by themselves). `listed` (main) is the one rule of what it and its search show: never
  `.git`, `.DS_Store`, nor Renshi's files folder at the top. Gitignored entries are greyed; files git says were deleted
  keep a struck row that opens nothing (`withDeleted`).
- One mark a row (`fileMark`): the agent writing, unsaved, open comments, the git letter; on a closed folder unsaved, the
  comments added up, or a ring for changes (`folderMarks`). The rest is in the row's tooltip (`fileFacts`).
- A folder picked in the path's menus opens in the tree, which shows and takes the keyboard (`shownFolder`).

## New, Rename and Delete

`use-entry-actions.ts`. New file and New folder: the list's + (in the folder of the row with the keyboard, a file's
folder, else the open file's, else the top), a folder's menu (inside it), the room under the rows (the top). The name
is typed in a draft row (`withDraft`: first among the folder's files or folders); a path makes the folders on the way.
A file made opens with the caret in it (`focusText`); a folder made takes the keyboard.

Rename and Delete come from a row (its menu, F2, Delete or Mod+Backspace; never a struck row) or the page's ⋯. The unsaved
edits of the file, or of any file under the folder, are asked about first (`askToSave`, `underPath`).
- Rename: the name is typed in the row (`NameField`, Files' name rule `projectFileHidden`), or in the page's header when
  ⋯ asked while the tree is not on screen. The open files and the selection follow (`OpenFiles.renamePrefix`); the
  renamed row takes the keyboard once listed (`useFocusRequest`). Comments stay with the old path.
- Delete: `DeleteFileDialog` over the pane, Cancel focused; then main's `trash` (never for good). The open page of what
  went closes; the keyboard stays on the struck row or goes to its neighbour. A refusal is a toast.

## Copy and Paste

With files, between the list and the file manager (`FileList`'s `copy` and `paste` events: Mod+C / Mod+V are the Edit
menu's roles; a text field keeps its own). Copy: the row with the keyboard or a row's menu, what is on disk, through main
(`copy`). Paste: the files copied (`pastedFiles`; the menus' Paste: main's `copiedFiles`, disabled with none), into the
row's folder, a file's folder or the top (`pasteFolder`); the list's root takes the keyboard when the room under the rows
is pressed. Nothing while searching. Then the folder opens and the first pasted row takes the keyboard; a refusal is a
toast. Never a move, never a replacement: main names a clash "copy" (`main/paste.ts`).

## The open files

- `session-files.ts` `sessionFiles(id)`: the session's set of `OpenFiles` (saved by hand), kept while other tabs and
  sessions show, let go when the session is deleted. What is open or edited is watched on disk, at the version shown;
  a picture, PDF or player on screen too (`useMediaVersion`: its address changes with the file).
- Unsaved edits are copied by main a second after they are typed at most (`keepUnsaved`). A window that starts over (a
  crash, a reload, the power) has them back as the session opens: the Files pill and a toast say so (`tellRestored`),
  and a file that changed meanwhile is the usual conflict.
- A link in a document to a project file opens it here (`openFileLink`: the first file it may mean that is there), also
  from Artifacts, which the workspace hands it to (`ArtifactsTabContext.openFileLink`).
- `open-file` (session channel) may name a `line`, shown once with the caret there (a document or a table then shows its
  source), or a `folder`, opened in the tree: `TabSelection.goTo`.

## Closing with unsaved edits

`askUnsaved(sessionIds?)` asks (`askToSave`: Save all, Don't save, Cancel) and answers whether what holds the files may go. A file
that could not be saved keeps it, and is shown with the reason. It is asked:

- when Close is pressed on a file deleted on disk, for that file;
- when the Files pill closes (`WorkspaceTabEntry.mayClose`);
- before a session, or a project with its sessions, is deleted, where the file outlives the session: a separate copy or
  a No project folder goes with it, which the confirmation says instead (App's `unsavedSettled`);
- before the window closes or the app quits or restarts (`src/renderer/src/screens/use-leaving.ts`, asked by main's
  `Leaving`, `src/main/shell/CLAUDE.md`).
