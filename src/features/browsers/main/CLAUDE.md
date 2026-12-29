# Browsers in main

`WindowBrowsers` (the app window's, every open session) → `SessionBrowsers`
(`session.browsers`, one session's) and `ChatBrowsers` (`chat.browsers`, one chat's side) → `WorkspaceBrowser` (one
browser) → `BrowserTabs` → `BrowserController` (one tab, `browser.ts`). Map and rules: `../CLAUDE.md`;
identities and bookmarks: `identities/CLAUDE.md`; history: `history/CLAUDE.md`.

## A session's browsers (`session-browsers.ts`)

- A browser opens on the given URL or the environment's; one an agent opens is its chat's current one.
  Names are unique.
- `setDriver` gives a browser to a chat or takes it back; refused while its driver's agent acts.
- `openLink` (a chat link opened on Private or an identity): a tab in a browser of that kind no chat drives, the one shown
  last first, else a new one. A driven one is passed over, idle too: its agent would see the page.
- On load: Private browsers are dropped (their storage was in memory), an identity browser goes with its identity, a
  legacy browser lives only while its chat is open; each open chat with a `browserPartition` gets its legacy browser
  back (labelled Private, driven and opened by it), also when reopened.
- Closing a chat closes the browsers its agent opened (a legacy one keeps its storage), gives the handed-over ones
  back. Closing a legacy browser by hand clears its partition and `browserPartition`. A dropped draft's: `discard`.

## A chat's side (`chat-browsers.ts`)

- The current browser is the one its agent's tools act on, else the first it drives. A browser call with none opens a
  Private one; the first call after the user took the current one back is refused ("The user took back…").
- Browsers given or taken since the last message become a note before the agent's next one.
- Each Playwright MCP call marks the agent as acting in the current browser until 30 s without one (`BROWSER_QUIET_MS`)
  or the turn's end: the page's frame glows, the overlay below shows, downloads count as the agent's, the page menu is
  off and the browser cannot be taken.

## The window's browsers (`window-browsers.ts`)

- `views` (`browser-views.ts`) places every tab's native view and DevTools. All stay attached (background tabs keep
  rendering), share the bounds the renderer reports (CSS px × zoom), hide while no session is on screen;
  only that session's shown browser shows its DevTools.
- `show(id)`: the browser the workspace shows, whatever chat is active (pages opened, active tab raised).
  `pageOnScreen()`: the menu's page and find items; `shownIn(session)`: the paperclip's "Screenshot the page".
- `reset()`: the interface reloaded (no cleanup ran): nothing is shown or placed until it says so; pages live on.
- `zoomFocused`: the View menu's zoom keys. A focused page zooms itself in Chrome's steps, a focused DevTools by half
  a level; false when no page has focus, then the renderer zooms the browser whose panel has focus, else the app.
- An identity deleted closes its browsers in every session, clears its partition and drops its history;
  `clearIdentity` clears the partition and reloads its browsers signed out, keeping the history.

## Tabs and the Playwright bridge

- A browser is a set of tabs on one partition. The toolbar, comments, DevTools and the agent act on the active one; a
  recording stays on its tab. Popups and `target=_blank` become tabs (`window.opener` kept), always last so Playwright
  MCP's `browser_tabs` indexes match the strip. Not persisted; closing the last leaves a blank one.
- Playwright connects to `CdpBridge` (`cdp-bridge.ts`): a loopback `ws` server behind a random path (one client, no
  `Origin`) holding only the tabs `pageFor` exposes, never the app window, each on its own CDP session. Only that
  session's and its children's events go out, no extension's; a page gets no `Target.*` but `setAutoAttach` /
  `getTargetInfo`; screenshots go through its `capture`.
- One context for all: `scopeToTabs` shows each Playwright MCP server its browser's tabs (`agentTabs`); `hookPage`
  replaces `bringToFront` (show the tab) once per page.
- A chat's Playwright connection is one proxy forwarding each call to a server bound to its current browser (one per
  browser, made on first call): switching or handing over re-binds it, no new connection. Listing opens none.
