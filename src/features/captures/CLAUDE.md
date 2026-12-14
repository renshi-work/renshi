# Captures

What the user captures in a session's browsers to hand to the agent: element comments (`Annotation`), screenshots
(`Screenshot`) and recordings (`Recording`). Each is an Attachable kept per session (files in
`<session files folder>/annotations|screenshots|recordings/<time>-<id>/`, `capturedIn` = the chat), listed in the
Captures tab (tab id `captures`, ⌘⇧M) and attached to the next message of the chat on screen, of another chat, or of none
yet (a new chat's first message; core's "Which chat", `src/renderer/src/chat/CLAUDE.md`).

## Behaviour

- Element comments: Comment in the browser toolbar (⇧⌘K `SHORTCUTS.commentElement`, again to stop picking, menu,
  palette) runs Chromium's inspect mode (`main/picker.ts`, CDP `Overlay`), describes the clicked element (selector,
  Playwright locator, React/Vue components, minified names of ≤2 letters dropped) and screenshots the page with it
  outlined; `AnnotationDialog` collects the feedback. The page's right-click "Comment on This Element" picks the node at
  a point (`pick(browserId, point)`, no pick step).
- Recordings (Record, ⇧⌘Y `SHORTCUTS.toggleRecording`, menu, palette): `main/recorder.ts` captures steps, page errors
  and frames over CDP; `renderer/recorder.ts` encodes the screencast frames (the contract's `frame` event) to H.264
  with WebCodecs into a fragmented MP4 (`renderer/mp4.ts`: Chromium's MP4 MediaRecorder holds it all until Stop),
  else WebM with MediaRecorder.
- The screencast leaves the mouse pointer out: the recorder follows the view's `before-mouse-event` (iframes
  included), places it on the frame (`pointerInFrame`, the frame's metadata) and sends it at most every 33 ms (the
  contract's `pointer` event, null off the page); the encoder draws the page, then an arrow (`renderer/pointer.ts`).
- The step listener runs in an isolated world of every frame (cross-origin iframes through `Target.setAutoAttach`) and
  records every press (clicks into fields, presses the page swallows, double/right-clicks, drags), typed text before
  the next press or key, Tab/arrows/shortcuts (repeats merged as "×n"), and flushes the focused field's text on stop;
  each step carries a `StepTarget` shown in the step's fold.
- A recording goes to the chat on screen when it started (its badge on the Stop button), unless another is picked at
  Stop; that chat closed meanwhile, the one on screen takes it.
- After Stop, `RecordingSavedRow` under the browser's toolbar (where it went, `recordingFacts`, View in Captures)
  while the recording waits in a message box; its chip ringed 2 s (core's `chat/composer/arrivals.ts`), the Captures
  pill added unshown. It ends on Dismiss, View, or a recording, pick or screenshot there. No row when sending stops it.
- Screenshots (⇧⌘S `SHORTCUTS.takeScreenshot`, menu, palette "Take screenshot") freeze the page (`captureView`, the
  agent's overlay left out); `BrowserPanel` hides the native view and lays `ScreenshotEditor` over its toolbar and
  page. Area / Visible / Full page (`captureFullPage`, CDP beyond the viewport, scaled under 16384 px), the tools and
  their keys, four colours (`mark-*` tokens), Add to chat (⌘↵).
- Marks are kept in pixels of the picture and sized in CSS pixels of the page (`unit`); numbers are labelled by rank.
  `ScreenshotMarkLayer` draws picture + marks as one SVG and `renderScreenshot` (`renderer/screenshot.ts`) the same on
  a canvas: keep the two in step (a blur's radius from `blurRadius`: a quarter of a tall area, so big text is hidden). The editor's rules are pure there and tested: hit-testing and geometry, the undo
  history (`markHistory`) and the marks and area while dragging (`draftMarks`, `draftArea`).
- A saved screenshot keeps its uncropped `source-<v>.png` and `screenshot.json`, whose `edit` lets Captures reopen it
  (Edit in `CaptureView`). It is saved over itself under new file names (so nothing caches the old picture) unless a
  sent message carries it; then it is kept as a new screenshot attached to the next message.
- `importScreenshot` (an image as a screenshot without a page) is kept but no longer used by the composer (pasted
  images are uploads).
- Screenshots are allowed while an agent drives the browser (nothing is clicked); commenting and recording are refused
  while the driving chat's agent works, and refuse each other.
- Captures tab (`CapturesPanel` on the list-tab shell, `CaptureView`): a row is the kind's icon, the title (a comment's
  words, a recording's start page) and a recording's steps and page errors; rows drag onto the composer
  (`ARTIFACT_DRAG_TYPE`). Comment: Description, Attachments, then "Technical details". Recording: video, Steps (a row
  seeks), "Errors in the page", "Technical details". Screenshot: its picture, Edit and Copy.
- The agent reads `recordingPrompt`, `annotationPrompt`, `screenshotPrompt` (`main/agent-text.ts`).

## Seams

- `shared/`: the types, the shared kinds, `captureTitle` / `isCapture`, and the IPC contract `capturesContract`
  (`window.api.captures`); its `frame { browserId, jpeg }` event on `app:event` was the `recording:frame` channel;
  `pointer { browserId, at }` places the arrow on the frames (`RecordingPointer`).
- A recording's video streams to disk: the renderer sends each fragment (about 2 s; `recordingChunk`, in order), main
  appends it to `video.part`, and `stopRecording(browserId, { ext } | null)` renames it (kept when the encoder is
  gone); `recordStop` from an app may still pass the whole file as `{ data, ext }`.
- Browsers are not this feature's: it asks two narrow host interfaces of them.
  - `CaptureTabHost` (per tab, given by `BrowserController` to its `tab.captures` = `TabCaptures`): the tab's
    `WebContents`, a CDP command, a `lease()` of its debugger, its viewport preset, `withoutOverlay` (the agent's
    cursor left out), a bug-report `screenshot`, `closed()`, `changed()` (its state goes out again). `TabCaptures`
    holds the picker and the recorder.
  - The lease is browsers' `debuggerLease`: the recorder holds one from start to stop, a pick one from the pick to the
    outlined screenshot. Neither attaches nor detaches the debugger itself.
  - `CaptureSource` (per browser, `WorkspaceBrowser.captureSource()`): its `capture` name/kind, `driver`, the active
    tab's and the open tabs' `TabCaptures`.
- `main/session-captures.ts`: `SessionCaptures` (`session.captures`, a session slice) on a `CapturesHost` (the capture
  kinds' view of the Attachables ledger with `require` / `wasSent` / `replace` / `folder`, `browser(id)`, `chat(id)`
  (slot, running), `chatOnScreen()`, a `PngCodec` (`electronPngs` = `nativeImage` in the app), `frame`, `pointer`).
  It keeps each browser's pick, frozen page and recording chat (`recordingFor`, read by `WorkspaceBrowser` for its
  state).
  `main/write.ts` writes the files; `main/handlers.ts` `capturesHandlers` (and the `capture_added` telemetry).
- `renderer/`: the `capturesTab` entry, the three renderer kinds, `AnnotationDialog`, `ScreenshotEditor`,
  `startRecording` / `stopRecording`, `formatDuration`, `capturesClient`.
- The recorder takes only the sessions it auto-attached (under the page or its own iframes, never a `page`): the
  agent's browser attaches the page itself on the same debugger, and stopping a recording must not detach it.
- Tests (Node): the MP4 fragments, mark geometry, mark sanitizing, the recorder on a fake lease (key repeats,
  echoes, double-click, flush on stop, page errors, others' sessions left alone, the throttled pointer), the arrow,
  the slice on a fake host in a temp folder (new file names on update, a sent screenshot becomes a new one, targets,
  refusals) and the handlers.

## Still outside this folder

`BrowserPanel` (toolbar buttons, the pick row, where the row after Stop goes and when: `recording-notice.ts`, the editor's place), the "Which chat" split buttons (`AddToChatButton`,
`ChatTargetMenu`, `chat/chat-targets`: agent artifacts use them too), `CaptureAttachmentDetails` (every kind's pill card),
`Session.adoptCaptures` / `NewChatOptions.captures` (any Attachable a new chat adopts), the `browser-comment` event (the
page menu, browsers), `serveArtifactFile` / `artifactImage` (generic media), and the shortcuts.
