# Project files

The files of the folder a session works in (its separate copy or the project folder), and the app repository's: the
Files tab of the session workspace, the composer's @ search, and a file or folder handed to the agent as a **FileRef**
(kind `file-ref`: a path, never a copy).

## Behaviour

- The Files tab, its page and the unsaved edits: `renderer/CLAUDE.md`.
- Right-click (`FileMenu`): New file, New folder, Paste (a folder), Attach to chat, Rename, Copy, the paths, Show diff,
  Open in ▸, Show in the file manager, Delete.
  Rows drag onto the composer (`PROJECT_FILE_DRAG_TYPE`, the path relative to the folder) and become a FileRef.
- The list's search (`find`, `findProjectFiles`): the @ search's files and ranking, the session's folder only, no folders,
  at most 200; letters merely in order along a path only when nothing holds the query.
- @ search (`searchProjectFiles`): `git ls-files --cached --others --exclude-standard` of the session's folder, else a
  breadth-first walk (links not followed, at most 20,000 files), plus the folders holding them, then the app
  repository's under its name; `.git`, `.renshi`, `.context`, `node_modules`, `.DS_Store` never offered. A folder's list
  is reused for 10 s. Ranked by `mentionRank` (shared/core/mentions.ts), then shorter paths, files
  before folders; a query ending in "/" lists that folder. 8 results.
- A FileRef is single-use (swept when taken off unsent) but not chat-bound: its pill pasted into another chat stays a
  pill. Attaching the same path twice to one message gives the same ref. Its pill opens the file
  in Files when it is inside the session's folder. The agent reads
  "File of the project: …" with its path (`fileRefPrompt`).

## Editing, main side

- `readText` gives the text with "\n" endings and no BOM, and a `version` (sha256 of the bytes; of size and time over
  1 MB), or says why not: binary, too large (then with its first part), missing, or text that is `readOnly` (`encoding`: not UTF-8, `protected`:
  `.git` or Renshi's files folder at any depth, by name or link; `permission`); `linkedTo`: where the file really is, when a link leads out of the session's folder.
- A save never follows a link out of the folder that was not there when the window was last given the file
  (`shownAt`): it says so, and opening the file again shows where it leads. No folder is made outside the session's.
- `write` saves only over `base`; else nothing is written and `disk` comes back. The BOM and endings are put back
  (`withEndingsOf`, line by line in a file that mixes them). Temp file beside the real file (links kept), mode, fsync, a
  last look, then rename: never half a file. No in-place fallback on Windows: an error after 1.5 s. A rename cuts hard
  links and drops extended attributes.
- A save built on this session's own last save's base is no conflict (`ProjectFileEdits.follows`), until anything else is
  seen on disk. Reads and saves of one file take turns across sessions (`inTurn`). `base` null creates, never replaces.
- Nothing is written in a draft (`ProjectFilesHost.draft`), nor once the folder is gone (a save would make it again).
  The first save marks the session (`filesEdited`): a blank one is then not moved nor cleaned up.
- `UnsavedFiles` (`src/features/files/main/unsaved.ts`): copies of the window's unsaved edits with what they start from, under the app's
  data folder, never in the project, gone with the session (`keepUnsaved`, `unsaved`). A blank session with one is not moved.
- `watch`: `ProjectFileWatch` stats the given files every 500 ms (not `fs.watch`) and reads one only
  when its stat moved. `fileChanged` tells a new version, `writing` until 2 s without another or the turn's end (no
  other chat working), `by: 'agent'` when a chat worked since the last look. A deletion is told at the second look. Own
  saves are not told. `watch` takes the version the window shows, so a change since its read is told too.
- `mergeEdits` (features/files/shared, "Keep both"): null when edits overlap or touch.
- `main/entries.ts`: create (folders on the way), rename in its folder, trash only (never for good); `main/paste.ts`:
  copies from anywhere, "name copy" on a clash, within uploads' limits, no nested `.git`. Each marks the session.
- `addMedia`: a copy in `media/` beside the document (`src/features/files/CLAUDE.md`), never in `.git` or `.renshi`; one
  made marks the session (`edited`).
- Pictures, videos, PDFs: `projectFileUrl` (core's `lib/artifacts.ts`) → `renshi-artifact://project/…`, through
  `SessionProjectFiles.servedFile`: the real path stays in the folder (unlike `insideFolder`), never `.git` or `.renshi`.

## Comments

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
  `readText`, `write`, `addMedia`, `create`, `rename`, `trash`, `paste`, `copy`, `watch`, `keepUnsaved`, `unsaved`, `comments`, `addComment`,
  then `PageCommentCalls` (paths relative to the session's folder, refused when they leave it).
- `main/SessionProjectFiles` (`session.projectFiles`), behind `ProjectFilesHost`: the ledger seen through `file-ref`
  (`ProjectFilesLedger`; `folder`: a new ref's), the
  session's `cwd`, its project's app repository, `agentWorking`, the events, the session file's `fileComments` and `save`. Session hooks: `beforeSend`, `turnEnded`, `dispose`.
- `main/edits.ts`, `main/watch.ts`, `main/disk.ts` (reading, versions, protection); `main/search.ts` (`searchProjectFiles`, `projectFileLabel`), `main/list.ts` (`listDir`, core's `runTool` from
  `main/platform/git.ts`), reading through features/files' `readFileContent` / `insideFolder`.
- `open` (Default app) takes documents and data only, by where a link really leads (`isOpenableFile`), never a program.
- `main/projectFilesHandlers`: main's side of the contract, registered by `main/index.ts` with the session's or chat's
  slice and Electron's `shell`.
- `main/` kind: `fileRefKind` (folder `file-refs`, `fileRefPrompt`, the file itself in the file manager).
- `renderer/`: `filesTab`, `askUnsaved`, `sessionFiles`, `openFileLink`, `fileRefRendererKind`, `projectFilesClient`, `PROJECT_FILE_DRAG_TYPE` (core's `MessageEditor` and
  `use-file-attach` accept it; `Chat.tsx` attaches what lands).

## Still outside this folder

The Files tab's id, label and default slot (shared/core/workspace-tabs.ts); the @ menu itself (core `use-mentions`,
`MentionMenu`, `Chat.tsx`); the git status letters (`STATUS_LETTER`, features/changes; `FileMark` has its own colours).
