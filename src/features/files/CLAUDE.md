# Files

The page of an open file, shared by the Artifacts, Files, Uploads and Downloads tabs, and the file helpers
every process shares: sizes, extensions, `OPENABLE_EXTENSIONS`, safe file names (`sanitizeFilename`,
`nameBesideRecord`), the name rules of Files and Artifacts (`entry-name.ts`), `folderEntries`, merging, `CsvTable`.

## The page (`renderer/page/`)

`FilePage` is the header (`FileHeader`), a strip for the file's state, the file by its type (`fileView`) and the
Comments panel. It never knows its tab: what a tab leaves out is not there (`types.ts`); `readOnly` (a tab's
reason): a badge after the name, nothing edited or saved. A folder or an app uses `FileHeader` alone.

- `addMedia` (the owner's, for an editable document) turns on pasting and dropping media: `given-files.ts` reads what was
  given, `MediaBar` says what could not be added and offers to save web images here (its words: `media-note.ts`).
- Views: markdown in the rich editor (`DocumentView`) or its source, CSV as a table or its source, any other text in
  `CodeEditor` (`CodeView`), pictures, PDFs and players by address (`MediaView`), else `NotText`. SVG, HTML are text.
  What a document loads goes through `documentMediaSrc`, the one gate: never the web, never outside the folder.
- `strip.ts` (pure) words the strip, the most pressing state alone: deleted, the agent writing, a conflict, a failed save,
  cut at 1 MB, why it is read-only, where a link's file really is. `CompareView` puts both versions side by side (`compareRows`), on the first of its `differences`.
- The header's path gives way from the left, behind a "…" listing those dropped (`path-room.ts`), then the name
  in its middle (`MiddleText`); a tooltip has it whole.
- The editor on screen is the page's `ViewHandle`. A choice made outside the text (Save, the strip, Discard) gives the focus
  back to it; `useSteadyText` scrolls the text by as much as a strip moved it and keeps the caret in view; after Keep both
  the first place that changed comes into view (`showsChange`).
- The page adds "Copy contents" to ⋯, and "Discard changes" where files are saved by hand: an edit, which undo takes back. `PageHeaderProps.leading`: "Show the list".
- File › Save works while a file saved by hand shows (`registerSaveHost`).
- A document's links to files open through `onOpenFile`; `linkedPaths` says which files one may mean.
- `useAddToChat` puts a selected passage, quoted with its path and lines, at the end of the message.

## The text: `open-files.ts`

Pure state over the tab's `FilesAdapter` (`read`, `write` against a version, `saving`: `auto`, `manual` or `never`), tested
with a fake disk. The rule: text the user typed is never replaced, dropped or written over someone else's without
their choice.

- `keptOpenFiles(key, adapter)` keeps one set per tab and session. Edits stay with their file when another opens; a file
  without any is let go and read again next time.
- `edit` takes the text, or a function where writing it out costs (a document): called once typing pauses, before a
  save and as the page goes.
- Reads and writes of one file take turns. A save that finds another version writes nothing: `theirs` then waits for
  Keep both (`mergeEdits`), Keep mine or Use theirs, and nothing is saved meanwhile. `auto` tries the save as soon as the
  agent writes, so its refusal leaves a copy with the tab (Artifacts: a version); `keepCopy` does when edits are dropped.
- The tab tells `changed(id, { by, version, writing })`. Only the agent's `writing` makes the file read-only.
- `revision` counts the texts put in from outside: a view shows its text anew only then.
- Unsaved edits are backed up every `BACKUP_DELAY` while typing (`backUp`: Files and Artifacts) and as the window goes
  without asking (`pagehide`: `leaving()`, which also saves or copies what saves by itself); the next window starts from
  `backedUp` and says so (`tellRestored`).
- `anyUnsaved`: something is not on disk yet. `saveByThemselves()` waits for `auto` files, at most 5 s, and gives those
  neither saved nor kept: the user is asked about them too.
- `askToSave(sets)` asks before something drops unsaved edits (a tab, a session, the window, Close on a deleted file); App shows `UnsavedQuestion`.
- An answer that comes after the edits were dropped (`discard`) or replaced (`show`) never brings the old text back.
- `open-files-random.test.ts` plays random days with fixed seeds: run more of them (`SEEDS`) after any change here.

What an editor leaves as another file or tab shows (undo, the caret, the scroll) is in `kept-views.ts`, apart from the
text: 50 views and 20 million characters at most, the least used go first. Coming back, `textNow` (what was typed a moment
ago settled) is compared with it: other text is a change from outside, with the rule each editor has for undo.

## Comments on the page

The tab keeps them (`PageComments`); `useThreads` holds the open thread, the draft and the anchors edits moved, sent once
the text they are in is saved.

- A passage of a document is a `text` anchor (`document-comments.ts`), selected text of any source a `line` one
  (`anchors.ts` `findLines`: in place, else the nearest lines that say the same). Each view judges only its own kind as
  outdated; the other kind is found by its words (`findLoosely`), so a comment shows in the page and in its source.
- The Comments panel is beside the text from 672 px, else under it, never over it (`commentsLayout`); a drag sizes it
  (`useCommentsSize`).

## Containment

A relative path that comes from a session file, the renderer or the agent is never trusted: every check sits on
platform's `containedPath` (`src/main/platform/paths.ts`, compared with `path.relative`, so on Windows case does not
matter and another drive is outside).

- `keptFile(dir, file, what?)`: a file of a folder the session keeps (under `.renshi`), links resolved (the agent can
  write there): artifacts, captures, uploads, downloads, test batches (`batchFile`). The `renshi-artifact://` protocol
  goes through it, then checks the real path again as it opens the file.
- `insideFolder(folder, rel)`: the Files tab's project files. It follows links on purpose: in the user's own project
  they are legitimate (pnpm, monorepos). What the protocol serves from there (`servedFile`) does not.

## Adding media (`main/media.ts`)

`addMedia(home, media, get)` is what both owners of documents use; each gives its `MediaHome` (root, document, `media/` or
right beside, what is protected).

- The type comes from the first bytes (`mediaTypeOf`), never from a name or a server; refusals are the sentences shown.
- A file whose real path is in the root is used where it is. Any other is written to a temp file, then linked under the
  first free name (`safeMediaName`, "-2"…): nothing is replaced, the same bytes under one of those names are used again.
- The target's real path stays in the root, which is never made. `making` tells the owner before a file appears.
- Downloads go through links' `webGet`, at most 100 MB and 60 s; a message names the site, never the address.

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
