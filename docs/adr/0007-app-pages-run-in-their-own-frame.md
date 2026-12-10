# App pages run in their own frame

Status: accepted (2026-12-09, with the cut-over).

An app's page runs in a cross-origin iframe, `vqa-app://<holder>.apps.vqa/`, one origin per installation, never in the
window's main frame. That frame holds no `window.api`, cannot reach the parent's DOM, and talks to vQA only through one
`MessagePort`, whose operations the parent checks and binds to the installation that owns the frame. So page code
cannot use vQA's own powers, click vQA's buttons or send keys vQA's handlers accept.

The page must look and behave as it does today, so:

- **Geometry (G1, "attached").** The frame's viewport is always the window's size, so `innerWidth`, media queries and
  Tailwind breakpoints read what they read today. The iframe `I` sits in the page's placeholder `P` (`position:
  relative; overflow: clip`), pulled out by P's distances to the window's edges, and the page box `B` is `position:
  fixed` inside the frame with the same distances as insets, so B lands on P. Pane resizes and scrolling move the page
  natively. The distances are re-synced 150 ms after the last change, and each re-sync changes I's size (alternating
  1 px of height), so the frame relayouts in the same displayed frame.
  - Two details the spike found: an iframe is a replaced element, so I needs an explicit `width` / `height`
    (`calc(100% + L + R px)`), not only `left` / `right`; and the frame applies new insets in its own `resize` handler,
    when its size matches the one they were measured for.
  - Embedded in a vQA scroller (an app's Settings tab in Settings), the frame is window-wide but as tall as the page's
    content, which the frame reports, instead of window-tall.
- **Overlay mode.** Dialogs, menus, popovers and toasts render in the frame's own document, whose viewport is the
  window. While one is open, the parent lifts I to `position: fixed` over the window at `z-index` 49, under vQA's own
  overlays (50 and up; sonner's 999999999). A modal overlay (`body` has `pointer-events: none`) takes the whole window.
  Otherwise a `clip-path` keeps B and the overlays' rectangles hit-testable. A new overlay stays hidden until the
  parent acknowledges. A click on vQA outside the clip is relayed to the frame as `pointerdown`, `pointerup` and
  `click` on its `body`, because Radix's Popover dismisses on the click that follows a `pointerdown` outside it.
- **Processes and timing.** Every app frame is on one site, so all of them share one renderer process, apart from the
  window's. At idle, the parent boots a spare frame for each installed app with a place in vQA (a sidebar view, a
  tab), off-screen, and prepares it: it asks the app's build (as an open would), connects the frame and sends it
  `prepare`, so the frame loads the kit's modules, `app.js` and `app.css` ahead. Opening that app moves the spare into
  P with `Element.prototype.moveBefore`, which keeps its document (no reload), and starts it at once: the page renders
  in the same task. Another spare is booted at idle after each adoption.
- **Focus.** The window runs with the Blink feature `BlockingFocusWithoutUserActivation`, so a sandboxed frame cannot
  take focus without a click or key in it. The frame's runtime asks the parent before a programmatic `focus()`. The parent grants
  it only while vQA's focus is free (on `body` or that iframe).
- **Keys.** Menu accelerators are main's and fire whatever has focus. A key pressed in vQA outside a text field is sent
  to the visible frames and dispatched on their `body`. A key the page leaves unprevented comes back as an event on
  the iframe element, with `isTrusted` false. The page can forge those, so a handler that answers for the user
  (`AskCard`) only takes keys whose target is `body` or inside its chat pane, which the iframe never is.
- **Drags.** Chromium refuses every drag between the frame and its parent document. So both directions are relayed:
  - **Out of a page:** at `dragstart` the frame is lifted over the whole window, so the drag stays in its own document.
    It sends each `dragover` and the `drop` with its data. The parent fires the same events on its element at that
    point, inserts plain text into a field the drop leaves unhandled (`caretPositionFromPoint` then
    `execCommand('insertText')`), and sets an app item's `source` itself.
  - **Into a page:** while a drag from vQA is on, the app iframes take no pointer events. The parent sends the frame
    the point, the types and, at the drop, the data. The frame fires the events on its own element and inserts text
    the same way, after the parent has focused the iframe. A drag out of one page over another goes in the same way.
  - Only text, HTML and a link's address cross (`DRAG_DATA_TYPES`), never vQA's own drag types. A `DataTransfer` made
    in script keeps `dropEffect` and `effectAllowed` at "none" in Chromium, so the relayed one defines both on itself.
  - The frame is the only witness of its drag: the parent starts relaying one only with its own user activation (the
    press that began the drag, in the page, activates the window too; 5 s), the frame on screen and focused by the
    user, and no press on vQA since (`UserActs`, security review fix 7). The same check lets a page send a session's
    first message (`startSession`'s `send`), send keys to vQA's handlers and lift a modal overlay.

## Spike measurements

Electron 45.3.3 on macOS arm64, a 1200×800 window at 2× (frame captures with `webContents.beginFrameSubscription`).
Two probes (not kept in the repository):
- a harness page standing in for vQA (sidebar, scroller, chat pane, Notes, the message box, a vQA toast), with the
  built window stylesheet and the real UI kit in the frame;
- the built app, on a throwaway data folder, for the baseline and stacking.

**Acceptance: no frame misaligned by more than 1 px.**
- Idle: 0 misaligned frames. Sidebar drag (4 px a frame, ×80): 0 of 33 frames. Chat split drag: 0 of 24.
  Pass.
- Zoom levels 0, +1, −1: the frame's `devicePixelRatio` and `innerWidth` follow the window's (2 / 1200, 2.4 / 1000,
  1.667 / 1440). At most 1 px off, at −1. Pass.
- Window edge drag (8 px every 16 ms): the page box was off by one step (8 DIP) in 4 of 9 captured frames, and right
  once the drag stopped. **Fail while the window edge is being dragged.** Listed as a residual difference: the page's
  edge next to the chat pane may lag one frame behind a live window resize.
- Embedded in a scroller, with a window-sized frame: a blank strip grew with the scroll distance (up to 552 device px)
  in 4 of 6 runs. **Fail.** Taken instead: a window-wide, content-tall frame. Then one frame showed a 10 DIP strip at
  the edge (3 of 3 runs, once 20), then nothing. The decisions file already listed that strip as a residual difference.
- Lifting while drifted (re-sync held off, sidebar 120 px wider): the page box was shifted in 1 of 6 frames. Dropping
  back after Escape: 0 of 10. Drift lasts only for the 150 ms after a pane resize, so this needs an overlay opened in
  that window.

**Acceptance: no overlay clipped for more than one frame.** Pass.
- A dialog fills the window: its backdrop is at `[0, 0, 1200, 769]`, the frame's `innerWidth`/`innerHeight` = the
  window's. It dims the sidebar and the chat pane, and keeps a vQA toast above it.
- A popover is clipped to B ∪ its own rectangle.
- A menu near the pane's right edge opens across the chat pane (`[766, 894]` with the pane ending at 840). Radix's
  menu is modal, so there is no clip.
- An app toast at the window's bottom-right is lifted with a two-rectangle clip, under vQA's toast.
- Overlay reported → acknowledged: 24–39 ms (cap 50 ms). New overlays stay hidden until then.
- Clicks:
  - A click on the sidebar while an app dialog is open closes the dialog and reaches nothing in vQA, as today.
  - A click on vQA's address field while an app popover is open focuses the field and dismisses the popover, once the
    relay sends the whole press (a lone `pointerdown` left it open).

**Acceptance: overlays above vQA's chrome and below vQA's overlays at every mount place.** Pass with one CSS change.
- Measured in the built app with a `position: fixed; inset: 0; z-index: 49` probe in `AppHost`, at four places:
  - the sidebar view (`AppViewScreen`), the workspace tab (`views/tab.tsx`), Settings → Linear (`AppPage`) and full
    screen (`AppScreen`);
  - each time the probe covered `[256, 0, 1480, 920]` only, not the window;
  - the cause: `SidebarInset`'s `animate-boot-in` uses fill mode `both`, and its end state `transform: none` computes
    to `matrix(1, 0, 0, 1, 0, 0)`, so the inset stays a containing block for fixed descendants.
- With `animation-fill-mode: backwards` on it (same animation, nothing visible changes), the probe covered the whole
  window `[0, 0, 1480, 920]` and was on top at all 7 test points (title bar, sidebar, corners, center) at all four
  places, with the palette above it.
- The Notifications screen, `AppPreview` and `PreviewNotifications` sit under the same inset, and their code adds no
  transform, filter, `contain` or `z-index`. Walked at the cut-over (below).

**Acceptance: warm open within 16 ms of today; cold first open not slower than today.** Pass with spare frames.

| Measure | Today (in the window's frame) | Frame |
|---|---|---|
| Built app, Linear's sidebar view, click → content → next frame | first after launch 74 / 77 ms (commit / paint); Jira 60, Odoo 53; warm median 43 / 46 ms (31–48) | — |
| Harness, mount → page painted | first 77 / 83 ms; warm median 14 / 20 ms | — |
| Frame, nothing booted ahead | — | first 174 ms; warm, new holder, median 66 ms; same holder again 52 ms |
| Warm kit page loaded at idle | — | first 130 ms |
| Spare frame booted at idle, adopted with `moveBefore` | — | **first 38–41 ms; warm median 28 ms (15–37), 9 ms over the harness's 20** |

- In a frame booted on demand, the kit's document and evaluation take 48 of 55 ms. The kit bundle is 3.05 MB (React,
  the UI kit, lucide), and a warm kit page doesn't remove that per frame.
- A spare takes 46–52 ms to boot off-screen (134 at idle right after launch). Adopting it with `moveBefore` causes no
  load (51 loads for 51 frames created).
- Five frames kept mounted side by side open in 33–39 ms each.

**Cut-over.** The built app, measured: a click on a sidebar row → vQA's row of the new
page shown → next frame (paint), one window of 1480×920 at 2×. "First app" is the first page opened after launch;
"new Linear view" opens ten more views of the same installation. Before: three launches; prepared spares: six (two
builds of the same code).

| Measure (ms) | Pages in the window (before) | Frames, no preparing (step 27's `AppFrame`) | Frames, prepared spares |
|---|---|---|---|
| First app after launch | 63, 66, 82 | 155, 132, 125 | 43–49 |
| First Linear | 41, 48, 48 | 101, 105, 121 | 23–47 |
| First Jira / first Odoo | 21–38 / 21–35 | 84–95 / 76–99 | 14–35 / 17–30 |
| New Linear view, medians [range] | 34, 28, 39 [22–41] | 68, 67, 68 [42–75] | 12–40 [11–52] |

- Before preparing, the frame spent 30–70 ms after `start` loading the host modules and the app's code and CSS; the
  build itself (IPC) took about 4 ms. Prepared, that work happens at idle.
- Every place a page mounts (a sidebar view, a workspace tab, Settings' tab, full screen, the Notifications screen,
  a preview and its notifications) was walked with Linear (faked API), Jira, Odoo Project and a probe app: the
  screenshots match the window's pages pixel for pixel.
- The app process's working set: 165 MB with one spare, 192 with two, 218 with five, 262 with ten (≈ 10 MB a spare,
  Linear's page in each).

**Processes.**
- The window plus every app frame make 2 renderer processes.
- Two holders share the app process.
- Each holder's `parent.document` and the other holder's document throw `SecurityError`.
- `document.domain = 'apps.vqa'` throws `SecurityError`, and `originAgentCluster` is false.
- An `Origin-Agent-Cluster: ?1` response header on a `vqa-app:` frame crashes Electron 45's browser process (SIGTRAP,
  exit 133) on every run, with one frame. Dropped: the frames work without it, and `document.domain` cannot be set
  anyway.

**Scheme.** `vqa-app` must be registered `standard, secure, supportFetchAPI, codeCache` **and `corsEnabled`**.
Without it, Chromium refuses the holder's module script from `kit.apps.vqa`. The kit host answers with
`Access-Control-Allow-Origin` echoing the `*.apps.vqa` origin. `protocol.registerSchemesAsPrivileged` may be called
only once, so `vqa-app` joins `vqa-artifact`'s call in `src/main/index.ts`.

**Kit.** The UI kit's vQA components read `window.api` when their modules load. In the frame they need the
port-backed client aliases before any kit module is imported; with a stand-in, the kit rendered.

**Focus.**

| Frame calls `focus()` on its field | Chromium default | + `BlockingFocusWithoutUserActivation` | + that, the runtime's request and the parent's grant |
|---|---|---|---|
| while a vQA field has focus | taken from vQA | blocked | refused (vQA keeps its field) |
| while vQA's focus is on `body` | taken | blocked | granted (as today) |
| after a click in the page (timer) | taken | taken | taken |
| dialog `autoFocus`, Escape back to the trigger | works | works | works |

- Tab from vQA's last field goes into the page in DOM order.
- Today, in one document, a page's `focus()` also takes focus from the message box. In a frame, a page could then
  read keys typed for vQA, so this is the one place where the frame is stricter than parity, and it shows only when
  vQA holds a field.
- The Blink feature makes Electron print its "enableBlinkFeatures" security warning in development.

**Keys.**
- With vQA's `body` focused, `j` and `k` reach the frame (forwarded, `isTrusted` false).
- With the frame focused, Escape and Enter are heard by the page, then reach vQA on the iframe element.
- An AskCard-like handler (target is `body` or inside the chat pane) ignored them, and ignored a `keydown` the page
  dispatched itself, which also reached vQA through the relay.
- Typing in vQA's address field sent nothing to the frame.

**Drags.** These go through CDP's drag interception (`Input.setInterceptDrags` / `dispatchDragEvent`). That path skips
the browser process's drag check, so it shows the relay works, not that native drags are refused, which Chromium's
source states. Each case was one run on the harness:

| From → to | Result |
|---|---|
| App item → message box | composer zone took it, `source` set by the parent; frame lifted for the drag, back after |
| Selected page text → message box (tiptap) | inserted |
| Selected page text → Notes (tiptap) | inserted |
| Selected page text → address bar (input), comment (textarea) | inserted |
| vQA text → a field in the page | inserted |
| vQA text → a page drop zone | the page's `drop` handler got `text/plain` |

On macOS, Blink starts a text drag only after the press is held 150 ms. The probe waits for it, as a hand does.

**Accessibility.**
- The window's tree has the iframe node, named by its `title` (the app's name).
- The frame's own tree has the open dialog, its heading, the focused text box and the close button.
- VoiceOver itself was not run: the session can't post OS events or drive VoiceOver.

**Not measured here.** These go to a person, or to the steps' walks:
- geometry on Windows and Linux;
- native OS drags in and out of a page;
- VoiceOver reading and moving into and out of a page;
- the Odoo board and Linear detail drags on the real apps;
- every mount place with real frames.

## Considered Options

- **Pages in the window's frame with `window.api` removed some other way** (a separate preload, IPC checks per
  frame, SES compartments): page code would still share vQA's realm and DOM, click its buttons and send its keys.
- **A `WebContentsView` per app:** drawn over the whole renderer, so vQA's menus, palette and toasts would hide under
  it, and it cannot let clicks through where it is transparent.
- **Remote DOM** (the frame sends a description vQA renders): the included apps use `document`, `innerWidth`, window
  key listeners and native drag, and handlers would turn asynchronous.
- **A pane-sized frame:** pages would measure the pane, lose `lg:` in a narrow pane and flip popovers at its edge.
- **A window-fixed frame with B moved by messages (G2):** lags the pane by a frame on every resize and scroll.
- **The top layer (`popover="manual"`) for app overlays:** works without a reload, but puts them above vQA's toasts
  and palette.
- **A warm kit page at idle instead of spares:** the process and code cache are ready, but each new holder still
  builds its document and evaluates the kit (first open 130 ms, warm 66 ms).
- **`Origin-Agent-Cluster: ?1`:** crashes Electron 45.
- **Only the runtime's focus request, without the Blink feature:** app code can call the original `focus` and take
  vQA's field. Kept as the fallback if Chromium drops the feature.

## Consequences

- `contract.ts`'s "sender is the window's main frame" becomes true: only vQA code runs there (ADR 0003, F47).
- The window's CSP drops `blob:` and `'unsafe-inline'` from `script-src` in production (`'unsafe-inline'` stays in
  `pnpm dev` for React Refresh).
- A spare asks its app's build at idle (`apps.build`), so an app with a place in vQA is compiled, its migrations and
  packages' install scripts run and its server.ts child started after launch, before it is opened; the child stops
  after 5 idle minutes as before.
- Each installed app with a place in vQA costs about 10 MB for its spare frame while vQA runs.
- `SidebarInset`'s boot animation uses fill mode `backwards`, and nothing between a page's placeholder and the window
  may create a containing block or a stacking context.
- `BlockingFocusWithoutUserActivation` blocks only sandboxed frames, or frames whose `allow` says
  `focus-without-user-activation 'none'` (probed on Electron 45): the app iframe must keep its `sandbox`.
  `vqa-artifact:` iframes (PDFs) have neither, so they focus as before, on load and after a click.
- Keys relayed from a page are untrusted. A vQA handler that answers for the user must ignore a target outside its own
  pane.
- Drags between a page and vQA go through a relay; what it can't reach:
  - drops into a session browser and into the terminal: browsers are other web contents, where Chromium's rule lets
    the native drag through (not tested); the terminal takes no drops today;
  - vQA's own drag types (artifacts, Files-tab paths, an app item) into a page, and an image's file;
  - while hovering a plain text field, no drop caret shows where the text will land (it lands at the point);
  - a page can make up a drag within 5 s of a press in it: its text into the vQA field at a point it picks.
- Walked (CDP drag interception, frames on and off alike): items and text to the message box, text to
  Settings' search, vQA text into a page's field and drop zone, a card moving between its page's columns.
- Residual differences: the page's edge can lag one frame behind a live window resize;
  an overlay opened within 150 ms of a pane resize can shift the page for one frame.
