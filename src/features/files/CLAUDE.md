# Files

File helpers shared by Downloads, Uploads and Artifacts (and the Files tab): sizes, extensions, `OPENABLE_EXTENSIONS`,
safe file names (`sanitizeFilename`, `nameBesideRecord`), `folderEntries`, and in the renderer `FilePreview`, `CsvTable`
and `previewKind`.

## Containment

A relative path that comes from a session file, the renderer or the agent is never trusted: every check sits on
platform's `containedPath` (`src/main/platform/paths.ts`, compared with `path.relative`, so on Windows case does not
matter and another drive is outside).

- `keptFile(dir, file, what?)`: a file of a folder the session keeps (under `.renshi`), links resolved (the agent can
  write there): artifacts, captures, uploads, downloads, test batches (`batchFile`). The `renshi-artifact://` protocol
  goes through it, then checks the real path again as it opens the file.
- `insideFolder(folder, rel)`: the Files tab's project files. It follows links on purpose: in the user's own project
  they are legitimate (pnpm, monorepos). What the protocol serves from there (`servedFile`) does not.
