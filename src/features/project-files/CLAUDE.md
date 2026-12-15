# Project files

The files of the folder a session works in (its separate copy or the project folder), and the app repository's: the
Files tab of the session workspace, the composer's @ search, and a file or folder handed to the agent as a **FileRef**
(kind `file-ref`: a path, never a copy).

## Behaviour

- Files tab: `ListDetail` with `FileList` (the search field, Collapse all, the layout menu, over `FileTree`) and
  `FileViewer`, the selected file read-only (`CodeLines`, highlighted under `HIGHLIGHT_LIMIT`; binary and over 1 MB files
  are not shown). Under 500 px the list fills the tab.
- The tree lists the session's folder one open folder at a time (`useFolders`: again when the uncommitted files change;
  the open folders are kept until Renshi quits; the selected file's open by themselves). `listed` is the one rule of what
  it and its search show: never `.git`, `.DS_Store`, nor Renshi's files folder at the top. Gitignored entries are greyed;
  files git says were deleted keep a struck row that opens nothing (`withDeleted`).
- One mark a row (`fileMark`): the agent writing, unsaved, open comments, the git letter; on a closed folder unsaved, the
  comments added up, or a ring for changes (`folderMarks`). The rest is in the row's tooltip (`fileFacts`). `FileStates`
  carries what is known; `unsaved`, `writing` and `comments` are empty until Files edits and comments.
- Right-click (`FileMenu`): Attach to chat, the paths, Show diff, Open in ▸, Show in the file manager. Rows drag
  onto the composer (`PROJECT_FILE_DRAG_TYPE`, the path relative to the folder) and become a FileRef.
- The list's search (`find`, `findProjectFiles`): the @ search's files and ranking, the session's folder only, no folders,
  at most 200; letters merely in order along a path only when nothing holds the query.
- @ search (`searchProjectFiles`): `git ls-files --cached --others --exclude-standard` of the session's folder, else a
  breadth-first walk (links not followed, at most 20,000 files), plus the folders holding them, then the app
  repository's under its name; `.git`, `.renshi`, `.context`, `node_modules`, `.DS_Store` never offered. A folder's list
  is reused for 10 s while the user types. Ranked by `mentionRank` (shared/core/mentions.ts), then shorter paths, files
  before folders; a query ending in "/" lists that folder's own contents. 8 results.
- A FileRef is single-use (swept when taken off unsent) but not chat-bound: a path is a path, so its pill pasted into
  another chat stays a pill. Attaching the same path twice to one message gives the same ref. Its pill opens the file
  in Files when it is inside the session's folder (the app repository's are not listed there). The agent reads
  "File of the project: …" with its path (`fileRefPrompt`).

## Editing (main side; the tab does not use it yet)

`readText` and `write` fit features/files' `FilesAdapter` as they are.

- `readText` gives the text with "\n" endings and no BOM, and a `version` (sha256 of the bytes; of size and time over
  1 MB), or says why not: binary, too large (then with its first part), missing, or text that is `readOnly` (`encoding`: not UTF-8, `protected`:
  `.git` or Renshi's files folder at any depth, by name or link; `permission`).
- `write` saves only over `base`; else nothing is written and `disk` comes back. The BOM and endings are put back
  (`withEndingsOf`, line by line in a file that mixes them). Temp file beside the real file (links kept), mode, fsync, a
  last look, then rename: never half a file. No in-place fallback on Windows: an error after 1.5 s. A rename cuts hard
  links and drops extended attributes.
- A save built on this session's own last save's base is no conflict (`ProjectFileEdits.follows`), until anything else is
  seen on disk. Reads and saves of one file take turns across sessions (`inTurn`). `base` null creates, never replaces.
- `watch`: `ProjectFileWatch` stats the given files every 500 ms (no `fs.watch`: its comment says why) and reads one only
  when its stat moved. `fileChanged` tells a new version, `writing` until 2 s without another or the turn's end (no
  other chat working), `by: 'agent'` when a chat worked since the last look. A deletion is told at the second look. Own
  saves are not told. `watch` takes the version the window shows, so a change since its read is told too.
