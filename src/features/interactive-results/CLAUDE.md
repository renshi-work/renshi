# Interactive results

A page an MCP server ships for a tool's result (MCP Apps, SEP-1865), shown in a frame of its own. Nobody reviewed it: it
is treated as hostile. Why it is built this way: `docs/adr/0011-a-servers-page-runs-in-a-frame-of-its-own.md`.

It shows a page in a frame (below), and in a chat (In a chat) gets it from the agent, keeps it beside the chat and gives
it to the transcript.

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
- Until it gives a height the page is unseen and `inert`. One that gives none is shown at the loading height once its
  result is there; one that says 0 fails as `empty`.

## Messages

- `renderer/transport.ts` (`FrameTransport`): only from this frame's window and origin, posted to that origin only;
  larger than `LIMITS.messageSize` or over the rate is dropped, and a flood ends the page. Contents are never logged, and
  nothing of a page goes to telemetry.
- `renderer/bridge.ts` is the one file that imports `@modelcontextprotocol/ext-apps`, pinned exactly, with no MCP client.
  Nothing goes to the page before its `initialized`; then the input once, then the result or the cancellation once.
- `renderer/zod-config.ts` comes first in it (zod otherwise tries `new Function`, which the CSP reports).
- `renderer/page-context.ts` is all the page is told of Renshi: theme, colours, fonts, width, locale. Never a path or a name.

## The press rule

- A page opens a link or drafts a message only with a press of the user in its frame: one press, one of them, within
  `LIMITS.pressMs` (`renderer/presses.ts`). The page's own word is never used.
- `main/watch.ts` hears the left button, Enter and Space before any page does, only while a result page is loaded. A
  frame in another process gets its input directly: the window hears nothing of it. The button's place comes from the
  screen's coordinates (`x`/`y` are the frame's own); `PageFrame.heard` asks `elementFromPoint` which element is there,
  so what covers the frame takes the press.
- The page's request may arrive before main's word of the press: it waits `LIMITS.pressWaitMs`.
- Escape in the page gives the keyboard back to the result's section.
- `main/watch.ts` also says that a page did not load, or that its process ended (looked at every two seconds).

## In a chat

- An agent's pages come from its runner's `Runner.pages`, a `ResultSource` (`page(tool)`, `read`, `tools`, `call`), in
  features/agents' `main/`, for the user's own servers. DeepSeek has none.
  - `ClaudePages`: what its `init` says it does (`CLAUDE_PAGES`); Claude Code asks before a page's call itself.
  - `CopilotPages`: `mcp.enableApps` + `COPILOT_MCP_APPS`, only where the session says `capabilities.ui.mcpApps`. Its
    CLI runs a page's call unasked: `PageAsking` asks first (as for the agent's own call; Full access runs it).
  - `CodexPages`: `codex exec` neither tells servers it shows pages nor reads them, so a side `codex app-server`, run as
    the turns run Codex (`CodexAppServerLaunch`), started at a call of a user's server and ended with the process,
    lists the tools, reads the page and makes a page's call (asked first, `PageAsking`).
- The installed apps' connectors, which Renshi itself is the client of, have their own: features/apps' `ConnectorPages`
  (`chat.apps.pages`, a `ConnectorSource`), whatever the agent. `ChatResults` asks it for its servers' calls (`owns`)
  and the runner's for the rest, so a runner's source never sees a connector's call. A connector's row keeps the whole
  result that passed through the connector (`ConnectorSource.result`), not the agent's copy of it (DeepSeek's is text).
- `main/chat-results.ts`, one `ChatResults` per core `Chat`: at a call's start it asks whether the call's server ships a
  page, marks the row (`AgentItem.page`, so the transcript gives it a frame at once) and reads the page; at its end it
  keeps the whole result. `main/store.ts` keeps them in `<session data>/tool-pages/`, never in the transcript: a call's
  file by a hash of its id, a page by a hash of itself, `SESSION_RESULTS_MAX_BYTES` a session, swept with its chat.
- `main/handlers.ts`, the contract: `open` registers a kept page again (a chat reopened, a session back on screen: the tool
  is never called again), `result`, `height`, `callTool` (only `callableByPage` tools; the user is asked as for the
  agent's own calls, the card saying a page asked), `readResource` (`ui://`, the call's server), `failed`. A chat's pages
  are revoked as it goes (`revokeOwned`).
- The window: `useCallPage` and `callRequests`; core's `chat/transcript/ResultFrames.tsx` puts one frame per server and
  turn above the answer, a tab per call, and in a failed one's place its saved images or its row.
- SDK 1.6, an installed app's own tool's `page`: `ToolPageRef`'s `app` (no `ui://`), kept as `SavedCall.app` with
  `data` (`APP_DATA_MAX`, else its row) and `context` (what its page tells the agent: `pending`, then `told`). `open`
  gives an `OpenedAppCall`; `send` and `context` are the page's `chat.send` and `chat.setContext`. The app's own frame
  draws it (features/apps' `AppResult`), not `InteractiveResult`.
- `main/watch.ts` also hears the image requests of a page shown again from a saved result (`PageSource.reopened`;
  never a call's first showing: a fresh result's addresses cannot have expired). Once all have ended, none loaded and
  `PICTURES_MS` passed since the first lost: all refused (401, 403, 404, 410, ORB) is `expired` (kept: not shown again),
  else `offline` (tried again next time). The call's saved images take its place; without any the page stays.
- Telemetry: `tool_page_read`, `tool_page_call`, `tool_page_failed`, with flags and reasons only.

## Trying it

- `pnpm try` with the fake Claude Code: `try-pages.json` and a call's `result` (`scripts/fake-agent.cjs`).
- DevTools' keys reach a page without Electron's `before-input-event`, so a script's Enter counts as no press; its mouse
  does count. `webContents.sendInputEvent` is the reverse.
- `eval` run through DevTools passes the page's CSP: test it from a timer of the page.
