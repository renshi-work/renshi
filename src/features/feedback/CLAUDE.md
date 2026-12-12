# Feedback

"Send feedback": one dialog for every entry point, sent to Sentry User Feedback (Linear DUC-1517). Only in a build
with Sentry (`useFeedbackAvailable`, from `system.telemetry`'s `crashReports`): every entry point hides without it, so
`pnpm dev` shows none unless run with `MAIN_VITE_TELEMETRY=1` and a DSN. A separate, user-reviewed channel from the
crash reports: `src/main/telemetry/CLAUDE.md`.

## Behaviour

- Entry points (`FeedbackEntry`, Sentry's `source` and `entry` tag): Help › Report a Bug… / Send Feedback… (the menu
  exists only with Sentry; its bar is hidden off macOS), the sidebar footer's Feedback, the palette's two commands
  (all the `send-feedback` command), "Report this…" beside Retry on a failed turn and on an error toast (`showError`,
  through `setErrorReport`). No prompt after a crash: the user reports it from any of these.
- Opening captures the window first (`openFeedback`: overlays gone, two frames): main's `capturePage` of the window
  and of each native view on screen (`BrowserViews.visibleViews`: the browser's page, its DevTools), composited in
  the renderer (`composeCapture`).
- The form asks only about what is both optional and the user's (decided 2026-12-12: Sentry sends the system with
  every event anyway, so a checkbox for it would be a false choice). The error it was opened from (always sent, the
  eye shows it), the message, "Include" (`ItemRow`: checkbox, one-line value or "Not included", the eye's card), then
  the email (optional, saved to `Settings.feedbackEmail` on Send). What is always sent (`alwaysSentText`, everything
  Sentry receives with any report) is shown in Preview only; a new automatic field Sentry sends goes there.
- "Include": Screenshot(s) (See, Edit and Remove on each thumbnail, no eye on the row; Take another; at most 5;
  off, a "No screenshot" placeholder keeps the row's height), Logs (the errors and the app log, one row) and
  Conversation (only with a chat on screen; off by default; −/+ and All pick the last messages). Not a `Field`: a
  disabled control in one dims its checkboxes.
- Conversation goes twice: `chat.md`, and the same turns as `gen_ai.*` spans in the feedback's own trace
  (`chatTrace`), with each call's input and output (`chatTraceNote` says so under the turns). Sentry shows them in
  the feedback's Trace Preview and in Explore → Agents → Conversations, found by the feedback's `conversation` tag
  (`fb_<uuid>`, new for each report). Sentry builds a turn from each `chat` span: one per reply, the turn's first
  carrying the user's message (`invoke_agent` and `execute_tool` spans alone show no turns). Spans are kept 30 days.
- Preview shows the report as received; Send (⌘↵) closes on success with a toast and the reference to copy, or
  "Queued" when no answer came (offline: Sentry’s offline store sends it later).
- Take another: the dialog steps aside, a bar (Capture, Cancel; `data-overlay-ignore`) at the bottom right of the
  chat pane (`data-chat-pane`: a browser's native view would cover the window's corner) lets the user use the app;
  Capture removes the bar, then captures. Edit opens the captures' `ScreenshotEditor` over the window (Done); only
  the flattened PNG is kept to send (blur baked in), the original and the marks only to edit again.

## Seams

- `shared/`: the types, `feedbackContract` (`window.api.feedback`: `captureWindow`, `diagnostics`, `chatTurns`,
  `send`) and the attachments' words (`format.ts`), shared by main's attachments and the dialog.
- `main/feedbackHandlers` on `FeedbackHandlersDeps` (index.ts implements it): `CaptureHost`, `DiagnosticsHost`
  (`providerStatuses`, core's app log), a chat's items and their Markdown (core's `conversationLines`, also the
  hand-over's), `redact` (core's `redactPaths`), `send` (core's `sendFeedback`: core owns Sentry),
  `track('feedback_sent')` (counts and flags only). Attachments: `screenshot-<n>.png`, `errors.txt` and `log.txt`
  (Logs), `chat.md` (and its trace: `chatAgent` names the agent and model), only the rows that are on, and
  `error.txt`; the installed agents as `agent.<name>` tags (`agentTags`); the system is Sentry's own contexts. The
  diagnostics sent are those the dialog showed.
- `renderer/`: `FeedbackHost` (App mounts it with the chat on screen), `openFeedback`, `useFeedbackAvailable`. The
  draft lives in `feedback-store.ts` (`reportOf` builds what goes to main), the steps in `flow.ts`.
- Tests (Node): the handlers on fake hosts (capture layers, installed agents, turns cut, rows sent, the trace,
  refusals), the turns as spans (`chat-trace.test.ts`), the draft's report.