- `mergeEdits` (features/files/shared, "Keep both"): null when edits overlap or touch (no unchanged line between them).
- Pictures, videos, PDFs: `projectFileUrl` (core's `lib/artifacts.ts`) → `renshi-artifact://project/…`, through
  `SessionProjectFiles.servedFile`: the real path stays in the folder (unlike `insideFolder`), never `.git` or `.renshi`.

## Comments (main side; no page shows them yet)

- `ProjectFileComment` = a `PageComment` (`src/features/files/CLAUDE.md`) and its `path`, relative to the session's
  folder. Kept in the session file (`fileComments`), never in the project. Refused: a path that leaves the folder, a
  folder, `.git` and Renshi's files, a file that is not there.
- `addComment` attaches the file's FileRef to the chosen chat's next message (null: a new chat's). Any FileRef of that
  file going out takes its open comments, marked sent (`beforeSend`), on a copy put in the message: the ref the session
  keeps has none, since a sent one can be attached again. The app repository's files take none.
- They stay with the path. A file renamed, deleted or on another branch keeps them: they show again when the path is
  back, and are never moved to its new name nor cleaned up; only the user deletes them, or the session going. Sent
  meanwhile, the prompt says the file is not there (`FileRef.gone`). They outlive the chat and a chip taken off, and keep
  a session from being blank or moved (`sessionMovable`).
- The agent answers with the artifact tools (`ProjectFileComments.located`, `ProjectFileComments.reply`); without them, in the chat.
- Renderer: `useFileComments` (the session store, from `commentsChanged`), `commentCounts` per path for the tree (a path
  that is not there counts too), `pathInSession` for a FileRef's key.

## Seams

- `shared/`: `FileRef`, `FileMatch`, `DirEntry`, `fileRefSharedKind` / `isFileRef`, and the IPC contract
  `projectFilesContract` (`window.api.projectFiles`, all `invoke`; events `fileChanged`, `commentsChanged`): `search(chatId, query)`,
  `attach(chatId, path)` (absolute path), `find(sessionId, query)`, and by `(sessionId, path)` `list`, `read`, `open`, `reveal`,
  `readText`, `write`, `watch`, `comments`, `addComment`, then `PageCommentCalls` (paths relative to the session's folder,
  refused when they leave it).
- `main/SessionProjectFiles` (`session.projectFiles`), behind `ProjectFilesHost`: the ledger seen through `file-ref`
  (`ProjectFilesLedger`: `list`, `add`, `changed`, `attachedTo`, `folder` for a new ref, where its `ref.json` goes), the
  session's `cwd`, its project's app repository, `agentWorking`, the events, the session file's `fileComments` and `save`. Session hooks: `beforeSend`, `turnEnded`, `dispose`.
- `main/edits.ts`, `main/watch.ts`, `main/disk.ts` (reading, versions, protection); `main/search.ts` (`searchProjectFiles`, `projectFileLabel`), `main/list.ts` (`listDir`, core's `runTool` from
  `main/platform/git.ts`), reading through features/files' `readFileContent` / `insideFolder`.
- `main/projectFilesHandlers`: main's side of the contract, registered by `main/index.ts` with the session's or chat's
  slice and Electron's `shell`.
- `main/` kind: `fileRefKind` (folder `file-refs`, `fileRefPrompt`, the file itself in the file manager).
- `renderer/`: `filesTab` (`FilesTabContext` adds the session folder's git `status`, polled by the core), `fileRefRendererKind`, `projectFilesClient`, `PROJECT_FILE_DRAG_TYPE` (core's `MessageEditor` and
  `use-file-attach` accept it; `Chat.tsx` attaches what lands).

## Still outside this folder

The Files tab's id, label and default slot (shared/core/workspace-tabs.ts); the @ menu itself (core `use-mentions`,
`MentionMenu`, `Chat.tsx`); the git status letters (`STATUS_LETTER`, features/changes; the colours here are `FileMark`'s own, readable as small text).
