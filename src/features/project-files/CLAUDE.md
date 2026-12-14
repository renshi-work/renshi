# Project files

The files of the folder a session works in (its separate copy or the project folder), and the app repository's: the
Files tab of the session workspace, the composer's @ search, and a file or folder handed to the agent as a **FileRef**
(kind `file-ref`: a path, never a copy).

## Behaviour

- Files tab: `FileTree` lists the session's folder one level at a time (folders first, `.git` / `.DS_Store` hidden,
  gitignored entries greyed through `git check-ignore`, changed files with their git letter and colour, a dot on a
  closed folder holding one; open folders are listed again when the uncommitted files change); `FileViewer` shows the
  selected file read-only (`CodeLines`, highlighted under `HIGHLIGHT_LIMIT`; binary and over 1 MB files are not shown),
  its size, "Diff" when it has uncommitted changes (reveals it in Changes) and "Open with the default app". Rows drag
  onto the composer (`PROJECT_FILE_DRAG_TYPE`, the path relative to the folder) and become a FileRef.
- A Markdown file under `HIGHLIGHT_LIMIT` opens formatted (`MarkdownContent` with `html`: raw HTML sanitised, images
  only links, front matter as a `yaml` block); a header button switches to the source, reset for each file.
- @ search (`searchProjectFiles`): `git ls-files --cached --others --exclude-standard` of the session's folder, else a
  breadth-first walk (links not followed, at most 20,000 files), plus the folders holding them, then the app
  repository's under its name; `.git`, `.renshi`, `.context`, `node_modules`, `.DS_Store` never offered. A folder's list
  is reused for 10 s while the user types. Ranked by `mentionRank` (shared/core/mentions.ts), then shorter paths, files
  before folders; a query ending in "/" lists that folder's own contents. 8 results.
- A FileRef is single-use (swept when taken off unsent) but not chat-bound: a path is a path, so its pill pasted into
  another chat stays a pill. Attaching the same path twice to one message gives the same ref. Its pill opens the file
  in Files when it is inside the session's folder (the app repository's are not listed there). The agent reads
  "File of the project: …" with its path (`fileRefPrompt`).

## Seams

- `shared/`: `FileRef`, `FileMatch`, `DirEntry`, `fileRefSharedKind` / `isFileRef`, and the IPC contract
  `projectFilesContract` (`window.api.projectFiles`, in `CONTRACTS`, all `invoke`): `search(chatId, query)`,
  `attach(chatId, path)` (absolute path), `list(sessionId, path)`, `read(sessionId, path)`, `open(sessionId, path)`
  (paths relative to the session's folder, refused when they leave it).
- `main/SessionProjectFiles` (`session.projectFiles`), behind `ProjectFilesHost`: the ledger seen through `file-ref`
  (`ProjectFilesLedger`: `list`, `add`, `changed`, `attachedTo`, `folder` for a new ref, where its `ref.json` goes), the
  session's `cwd` and its project's app repository. No session hooks.
- `main/search.ts` (`searchProjectFiles`, `projectFileLabel`), `main/list.ts` (`listDir`, core's `runTool` from
  `main/platform/git.ts`), reading through features/files' `readFileContent` / `insideFolder`.
- `main/projectFilesHandlers`: main's side of the contract, registered by `main/index.ts` with the session's or chat's
  slice and Electron's `shell.openPath`.
- `main/` kind: `fileRefKind` (folder `file-refs`, `fileRefPrompt`, the file itself in the file manager).
- `renderer/`: `filesTab` (`FilesTabContext` adds the session folder's git `status`, polled by the core), `FileTree`,
  `FileViewer`, `fileRefRendererKind`, `projectFilesClient`, `PROJECT_FILE_DRAG_TYPE` (core's `MessageEditor` and
  `use-file-attach` accept it; `Chat.tsx` attaches what lands).
- `renderer/view.ts`: `canRenderMarkdown`, `markdownPage` (front matter as a code block).
- Tests (Node): search and labels on a folder outside git, the slice (attach, refusals, listing, reading), the
  handlers and `view.ts`.

## Still outside this folder

The Files tab's id, label and default slot (shared/core/workspace-tabs.ts); the @ menu itself (core `use-mentions`,
`MentionMenu`, `Chat.tsx`); the git status letters and colours (`STATUS_LETTER` / `STATUS_TONE` come from features/changes).
