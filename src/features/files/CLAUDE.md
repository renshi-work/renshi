# Files

File helpers shared by Downloads, Uploads and Artifacts (and the Files tab): sizes, extensions, `OPENABLE_EXTENSIONS`,
safe file names (`sanitizeFilename`, `nameBesideRecord`), `folderEntries`, and in the renderer `FilePreview`, `CsvTable`
and `previewKind`. Also what is the same for the user's comments on any file (below).

## Containment

A relative path that comes from a session file, the renderer or the agent is never trusted: every check sits on
platform's `containedPath` (`src/main/platform/paths.ts`, compared with `path.relative`, so on Windows case does not
matter and another drive is outside).

- `keptFile(dir, file, what?)`: a file of a folder the session keeps (under `.renshi`), links resolved (the agent can
  write there): artifacts, captures, uploads, downloads, test batches (`batchFile`). The `renshi-artifact://` protocol
  goes through it, then checks the real path again as it opens the file.
- `insideFolder(folder, rel)`: the Files tab's project files. It follows links on purpose: in the user's own project
  they are legitimate (pnpm, monorepos). What the protocol serves from there (`servedFile`) does not.

## Comments on a file

Agent artifacts and project files take the same comments. What is the same lives here, below both, so neither feature
imports the other; each keeps its own list (`ArtifactComment` by artifact, `ProjectFileComment` by path), contract and
event.

- `shared/comments.ts`: `PageComment` and its parts (`CommentAnchor`: a passage, lines, the whole file), `SentComment`
  (the copy a message takes), `PageCommentCalls` (the calls on an existing comment, which both contracts extend, so one
  page drives either), `anchorLabel`, `isPending`, `isUnresolved`.
- `main/comments.ts`: `CommentThreads`, over an owner's list: open → sent → resolved by the user only, a user's reply
  opens it again, `takeOpen` for a message going out. Ids are `c-` and 8 hex digits, quoted back by the agent.
- `main/comments-text.ts`: `commentsSection` (the "## Comments" of a message: passage, or line range with its code in a
  block, 30 lines at most) and `anchorBrief` (one line, for the agent's list).
- `renderer/SentComments.tsx`: the card of a sent message's comments.
