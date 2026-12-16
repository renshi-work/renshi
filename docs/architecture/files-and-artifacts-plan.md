# Files and Artifacts: the plan

Covers DUC-1512 (artifact paradigm) and DUC-1383 (align the file views), and the file part of DUC-1432 (comment on
anything). Investigated 2026-12-15 on `rc` at 128fe68.

## Decisions (2026-12-15)

Agreed with Anouar. The design: https://claude.ai/artifact/Pqys663YkzVx8vjqjkk55x (private).

- Artifacts and Files stay two tabs. Artifacts hold the session's working documents: they belong to one session and do
  not end up in the repository. Files is the project.
- Both use the same page for an open file. The Markdown editor stays, and Files gets it too.
- Files can be edited: Markdown, code and config.
- Artifacts save by themselves, as today. Files save with ⌘S / Ctrl+S: a "● Save" chip after the file name while there
  are unsaved edits, then "✓ Saved" for a moment.
- The file header has icons with tooltips: view source, comments, attach, ⋯. Copy contents is first in ⋯.
- The selected tab joins the content under it. The list layout moves from the tab bar to the list's own header (on the
  side, on top, hidden; Files has no "on top"). Hiding the workspace stays at the far right of the tab bar.
- A tree row has one mark at most: the agent is writing, then unsaved, then open comments, then the git letter. The
  rest is in the row's tooltip.
- A plain click on a link in a document opens it, with Edit link in its hover card.
- A comment on code opens in a popover or in the Comments panel, as in documents.
- When the agent changed a file that has unsaved edits: Keep both when the edits do not overlap, else keep mine, use
  the agent's, or compare.
- Unsaved edits are kept when another file is opened. The question comes when Files, the session or the window closes.
- Uploads and Downloads use the same page, read-only. Downloads stay a flat list. Test Cases keep their own tree.

Not in the first version: creating, renaming and deleting project files. Dropped: saving an artifact into the project,
and listing project files in Artifacts.

## What is wrong today