- MCP root: the session's folder. `secrets`: the agent types a name, never sees the value; `SECRET_URL_PARAMS` are
  `redactUrlParams`.
- `browserCallArgs` drops `_meta`, keeps files the agent saves (`OUTPUT_FILE_PARAMS`) in the output folder (no hidden
  name, only data, text or media) and refuses files given to a page (`INPUT_FILE_PARAMS`) outside the session's
  folder and the output folder, saying to copy them in. `browser_route`: no `upstream`; `allowOrigin` only mocked.
- No debugging port: packaged builds drop `--remote-debugging-*` (`src/main/shell/launch-switches.ts`), no inspect fuse.
- Accepted: an approved `browser_navigate` takes what the agent read anywhere; controls: identities, `secrets`.
- Only reviewed tools (`browser-tools.ts`): the bridge lists `BROWSER_TOOLS` and Renshi's `browser_paste_files`
  (`paste-files.ts`: a `paste` event, never the clipboard), refusing the rest before a
  browser is chosen. `REVIEWED_OFF` says why one is off. `@playwright/mcp` pinned,
  `playwright-core` to its exact one; `browser-tools.test.ts` fails on a new tool or parameter until reviewed.

## The page (`browser.ts`, `page-menu.ts`, `agent-overlay.ts`)

- HTTP sign-in: a tab answers `login` for basic and digest (never a proxy) and only once, so a refusal is not retried;
  changed sign-ins clear the partition's auth cache.
- The favicon comes through the tab's own session as a data URL (the renderer's CSP allows only `data:` images),
  dropped over 64 KB.
- A tab's `webContents.debugger` is used only through a `debuggerLease` (its emulation, recordings, the picker,
  `CdpBridge`): commands sent inside its events and the last release's detach go out a turn later (crashes).
- DevTools: a fresh view per opening through `setDevToolsWebContents`; closing tears it down here
  (`closeDevTools()` emits no `devtools-closed`). The console count resets on navigation.
- Find is per tab, searching the new page after a navigation, clears highlights for bug-report screenshots. Report
  and bug screenshots never open a browser.
- The right-click menu is the OS's own (`Menu.popup`), never Radix, so the page stays live. "Comment on This Element"
  picks the element at that point; "Add Image to Chat" / "Add Selection to Chat" make a clip (captures), as ⌃⇧Q does
  in the shown browser's focused page (`WindowBrowsers.addFocusedSelection`). No menu or ⌃⇧Q while the agent acts;
  extensions' items precede Inspect.
- Spellcheck: Chromium's; off macOS in the identity's language.
- The agent's cursor and glow run in an isolated world, one element with a closed shadow root (`aria-hidden`, `inert`),
  CSSOM and Web Animations only (strict CSP pages allow them); redrawn on `dom-ready` at the last pointer position, left
  out of bug-report and Playwright screenshots (`withoutAgentOverlay`). Its colour copies the `agent` token as a hex:
  change both. The user's mouse moves it too.

## The agent's browser tools (`agent-browsers.ts`, `tools.ts`, `extension-asks.ts`, `briefing.ts`)

- `list_browsers`, `open_browser`, `rename_browser`, `switch_browser`, `close_browser` on the `qa` server. An
  identity given to the project opens unasked; one it lacks is refused and its browsers never listed. Checked on each
  call, page tools too (`ChatBrowsers.current`): a browser it opened on one taken away goes back to the user. Rename:
  its own. Switch: its own at once, the user's after asking (not in Full access), another chat's never. Close: only
  the ones it opened. The prompts' words: `@/chat/composer/permissions.ts`.
- `ask_user_to_sign_in` and `request_browser_extension` (`extension-asks.ts`): the agent's asks, `../CLAUDE.md`.
- The briefing's Browser section: kinds, bookmarks, how to choose, sign-ins, each identity's extensions
  (`identityExtensionFacts`: a switch is a change). What is open now is `list_browsers`' job.
