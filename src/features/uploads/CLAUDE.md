# Uploads

Files, folders and long texts the user gives the agent. Each one is an **Upload** (`GLOSSARY.md`): an Attachable of kind
`upload`, copied into `<session files folder>/uploads/<time>-<id>/` next to its `upload.json` (`from` = the original
path), attached to the chat's next message, and listed in the Uploads tab (⌘⇧U) once a message carried it. A file or
sub-folder of an uploaded folder attaches on its own as an **UploadRef** (kind `upload-ref`, one message only, a path
into the copy, never a copy of its own).

## Ways in

All give the same pill in the composer:
- paste (`pasteUploads`, renderer): files and images; a text over `LONG_PASTE_CHARS` (2,000) or `LONG_PASTE_LINES` (12)
  folds into a pill named by its first words, "Error: locator.click… · 42 lines" (`pastedTextTitle`; undo or the same
  paste again unfolds it: composer); files copied in the file manager come from `clipboardPaths` (Chromium only sees their
  icon; Office apps' picture next to their text is ignored, the text is what was copied). mod+shift+V always pastes
  plain text (core: `use-file-attach`, `MessageEditor`).
- drop from the OS: paths through the preload's `filePath` (`webUtils.getPathForFile`), bytes when there is none
  (`filesToItems`; Chromium's "image.png" gets an OS-style screenshot name).
- an app's item that is a file (`AppItemData.file`, SDK 1.4): its bytes, through the apps' `attachItem`
  (`src/features/apps/renderer/items/CLAUDE.md`), never a path.
- the paperclip's "Upload from computer…" (`pick`) and "Screenshot the page" (`screenshot`, chats with a profile:
  the browser on screen, else the chat's current page; it never opens a browser).

## Seams

- `shared/`: `Upload`, `UploadRef`, `UploadItem` (a path, bytes, or a text), the limits and helpers (`uploads.ts`:
  100 MB a file, 5,000 files / 500 MB a folder, `MESSAGE_IMAGES_MAX` 10 images a message, the image sizes the agents
  take) and the IPC contract `uploadsContract` (`window.api.uploads`). Its `file` arguments are a path inside an
  uploaded folder, "/"-separated. No event: uploads reach the renderer in the session's `artifacts` event, like every
  Attachable.
- `main/SessionUploads`: one per `Session` (`session.uploads`), a session slice. The session provides `UploadsHost`:
  `attachables` (the core ledger seen through `upload` and `upload-ref`: `UploadsLedger`, a `Pick` of core's
  `AttachablesView` = list, add to a chat's next message, changed, `require` (one only a sent message still holds
  included), `attachedTo`, `wasSent`, `delete`, `folder` for a new upload or ref), and `images` (an `ImageCodec`: Electron's `nativeImage` in the app, a fake in the tests). Its
  `deleted` hook takes the unsent refs into a deleted folder upload along.
- `main/` writing (`write.ts` `writeUploads`): a folder is walked first (`planFolder`: links never followed,
  `UPLOAD_SKIPPED_NAMES` and unreadable entries go to `leftOut`, the first 50 kept), so one over the limits copies
  nothing (`too-large`); a file over `UPLOAD_MAX_BYTES` or unreadable keeps a record with `problem`. Images
  (`images.ts`): the extension is corrected to the bytes' real type, a picture larger than the agents take is scaled
  down (`image.resizedFrom`); `fitForAgent` scales one for a message in memory (Claude's provider calls it as
  `imageForAgent`). `imageHeader` reads a type and size without decoding, for the images tools return (core).
- `main/electron.ts`: the only file touching Electron (`electronImages`, `imageForAgent`, `clipboardFilePaths`, read
  per OS as described there; `writeClipboardFiles` for the Files tab's Copy: the formats of `main/clipboard-formats.ts`,
  Windows through platform's `copyFilesToClipboard`).
- `main/uploadsHandlers`: main's side of the contract, registered by `main/index.ts`; it gets the open session's (or
  the chat's session's) uploads, the dialogs, the chat's page screenshot, `shell.openPath` / `showItemInFolder`,
  `readFileContent`, the file manager's name and `track` (`files_attached`).
- `main/` agent text: `uploadPrompt` (folder / text / file; an image says it is also inline unless the message has more
  than `MESSAGE_IMAGES_MAX`, then every image goes as a path only) and `uploadRefPrompt`, through `uploadKind` /
  `uploadRefKind`.
- `renderer/`: `uploadsTab` (the Uploads tab's `WorkspaceTabEntry`, there once an upload was sent; its shape single /
  tree / hidden is the one the workspace computes for Artifacts; the list is searched by name like Artifacts'),
  `UploadsPanel` (the file open in each folder kept per session, `perSession`) → `UploadView` (a folder unfolds its
  copy, every file and sub-folder drags or attaches as a ref; type, size, pixels, time and paths in "Technical details"
  at the bottom) → `UploadFilePage` (the shared page of a file, `src/features/files/CLAUDE.md`: read-only, no comments, a picture
  opening in full), also in `UploadPreviewDialog` (what an upload pill opens, through its kind's `open` /
  `pill.Preview`; a sent folder opens the tab instead).
- `useLeftOutNotice` shows `UploadLeftOutDialog` once for a folder added from this composer whose copy left out more
  than the OS's own files (`notableLeftOut`); every other upload lands without a word. `UploadAttachmentDetails` is
  the pill's card ("Insert as text" for a pasted text).

## Rules the code keeps

- Every upload goes to the agent as its path; images also go natively while a message carries at most
  `MESSAGE_IMAGES_MAX` (core `chat.ts` `messageImages`; Claude as base64 blocks scaled to `CLAUDE_IMAGE_MAX_SIDE`,
  Codex as `local_image`, Copilot as attachments the model's vision allows).
- An upload with a `problem` is struck through and left out of the message ("not sent: too large").
- Single-use: one taken off unsent is swept after the next message or at launch; only sent ones are listed (tab,
  paperclip, @). Not chat-bound: a sent upload's pill pasted elsewhere stays a pill. A ref is chat-bound.
- "Open" uses the default app only for `OPENABLE_EXTENSIONS` (features/files), never programs nor a folder itself.
- Paths given by the renderer never leave the copy (`uploadPartPath`, `keptFile`).

## Its Attachable kinds

`uploadSharedKind` / `uploadRefSharedKind` (shared), `uploadKind` / `uploadRefKind` (main: folders `uploads` and
`upload-refs`, the prompts, an upload's image) and `uploadRendererKind` / `uploadRefRendererKind` (renderer: label,
icon, summary from `uploadFacts`, thumbnail, the image served over `renshi-artifact://`, where the pill shows it; in the
paperclip only once sent, `selfDescribing` (its own icon, no kind label), `open` = `'preview'` (`pill.Preview` =
`UploadPreviewDialog`) or `'reveal'` for a sent folder, `inlineText` = a pasted text's "Insert as text"). The
struck-through pill reads the shared `withheld`. Core lists them in its three kind registries, which this folder never imports.

## Still outside this folder

The Uploads tab's id, label and default slot (shared/core/workspace-tabs.ts) and `SHORTCUTS.showUploads`; the drag types
(`UPLOAD_PART_DRAG_TYPE` in `lib/artifacts.ts`) and the composer's drop / paste wiring (`use-file-attach`,
`MessageEditor`, `Chat.tsx`); the preload's `filePath`. `folderEntries` is in features/files (shared with agent
artifacts).
