# Session workspace

The right side of a session, shared by its chats: `WorkspacePanel` (what the pills show), the pills and their state
(`pills.ts`, `WorkspacePills`, `WorkspaceLauncher`), the tab registry (`tabs.ts`, `tab-entry.ts`, `core-tabs.tsx`; see
`src/renderer/src/CLAUDE.md`), the Context tab (`ContextPanel`) and the list-tab shell every list tab is built on
(`list-tab/CLAUDE.md`).

## Chat / workspace split

- `SessionView` is a horizontal `ResizablePanelGroup`: the chat keeps its pixel width when the window changes, the
  workspace is `collapsible` to 0. One width for both modes, so switching between chat and browser never moves the
  handle. The split (`renshi:session-split`, saved only from a drag of the handle) is shared by every session; whether
  the workspace shows is each session's (its pills' `hidden`) and glides, except under reduced motion.
- The toggle at the session bar's far right (`WorkspaceToggle`, in its own slot after Open in, while there are pills), a
  double-click on the handle and dragging it closed hide (`hide`, as the user) or show it. While hidden, the toggle
  carries its pills' most urgent dot (`workspaceDot`: an approval, then something at work, something new, unsaved edits, and last a
  shell running something, which a dev server does for hours). One map gives every dot its colour and words (`DOTS`, `PillDot.tsx`).
- The browser's native view follows through `BrowserPanel`'s ResizeObserver: the renderer reports CSS px and main
  scales them by the window's zoom factor (`src/features/browsers/main/CLAUDE.md`).

## The browser's full screen

- `full-screen.ts` (pure parts tested): one launch-only flag `{ sessionId, browserId, chatId, news }`. Entering and
  leaving write no pref and dispatch nothing to the pills: App hides the sidebar, `SessionView` the bar and the chat
  (mounted; the chat's panel leaves the row's flow, the split untouched), so leaving restores the layout as it was.
- `keepsFullScreen` ends it when another pill, another chat or no browser shows; leaving the session unmounts it. ⌘B
  only leaves; a capture stays in its chat (not activated), and one sent to a new chat is followed (`fullScreenAfter`'s `followChat`: main activates that chat); what the agent opens joins the pills (`agentOpened`'s
  `hold`) without taking the screen.
- The exit button carries `fullScreenDot` (a waiting chat, the agent at work, `newsAfter`); a waiting chat's
  `ApprovalElsewherePill` sits under the browser's toolbar, its Review leaving for that chat's question. Main mirrors
  the flag only for the Browser menu's check (`browsers.setFullScreen`).

## Pills: only what is open

- `pills.ts` (pure, tested): per session for the launch, the open pills (`tab:<id>`, `browser:<id>`, `app:<view id>`,
  `app:page:<id>`, `terminal`) in one order, the one shown and the one before (`previous`), `hidden`, `userHid`, the launcher's names,
  and `seen`. `WorkspacePanel` reads it, renders `WorkspacePills` into the session bar's slot (with the + while shown) and, with no
  pills and the workspace hidden (`launcherShows`), `WorkspaceLauncher` into the chat pane (both through portals); it
  stays mounted while hidden. Only the shown pill's content is mounted.
- Every explicit way to open something dispatches `open` (its pill, shown, the workspace with it, `userHid` cleared):
  the + menu, the launcher, a tab's shortcut, `show-tab`, `reveal` (attachment chips, check_app), "Show diff",
  Commit…, the counts of changes and commits to push, a browser shortcut or link. Pressing a pill shows it (the shown one stays: the toggle hides); × closes a
  pill (a browser's closes the browser, the Terminal's every shell: both asked first while something acts or runs there; Files asks by `mayClose`); the last one closed hides it and
  brings the launcher back. The Terminal opens like a tab; ⌘J on it dispatches `back` (the pill before it, else hide,
  not as the user); `terminal` gives it its pill when shells are found, and closes it with the last shell.
- What the agent opens (`newAgentItems`: a browser it opened, the first artifact) gets its pill, shown, and opens the
  workspace unless `userHid`. The session's browsers keep a pill each (`syncBrowsers`, identity order); a tab the
  session no longer has, or a view no longer placed, closes (`pruneAbsent`). A recording saved puts the Captures pill
  in the bar, not shown (`add`: the workspace stays as it is), so its new dot says where it went.
- Features' own tabs (`DynamicWorkspaceTabs`, read with `useDynamicWorkspaceTabs`) come and go: `subscribe` and
  `version` say when. An `unlisted` tab has a pill but no row in the launcher, the + menu or the palette; `dot` is its
  pill's dot; `onShown` hears it on screen, `onClosed` its ×. A feature opens them by dispatching to the pills: `add`,
  `open`, `agentOpened` with several keys (the first shown), `replace` (one takes another's place). A feature makes a
  tab known before its pill: `pruneAbsent` closes a pill without one, reading the tabs as they are then.
- The pills look like tabs while the workspace shows: they stand on the bar's bottom edge and the selected one, 1 px taller
  in `bg-background`, covers the bar's line, one surface with the content, which starts flush under it. Their scroller
  clips, so it covers that line too and focus rings are inset. Hidden, none is selected: the chats' pill style. Only the
  selected one has a ×; a middle click, Delete and Close in the right-click menu close any.
- `WorkspacePills`: a `tablist` (←/→, ↵ shows, Delete closes, F2 renames a browser or view),
  dragged to reorder; browsers show the globe, the agent's dot and, when chats share browsers, the driver's badge;
  Changes its count; the Terminal a `success` dot while a shell runs something; Artifacts, Captures, Downloads,
  Uploads and Test Results a dot (`countedTabDot`, Artifacts' its own; Files' says a file has unsaved edits): pulsing while
  something runs there (the agent writing, a download, a batch), `info` when it got items while not on screen (the
  counts the user saw: `seenCounts`, the first look's not new). The + opens `launchItems` (New browser's submenu, the tabs, the views,
  Terminal, Run with their keys); the row scrolls, the + outside it. No tooltips on the bar.
- `WorkspaceLauncher`: a card at the chat pane's right, a list titled "Workspace" until the conversation starts (`sessionStarted`, not `sessionMovable`) and a rail of icons after
  (named in tooltips), the chevron switching ("Show names" / "Hide names"); ↑/↓, ↵. The transcript keeps clear of it
  (`launcherGap`): 48 px for the rail in a pane under 864 px, 192 px for the list under 1152 px.
- `OpenInBrowserContext` (`open-in-browser.ts`) lets a `PageLink` (Captures, Downloads) open its URL in a new tab of
  the browser on screen or shown last, else a new Private browser. Nothing follows the active chat.
- The fixed tabs, in launcher order: Artifacts, Captures, Downloads, Uploads, Test Cases, Test Results (only with a
  Playwright config), Files, Changes, Notes, Context; then the apps' views and the Terminal
  (`src/features/terminal/CLAUDE.md`). The launcher and the + menu leave out a tab its `offered` holds back (Captures
  and Downloads until they hold one, Changes outside git: `unofferedWorkspaceTabs`); its shortcut, the palette and an
  open pill still reach it. Each tab's rules are in its feature's CLAUDE.md. Where a list sits is
  its own header's menu, never the bar's (`list-tab/CLAUDE.md`).
