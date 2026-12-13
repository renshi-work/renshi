# Feedback

"Send feedback": one dialog for every entry point, sent to Sentry User Feedback (Linear DUC-1517). Only in a build
with Sentry (`useFeedbackAvailable`, from `system.telemetry`'s `crashReports`): every entry point hides without it, so
`pnpm dev` shows none unless run with `MAIN_VITE_TELEMETRY=1` and a DSN. A separate, user-reviewed channel from the
crash reports: `src/main/telemetry/CLAUDE.md`. Not built on `dev-feedback`: that one only exists in `pnpm dev` and
writes notes for Claude Code; this one goes to the Renshi team from installed builds.

- Nothing tells a maintainer by itself: the Sentry project needs an alert on new User Feedback (filter `kind:bug` for
  bugs), set up in Sentry, not in this repo.

## Behaviour

- Entry points (`FeedbackEntry`, Sentry's `source` and `entry` tag): Help › Report a Bug… (`SHORTCUTS.reportBug`,
  ⌥⌘R / F1) / Send Feedback… (the menu exists only with Sentry; its bar is hidden off macOS), the sidebar footer's
  Feedback, the palette's two commands (`palette-bug`, `palette-feedback`; all the `send-feedback` command), "Report
  this…" beside Retry on a failed turn and on an error toast (`showError`, through `setErrorReport`). No prompt
  after a crash: the user reports it from any of these.
- One form for a bug or an idea (decided 2026-12-13): `FeedbackKind` is only the `kind` tag, from the entry
  (`entryKind`), not asked.
- The form opens at once, nothing captured (decided 2026-12-13), but from "Report this…" (`turn-error`,
  `error-toast`): the error may be gone by the time the user takes a picture, so the window is captured first
  (overlays gone, two frames), a screenshot like the others. A capture is main's `capturePage` of the window and
  of each native view on screen (`BrowserViews.visibleViews`: the browser's page, its DevTools), composited in the
  renderer (`composeCapture`).
- The form: the message (the error it was opened from on top, always sent, See all), the tiles (`Tiles.tsx`), the
  email (optional, saved to `Settings.feedbackEmail` on Send). It asks only about what is both optional and the
  user's (decided 2026-12-12: Sentry sends the system with every event anyway); what is always sent
  (`alwaysSentText`) is in Preview only; a new automatic field Sentry sends goes there.
- Tiles: what is in the report first (solid: a picture or an icon, name and one line; a press opens it, × takes it
  out), then what can be added (dashed). No checkbox: the draft's content is what is sent. Screenshots (a press shows
  it, pencil marks it up, at most 5), the recording (a press plays it), App logs (log and errors in one tile, a press
  shows them as sent; in at first, decided 2026-12-13; no tile when empty) and Conversation (only with a chat on
  screen; added from a menu: last message, last 3, whole conversation, each quoting the user's messages it holds,
  `ChatTurnsText.messages`; a press shows what is sent; remove and add again to change). Then Take screenshot, Start
  recording, Add app logs, Add conversation.
- Conversation goes twice: `chat.md`, and the same turns as `gen_ai.*` spans in the feedback's own trace
  (`chatTrace`), with each call's input and output; Preview shows those too under `chatTraceNote`
  (`ChatTurnsText.trace`, `traceText`), so Preview is the whole report. Sentry shows them in
  the feedback's Trace Preview and in Explore → Agents → Conversations, found by the feedback's `conversation` tag
  (`fb_<uuid>`, new for each report). Sentry builds a turn from each `chat` span: one per reply, the turn's first
  carrying the user's message (`invoke_agent` and `execute_tool` spans alone show no turns). Spans are kept 30 days.
- The trace ends at Send (`compactTimeline`): Sentry finds a feedback's trace only within about a day and a half of
  it (checked 2026-12-13: a chat from 2 days before showed no Trace Preview) and Explore by the spans' times, so each
  pause between turns is cut to a minute; a turn keeps its length, its real start in `renshi.started_at`.
- Preview shows the report as received; Send (⌘↵) closes on success with a toast and the reference to copy, or
  "Queued" when no answer came (offline: Sentry’s offline store sends it later).
- Take screenshot: the dialog steps aside, a bar (Capture, Cancel; `data-overlay-ignore`) at the bottom right of the
  chat pane (`data-chat-pane`: a browser's native view would cover the window's corner; it follows the pane on screen, the window's corner without one) lets the user use the app;
  Capture removes the bar, then captures. Edit opens the captures' `ScreenshotEditor` over the window (Done); only
  the flattened PNG is kept to send (blur baked in), the original and the marks only to edit again.
- Start recording (one clip, up to 2 minutes, no sound; remove it to record again): `prepareRecording` asks for macOS's
  Screen Recording leave (its prompt once; `src/main/shell/screen-recording.ts`), then arms `recordingGate`. The dialog
  steps aside, the same bar shows the time, Stop and Cancel, and the window's `getDisplayMedia` gets the window
  itself (the gate's `allows`, tested: only the app's own page, within 10 s of Start recording, once). Untried
  on Windows and Linux (DUC-1494); a refusal shows under the tiles. `MediaRecorder` makes H.264 MP4 (WebM where it can't), held in memory until Stop; the
  bar is in the video. Sent as `recording.mp4`, at most 150 MB.
- Without the leave two steps show under the tiles (`AccessSteps`): turn it on (Open System
  Settings), then Restart. macOS gives a running app the answer it had at launch, so `screenRecordingAllowedNow`
  asks from a new process; once the leave is on (checked when the window is focused), step 1 is checked and Restart
  becomes the primary button.
- The draft survives the restart: kept in main (`keepDraft`, `kept-draft.ts`: `feedback-draft.bin` in the data
  folder, 30 minutes) when the window loses focus in that state (macOS's own Quit & Reopen) and on Restart;
  `FeedbackHost` reopens it at launch (`reopenKeptDraft`), screenshots included; closing the dialog drops it.

## Seams

- `shared/`: the types (`FeedbackSend` and its trace too: core's `sendFeedback` takes it), `feedbackContract` (`window.api.feedback`: `captureWindow`, `diagnostics`, `chatTurns`,
  `prepareRecording`, `recordingAccess`, `openRecordingSettings`, `relaunch`, `keepDraft`, `takeKeptDraft`, `send`) and the attachments' words (`format.ts`), shared by main's attachments and the dialog.
- `main/feedbackHandlers` on `FeedbackHandlersDeps` (index.ts implements it): `CaptureHost`, `RecordingHost`, `DiagnosticsHost`
  (`providerStatuses`, core's app log), a chat's items and their Markdown (core's `conversationLines`, also the
  hand-over's), `redact` (core's `redactPaths`), `send` (core's `sendFeedback`: core owns Sentry),
  `track('feedback_sent')` (counts and flags only). Attachments: `screenshot-<n>.png`, `errors.txt` and `log.txt`
  (App logs, each only when not empty), `chat.md` (and its trace: `chatAgent` names the agent and model), only what is in the report, and
  `error.txt`; the installed agents as `agent.<name>` tags (`agentTags`); the system is Sentry's own contexts. The
  diagnostics sent are those the dialog showed.
- `renderer/`: `FeedbackHost` (App mounts it with the chat on screen), `openFeedback`, `useFeedbackAvailable`. The
  draft lives in `feedback-store.ts` (`reportOf` builds what goes to main), the steps in `flow.ts`; `FeedbackDialog`
  holds the form, the tiles in `Tiles.tsx` and one file each (`ShotTiles`, `RecordingTile`, `LogsTile`, `ChatTile`), then `FeedbackPreview`.
- Tests (Node): the handlers on fake hosts (capture layers, installed agents, turns cut, what is sent, the trace and its
  preview, refusals), the turns as spans (`chat-trace.test.ts`), the recording gate, the draft's report and kind.
