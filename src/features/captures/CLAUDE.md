# Captures

What the user captures in a session's browsers to hand to the agent: element comments (`Annotation`), screenshots
(`Screenshot`), recordings (`Recording`) and clips (`Clip`). Each is an Attachable kept per session (files in
`<session files folder>/<kind's folder>/<time>-<id>/`, `capturedIn` = the chat), listed in the Captures tab (tab id
`captures`, ⌘⇧M) and attached to the next message of the chat on screen, of another chat, or of none yet (a new
chat's first message; core's "Which chat", `src/renderer/src/chat/CLAUDE.md`).

## Behaviour

- Element comments: Comment in the toolbar (⇧⌘K `SHORTCUTS.commentElement`, again to stop, menu, palette) runs
  Chromium's inspect mode (`main/picker.ts`, CDP `Overlay`), describes the clicked element (selector, locator,
  React/Vue components, minified names dropped) and screenshots the page with it outlined; `AnnotationDialog`
  collects the feedback. The page's "Comment on This Element" picks the node at a point (`pick(browserId, point)`).
- Recordings (Record, ⇧⌘Y `SHORTCUTS.toggleRecording`, menu, palette): `main/recorder.ts` captures steps, page errors
  and frames over CDP; `renderer/recorder.ts` encodes the frames (`frame` event) to H.264 with WebCodecs into a
  fragmented MP4 (`renderer/mp4.ts`: Chromium's MediaRecorder holds an MP4 until Stop), else WebM.
- The screencast leaves the pointer out: the recorder follows `before-mouse-event`, places it on the frame
  (`pointerInFrame`) and sends it every ≥33 ms (`pointer`, null off the page); the encoder draws an arrow
  (`renderer/pointer.ts`).
- The step listener runs in an isolated world of every frame (cross-origin iframes through `Target.setAutoAttach`) and
  records presses (clicks, double/right-clicks, drags), typed text, Tab/arrows/shortcuts (repeats merged as "×n"), and
  flushes the focused field's text on stop; each step carries a `StepTarget` shown in the step's fold.
- A recording goes to the chat on screen when it started (its badge on the Stop button), unless another is picked at
  Stop; if that chat closed, the one on screen takes it.
- After Stop, `RecordingSavedRow` under the toolbar (where it went, `recordingFacts`, View in Captures) while the
  recording waits in a message box; its chip ringed 2 s (core's `chat/composer/arrivals.ts`), the Captures pill added
  unshown. Dismiss, View, or a recording, pick or screenshot there ends it; none when sending stops it.
- Screenshots (⇧⌘S `SHORTCUTS.takeScreenshot`, menu, palette) freeze the page (`captureView`, no agent overlay);
  `BrowserPanel` hides the native view under `ScreenshotEditor`: Area / Visible / Full page (`captureFullPage`, CDP
  beyond the viewport, under 16384 px), tools, keys, four colours (`mark-*`), Add to chat (⌘↵).
- Marks are kept in pixels of the picture, sized in CSS pixels of the page (`unit`), numbers labelled by rank.
  `ScreenshotMarkLayer` (SVG) and `renderScreenshot` (`renderer/screenshot.ts`, canvas) draw the same: keep them in
  step (`blurRadius`: a quarter of a tall area; `penPath`, simplified on release). Pure and tested there:
  hit-testing, `markHistory`, `draftMarks`, `draftArea`.
- A saved screenshot keeps its uncropped `source-<v>.png` and `screenshot.json`, whose `edit` lets `CaptureView`
  reopen it (Edit); saved over itself under new file names, or, once sent, as a new screenshot. `importScreenshot`
  (no page) stays, unused.
- Clips: the page menu's "Add Image to Chat" / "Add Selection to Chat" (⌃⇧Q `SHORTCUTS.addSelectionToChat`) make one
  in main (`SessionCaptures.addClip`) for the chat on screen (`clipAdded`, window focused). `main/clip-read.ts`:
  `SELECTION_SCRIPT` (an isolated world; an iframe's own) reads the text (≤20,000) and ≤10 `img`
  addresses; pictures come through the tab's session (its cookies), `data:` / `blob:` too, ≤10 MB, other types as
  PNG. An unreadable image makes none (`clipFailed`); a selection skips it (`unread`). Both show `ClipFailedRow`.
- Sending gives a clip's browser to the chat (`beforeSend`, `clipBrowserFate`) and marks the clip `given`.
- Screenshots work while an agent drives the browser (nothing is clicked); commenting and recording are refused
  while the driving chat's agent works, and refuse each other.
- Captures tab (`CapturesPanel` on the list-tab shell, `CaptureView`): a row is the icon, the title and a recording's
  steps and errors; rows drag onto the composer (`ARTIFACT_DRAG_TYPE`). Comment: Description, Attachments. Recording:
  video, Steps (a row seeks), "Errors in the page". Screenshot: picture, Edit, Copy. Clip (`ClipDetails`):
  pictures, text, page. Each ends with "Technical details".
- The agent reads `recordingPrompt`, `annotationPrompt`, `screenshotPrompt`, `clipPrompt` (`main/agent-text.ts`).

## Seams

- `shared/`: the types, the shared kinds, `captureTitle` / `clipTitle` / `isCapture`, `clipBrowserFate`, and the IPC
  contract `capturesContract` (`window.api.captures`); its events `frame`, `pointer` (the arrow), `clipAdded`,
  `clipFailed`.
- A recording's video streams to disk: each fragment (about 2 s; `recordingChunk`, in order) is appended to
  `video.part`, renamed by `stopRecording(browserId, { ext } | null)`; an app's `recordStop` may pass `{ data, ext }`.
- Browsers are not this feature's: it asks them two host interfaces.
  - `CaptureTabHost` (per tab, given by `BrowserController` to its `tab.captures` = `TabCaptures`): the tab's
    `WebContents`, a CDP command, a `lease()` of its debugger, its viewport preset, `withoutOverlay` (the agent's
    cursor left out), a bug-report `screenshot`, `closed()`, `changed()` (its state goes out again). `TabCaptures`
    holds the picker and recorder.
  - The lease is browsers' `debuggerLease`: the recorder holds one from start to stop, a pick one from the pick to the
    outlined screenshot. Neither attaches nor detaches the debugger.
  - `CaptureSource` (per browser, `WorkspaceBrowser.captureSource()`): its `capture` name/kind, `driver`, the active
    tab's and the open tabs' `TabCaptures`.
- `main/session-captures.ts`: `SessionCaptures` (`session.captures`, a session slice: `beforeSend`) on a `CapturesHost`
  (the kinds' view of the ledger with `require` / `wasSent` / `replace` / `folder`, `browser(id)`, `chat(id)` (slot,
  running, `hasBrowser`), `chatOnScreen()`, a `PngCodec` (`electronPngs` = `nativeImage`), `frame`, `pointer`,
  `giveBrowser` (`setDriver`), `clipAdded`, `clipFailed`, `focusWindow`, `track`). It keeps each browser's pick,
  frozen page and recording chat (`recordingFor`). `main/write.ts` writes the files; `main/handlers.ts`
  `capturesHandlers` (and the `capture_added` telemetry).
- `renderer/`: the `capturesTab` entry, the four renderer kinds, `AnnotationDialog`, `ScreenshotEditor`,
  `startRecording` / `stopRecording`, `formatDuration`, `capturesClient`, `ClipFailedRow` and its hooks.
- A clip's pill (`clipRendererKind`): an image's picture and page, a selection's quoted words, "· 2 images"; its card
  (`ClipAttachmentDetails`) ends with what sending does (or did) with the browser
  (`clipBrowserLine`). `clipAdded` rings the pill.
- The recorder takes only the sessions it auto-attached (never a `page`): the agent's browser attaches the page on the
  same debugger; stopping must not detach it.
- Tests (Node): the MP4 fragments, mark geometry and sanitizing, the recorder on a fake lease, the arrow, the slice
  on a fake host in a temp folder (screenshots saved over, targets, refusals; clips made, failed, and the five fates on
  send), picture limits, the prompts, the clip card and row, and the handlers.

## Still outside this folder

`BrowserPanel` (toolbar buttons, the pick row, where and when the rows show: `recording-notice.ts`, the editor's
place), the "Which chat" split buttons (`AddToChatButton`, `ChatTargetMenu`, `chat/chat-targets`: agent artifacts use
them too), `CaptureAttachmentDetails` (every kind's pill card), `Session.adoptCaptures` / `NewChatOptions.captures`
(any Attachable a new chat adopts), the page menu and `browser-comment` event (browsers), `serveArtifactFile` /
`artifactImage` (generic media), the shortcuts, `WorkspacePanel` (the pill).
