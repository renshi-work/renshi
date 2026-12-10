# Findings

The checks and bugs a chat's agent records while it tests (`record_check` / `report_bug`), kept per session, counted
in the sidebar and the end-of-turn notification, and exported as a Markdown test report. There is no Findings tab (a
new one would be built on the list-tab shell); the data, the tools, the counts and the export stay.
"Export report…" is in the session ⋯/context menu, the palette and the File menu (⌥⌘E), only for sessions with
findings or a chat whose profile records results.

## Seams

- `shared/`: `Finding` (a `check` with `status` pass / fail / blocked, or a `bug` with `severity`, steps, expected,
  actual, the page's URL and a JPEG screenshot, `screenshotFile`: a file in `userData/sessions/<id>/findings/`, not
  the session file; older sessions' data URLs move there at load; `chatId` = the chat whose agent recorded it),
  `FindingCounts`, and the IPC contract `findingsContract` (`window.api.findings`, in `CONTRACTS`):
  `exportReport(sessionId)` (invoke; the path saved, null when cancelled) and the event `added` (`{ sessionId,
  finding }`, `findings:added` on `app:event`), which the renderer's session store reduces into `SessionData.findings`.
- `main/SessionFindings`: one per `Session` (`session.findings`, built first in its constructor). The session provides
  `FindingsHost`: `findings` (the stored array itself, `StoredSession.findings`), `meta` (the session's meta itself, as
  `FindingsSessionMeta`: the report's facts, `counts` and each chat's `counts`, kept up to date here), `agentName`,
  `events` (the contract's emitter), `changed` (save + `sessions:meta`), `save`, and `saveScreenshot` /
  `readScreenshot` (the report inlines each as a data URL: one self-contained file). `add(input, chatId)` records one for a chat
  and updates both counts, `counts(chatId)` (Session sets an open chat's at load), `report()`. It has no slice hooks:
  findings outlive their chat and only go with the session.
- `main/registerFindingTools`: `record_check` and `report_bug` on the `qa` server for chats whose profile records
  results. The gating table (mcp.ts) narrows the request to `{ findings, chatId, browser, page }`: `page()` is the
  chat's current browser's active page (only with the browser tools, never opening one), its URL and a screenshot
  for a bug; a failed screenshot still files the bug.
- `main/findingsHandlers`: main's side of the contract (`report_exported` tracked there): the save dialog proposes
  `test-report-<project folder>-<date>.md`, the file is written and shown in the file manager.
- `main/` text: `resultsSection(browser)` (the briefing's "# Recording results", placed by `sessions/briefing.ts` for chats whose
  profile records results), `summarize` (the "finished" notification's line, used by core's `Chat`), `countFindings`,
  `renderReport`.
- `renderer/`: `FindingStat` (passed checks and problems, like a diff stat: the sidebar and the palette),
  `findingsClient`.

## Still outside this folder

`SessionMeta.counts` / `ChatMeta.counts` and `SessionData.findings` (shared/core/sessions.ts; the counts show in the
palette, no longer in the sidebar); `sessionHasReport` (shared/profiles.ts), the menu's Export Report state (`SessionManager.updateMenu`),
`SHORTCUTS.exportReport` and the `export-report` command, the session menu's and the palette's entries.
