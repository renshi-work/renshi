# Downloads

Files the session's browsers download, by the user or the agent. Each one is a **Download** (`GLOSSARY.md`): an
Attachable of kind `download`, saved without a dialog to `<session files folder>/downloads/<time>-<id>/<file name>` next
to its `download.json`, listed in the Downloads tab (⌘⇧J; Alt+Shift+D off macOS) and in `downloads.md` of the session's context folder.

## Seams

- `shared/`: `Download`, `downloadName`, `isOpenableDownload` and the IPC contract `downloadsContract` (`window.api.downloads`, listed
  in `CONTRACTS`: `cancel`, `open`, `text`, all `invoke`). There is no event of its own: downloads reach the renderer in
  the session's `artifacts` event, like every Attachable.
- `main/SessionDownloads`: one per `Session` (`session.downloads`), everything that happens to a download. The session
  provides `DownloadsHost`: `attachables` (the core ledger seen through the `download` kind: `DownloadsLedger` = list,
  add, changed, which saves and shows, and `folder` for a new download), which of its browsers a page belongs to, hearing
  a partition (`will-download`), writing a context file. Electron stays behind the host, so the tests run in plain Node
  with a fake `DownloadItem`. It is a session slice (`SessionSlice`, `src/main/sessions/slice.ts`): Session calls
  its `deleted(attachable)` for every Attachable deleted (it acts on downloads only) and its `dispose()`.
- `main/registerDownloadTools`: `list_downloads` and `wait_for_download` on the `qa` server, for every chat with
  a profile (the gating table in `mcp.ts` narrows the request's `ChatToolContext` to `{ downloads, chatId, signal }`).
- `main/downloadsHandlers`: main's side of the contract, registered by `main/index.ts` with `contracts.implement` (the
  sender is checked there); it passes the open session's downloads, Electron's `shell.openPath`, `readFileContent` and
  the file manager's name. A refusal is a plain `Error` whose message the renderer shows as is.
- `main/` agent text: `downloadsBriefing` (the briefing's "# Downloads", placed by `sessions/briefing.ts` inside Browser),
  `DOWNLOADED_FILE_BRIEFING`, `downloadPrompt` (an attached download's section, through `downloadKind`),
  `DOWNLOADS_INDEX`.
- `renderer/downloadsTab`: the Downloads tab's `WorkspaceTabEntry` (renderer `workspace/tab-entry.ts`), listed in the
  registry `workspace/tabs.ts`: `DownloadsPanel` (list rail + `DownloadView`: a finished file on the shared page of a file,
  `src/features/files/CLAUDE.md`, read-only and without comments; its source, size and path in "Technical details") and `select` (a clicked
  download pill selects it).

## Rules the code keeps

- `setSavePath` runs synchronously inside `will-download`: anything later and Electron shows a save dialog.
- Identity partitions are shared by every session using that identity, so each session only takes downloads started
  by a page of its own browsers (`DownloadsHost.source`).
- `capturedIn` is the chat driving the browser when the download starts, `byAgent` whether that chat's agent was acting
  in it. `wait_for_download` only waits on its own chat's downloads.
- A download running at quit loads as interrupted, its `.crdownload` removed. One deleted while it runs is cancelled and
  writes nothing more.
- A draft session's downloads (docs/adr/0009) are staged; downloads.md waits for its folder (`DownloadsHost.draft`,
  then the slice's `placed`), and its first message waits for them (`SessionDownloads.settled`). `browser`: whose.
- Downloads never attach to a message on their own: the user attaches one from the tab or by dragging it.
- "Open" uses the default app only for `OPENABLE_EXTENSIONS` (features/files), never programs.
- A download whose extension is code (`CODE_EXTENSIONS`: `.js`, `.ts`, `.py`, `.sh`…) is stored as `<name>.download`
  (`downloadFileName`): downloads sit in the working folder, where a Playwright config without `testDir` (or Jest,
  Vitest) would load and run a page's `x.spec.js`. `file` is the name on disk (every path uses it), `name` the real one,
  which the tab, `downloads.md` and the agent's text show through `downloadName`. Older downloads are left as they are.

## Its Attachable kind

`downloadSharedKind` (shared: title, page, an interrupted one counts as a problem, neither single-use nor chat-bound,
and `isDownload`), `downloadKind` (main: folder `downloads`, `downloadPrompt`, the file selected in the file manager)
and `downloadRendererKind` (renderer: label, icon, summary, thumbnail, where its pill shows it, the @ menu's Downloads
group for completed ones, the generic pill card). Core lists them in its three kind
registries (`shared/attachables`, `main/attachables`, `@/attachables`), which this folder never imports.

## Still outside this folder

The Downloads tab's id, label and default slot in shared/core/workspace-tabs.ts, and `SHORTCUTS.showDownloads` with its menu
and palette entries. The `qa` server's 900 s timeout (`APP_SERVER_TIMEOUT_S` in shared/core/app-servers.ts)
covers `wait_for_download` (120 s at most). `PlaywrightBridge` connects with `noDefaults: true` so Playwright
never sends `Browser.setDownloadBehavior`, which would take downloads away from this feature.
