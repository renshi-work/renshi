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
- The form: the message, "What we'll send" (`ItemRow`: checkbox, one-line value or "Not included", the eye's hover
  card with the full content), the email (optional, saved to `Settings.feedbackEmail` on Send). Rows: Screenshot(s)
  (Edit, remove, Take another; at most 5), System and version, Installed agents (installed only, name and version),
  Recent errors, App log, the error it was opened from, This chat (only with a chat on screen; off by default; −/+
  and All pick the last turns). Preview shows the report as received; Send (⌘↵) closes on success with a toast and
  the reference to copy, or "Queued" when no answer came (offline: Sentry’s offline store sends it later).
- Take another: the dialog steps aside, a bar ("Set up the screen, then capture", `data-overlay-ignore`) lets the
  user use the app; Capture removes the bar, then captures. Edit opens the captures' `ScreenshotEditor` over the
  window (Done); only the flattened PNG is kept to send (blur baked in), the original and the marks only to edit
  again.

## Seams

- `shared/`: the types, `feedbackContract` (`window.api.feedback`: `captureWindow`, `diagnostics`, `chatTurns`,
  `send`) and the attachments' words (`format.ts`), shared by main's attachments and the dialog.
- `main/feedbackHandlers` on `FeedbackHandlersDeps` (index.ts implements it): `CaptureHost`, `DiagnosticsHost`
  (`providerStatuses`, core's app log), a chat's items and their Markdown (core's `conversationLines`, also the
  hand-over's), `redact` (core's `redactPaths`), `send` (core's `sendFeedback`: core owns Sentry),
  `track('feedback_sent')` (counts and flags only). Attachments: `screenshot-<n>.png`, `system.json`, `errors.txt`,
  `log.txt`, `chat.md`, `error.txt`, only the rows that are on; the diagnostics sent are those the dialog showed.
- `renderer/`: `FeedbackHost` (App mounts it with the chat on screen), `openFeedback`, `useFeedbackAvailable`. The
  draft lives in `feedback-store.ts` (`reportOf` builds what goes to main), the steps in `flow.ts`.
- Tests (Node): the handlers on fake hosts (capture layers, installed agents, turns cut, rows sent, refusals), the
  draft's report.
