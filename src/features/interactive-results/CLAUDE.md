# Interactive results

A page an MCP server ships for a tool's result (MCP Apps, SEP-1865), shown in a frame of its own. Nobody reviewed it: it
is treated as hostile. Why it is built this way: `docs/adr/0011-a-servers-page-runs-in-a-frame-of-its-own.md`.

This feature is given a page and shows it. Getting pages from the agents, keeping them with the chat and placing them in
the transcript are not here yet, so nothing mounts it.

## What it offers

- Main: one `ResultPages` (`main/pages.ts`), made in `src/main/index.ts`. `register({ owner, html, csp })` gives
  `{ page }` (its address and the sites its header names) or `{ failed }`. An address answers until `revoke`,
  `revokeOwned` (a chat or session closed) or `revokeAll` (the window reloads), and is never saved: a reopened chat
  registers again. `LIMITS.pages` are held at most.
- Renderer: `<InteractiveResult>` (`renderer/InteractiveResult.tsx`), given that `page`, the server's name, the call's
  `input` and, once known, its `outcome`. It says once that the page cannot be shown (`onFailed`, with a `ResultFailure`)
  and draws nothing from then on: the caller shows the tool's row instead.
- What the page may ask is the caller's `ResultActions` (`renderer/requests.ts`): `onOpenLink`, `onCallTool`,
  `onReadResource`, `onDraft`. One left out is not offered to the page and is refused. They are read at each request, so
  they may change between renders. The bridge is never touched for it.
- `onCallTool` is called without the user being asked: only for tools of the same server that it lets pages call
  (`callableByPage`). Whether to ask first is the caller's.

## The page's bounds

- `main/page-csp.ts`: its CSP, sent as a header. Nothing but itself, inline code and the sites declared in
  `_meta.ui.csp`, each checked; a bad one is dropped. Never `unsafe-eval`, plugins or a form's target. `main/sites.ts`:
  the sites as the header names them, by the public suffix list.
- `resultFrameKind` (`main/pages.ts`) is what core's rules enforce (`src/main/shell/CLAUDE.md`): no permission, no
  navigation. A refused navigation leaves the page where it is; one the window's CSP stops first (http, https) leaves
  Chromium's error page, which the frame reports as `replaced`.
- `renderer/page-frame.ts` makes the iframe by hand (its `sandbox`, an empty `allow`, `credentialless`), since it must
  outlive the component by the moment its page has to close: `moveBefore` puts it in a hidden holder for
  `LIMITS.teardownMs`. Its cleanup is a layout effect for that: later, the frame is already out of the document.
- Until it gives a height the page is unseen and `inert`: it paints its own ground, white in a dark window. One that
  gives none is shown at the loading height once its result is there; one that says 0 fails as `empty`.

## Messages

- `renderer/transport.ts` (`FrameTransport`): only from this frame's window and origin, posted to that origin only;
  larger than `LIMITS.messageSize` or over the rate is dropped, and a flood ends the page. Contents are never logged, and
  nothing of a page goes to telemetry.
- `renderer/bridge.ts` is the one file that imports `@modelcontextprotocol/ext-apps`, pinned exactly, with no MCP client.
  Nothing goes to the page before its `initialized`; then the input once, then the result or the cancellation once.
- `renderer/zod-config.ts` comes first in it: zod otherwise tries `new Function`, which the window's CSP reports.
- `renderer/page-context.ts` is all the page is told of Renshi: theme, colours and fonts, its width, the locale. Never a
  path, a session's or the user's name.

## The press rule

- A page opens a link or drafts a message only with a press of the user in its frame: one press, one of them, within
  `LIMITS.pressMs` (`renderer/presses.ts`). The page's own word is never used.
- `main/watch.ts` hears the left button, Enter and Space before any page does, only while a result page is loaded. A
  frame in another process gets its input directly: the window hears nothing of it. The button's place comes from the
  screen's coordinates (`x`/`y` are the frame's own); `PageFrame.heard` asks `elementFromPoint` which element is there,
  so what covers the frame takes the press.
- The page's request may arrive before main's word of the press: it waits `LIMITS.pressWaitMs`.
- Escape in the page gives the keyboard back to the result's section.
- `main/watch.ts` also says that a page did not load, or that its process ended: Electron has no event for the second, so
  it looks at its frames every two seconds.

## Trying it

- DevTools' keys reach a page without Electron's `before-input-event`, so a script's Enter counts as no press; its mouse
  does count. `webContents.sendInputEvent` is the reverse.
- `eval` run through DevTools passes the page's CSP: test it from a timer of the page.