- What a file can do depends on its tab. Markdown is a page with comments and versions in Artifacts, and raw source in
  Files (PR #33 formats it), Uploads and Downloads.
- `ArtifactFileViewer`, `FilePreview` and the Files tab's `FileViewer` each render the same formats.
- Files has its own tree and header. It shows no images, PDFs or CSV tables.
- Links in a document use the text colour with a faint underline and open only with ⌘/Ctrl-click.
- There is "Copy path" but no way to copy the contents.
- A document's local image loads only from inside its artifact. Any other path shows nothing and says nothing.
- A file at the top of the artifacts folder that is not Markdown is ignored.
- `.renshi` is listed in Files, so artifacts can show twice.

## The editor rewrites files

Loading and saving the 334 Markdown files of our four repositories through the editor's Markdown conversion, with no
edit, changed 240 of them beyond the final newline, about one line in five overall. Most of it is formatting (list
continuation lines lose their indentation, `&` becomes `&amp;`). Headings of level 4 to 6 become plain text, which
should affect artifacts too. The run was in Node, where raw HTML takes another path, so HTML is still to be checked in
the app.

So before Files can use it: a save rewrites only the blocks that were edited and keeps every other byte, and the editor
knows all six heading levels. This is the riskiest part: prototype it first.

## What T3 Code does

Read in pingdotgg/t3code at d935d28 (`apps/web/src/components/files/`).

| | T3 Code | For us |
|---|---|---|
| Code files | Open editable in place, no Edit button | Take it |
| Saving | By itself, 500 ms after typing; the write carries no base version | ⌘S in Files, and check the version as artifacts do |
| Markdown | Formatted page where only checkboxes can be changed; text is edited in the source | Keep our rich editor, add the source toggle |
| Formatted / source | One header button, the choice remembered; also for tables, HTML, Mermaid | Take it for Markdown and CSV |
| Header | Breadcrumbs whose folders open a menu of their files; Open in, wrap, copy contents | Take breadcrumbs, and Copy contents in ⋯ |
| Selecting code | A small toolbar: Quote, Comment | Take it, the same as our document toolbar |
| Comments | Sit under their line until the message is sent, then go | Keep our threads, replies and Resolve |
| Tree | Search field, collapse all, right-click menu (copy path, add to chat) | Take all three |
| Limits and access | A thin strip under the header says why a file is read-only or cut at 1 MB | Take the strip for every file state |

## The page

One page for an open file, in four tabs: header, an optional one-line strip for the file's state, the body, and the
Comments panel.

| | Artifacts | Files | Uploads, Downloads |
|---|---|---|---|
| Markdown | Rich editor | Rich editor | Formatted, read-only |
| Code, config, text | Code editor | Code editor | Read-only |
| CSV | Table; edit in source | Table; edit in source | Table |
| Image, PDF | Preview | Preview | Preview |
| Saving | By itself | ⌘S | – |
| History | Versions | Git: Diff, in Changes | – |
| Comments | Yes | Yes | Not now |

States to cover: unsaved; saved; the agent is writing (read-only until it finishes); the agent or another app changed
the file while there are unsaved edits (keep both, keep mine, use theirs, compare); leaving or closing with unsaved edits; the save
failed; deleted on disk; too large or not text; a missing image.

## Build

PR #48 (DUC-1533, merged) did the links and the media of documents, so what is left of DUC-1512's small fixes is Copy
contents. PR #33 (Files shows Markdown formatted) is replaced by the editor in Files. The interfaces built in wave 1 are
in `src/renderer/src/editor/CLAUDE.md`, `src/features/project-files/CLAUDE.md` and
`src/renderer/src/components/code-editor/CLAUDE.md`.

Wave 1, independent of each other:

1. **Markdown save** (`src/renderer/src/editor/`): a save rewrites only the edited blocks; headings 1 to 6.
2. **Project files, main side** (`src/features/project-files/main`, `shared`): read with a version, write against that
   version, tell when an open file changes, merge, serve images and PDFs, hide `.renshi`.
3. **Code editor** (`src/renderer/src/components/code-editor/`): CodeMirror 6, highlighted by the app's Shiki so it looks
   like `CodeLines`, with find, comment marks and read-only.

Wave 2, on the design's final build reference:

4. **Workspace bar and list header**: joined tabs, the list layout menu in the list's header, the one-mark tree row.
5. **The file page** (DUC-1383): header, state strip and viewer shared by the four tabs; any file type at the top of the
   artifacts folder.
6. **Comments on project files**, main side: the artifact comments' model, keyed by path.

Wave 3: Files on the shared page (edit, ⌘S, unsaved edits kept per file, the conflict, the closing question, comments),
then a review, `pnpm smoke`, and a check in the built app on each state.

## Built

Wave 1, then the workspace bar and tree (4), the file page (5), the comments' main side (6) and wave 3. How it works now:
`src/features/files/CLAUDE.md` (the page), `src/features/project-files/CLAUDE.md` and its `renderer/CLAUDE.md` (Files),
`src/main/shell/CLAUDE.md` (leaving with unsaved files).

Decided while building:

- **Unsaved edits are also kept on disk.** A question cannot cover a crash, a reload or a power cut, so Files copies
  unsaved edits into the app's data folder, at most a second after they are typed. The session opens with them back,
  and a toast says so. Never in the project.
- **Deleting a session asks only when the file stays.** With a separate copy or in No project the folder goes with the
  session, so saving would be pointless: the confirmation says that unsaved edits go too. Settling a session deletes
  nothing and asks nothing.
- **Closing never hangs.** The window answers main's question. If it does not say it heard within 3 s, the system's own
  dialog offers Close anyway. Cancel and Don't save stay usable while files are being saved. A file that could not be
  saved keeps the app open and is shown with the reason.
- **An update asks before it installs**, since a running installer would not wait.
- **A link out of the session's folder** is edited, with a strip that names the real file: "A link: saving changes
  /path". The smallest way that shows it before the first edit.
- **Links between files.** A document's link to a project file opens it in Files, from Artifacts too. It is looked for
  from the document's folder, then from the project's, as agents often write it.
- **The agent's writing** is read from the disk while a chat works, so it covers a shell command as well as an edit tool.
- A blank session whose files were edited is no longer moved to another folder nor cleaned up at launch.

Left for later:

- A file the agent renames shows as deleted, with Save it again and Close: nothing follows it to its new name, nor do
  its comments.
- A session opened again has its unsaved files, not the file that was on screen (as every tab today).
- Creating, renaming and deleting project files.
