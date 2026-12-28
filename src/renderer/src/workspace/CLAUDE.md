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
  double-click on the handle and dragging it closed hide (`hide`, as the user) or show it.
- The browser's native view follows through `BrowserPanel`'s ResizeObserver: the renderer reports CSS px and main
  scales them by the window's zoom factor (`src/features/browsers/main/CLAUDE.md`).

## The browser's full screen

- `full-screen.ts` (pure parts tested): one launch-only flag `{ sessionId, browserId, chatId }`. Entering and
  leaving write no pref and dispatch nothing to the pills: App hides the sidebar, `SessionView` the bar and the chat
  (mounted; the chat's panel leaves the row's flow, the split untouched), so leaving restores the layout as it was.
- `keepsFullScreen` ends it when another pill, another chat or no browser shows; leaving the session unmounts it. ⌘B
  only leaves; a capture stays in its chat (not activated), and one sent to a new chat is followed (`fullScreenAfter`'s `followChat`: main activates that chat); what the agent opens joins the pills (`agentOpened`'s
  `hold`) without taking the screen.
- A waiting chat's `ApprovalElsewherePill` sits under the browser's toolbar, its Review leaving for that chat's question. Main mirrors
  the flag only for the Browser menu's check (`browsers.setFullScreen`).

## Pills: only what is open

- `pills.ts` (pure, tested): per session for the launch, the open pills (`tab:<id>`, `browser:<id>`, `app:<view id>`,
  `app:page:<id>`, `terminal`) in one order, the one shown and the one before (`previous`), `hidden`, `userHid`, the launcher's names,
  and `seen` (what the agent had opened). `WorkspacePanel` reads it, renders `WorkspacePills` into the session bar's slot (with the + while shown) and, with no
  pills and the workspace hidden (`launcherShows`), `WorkspaceLauncher` into the chat pane (both through portals); it
  stays mounted while hidden. Only the shown pill's content is mounted.
- Every explicit way to open something (the + menu, the launcher, a shortcut, `show-tab`, `reveal`: chips, check_app;
  "Show diff", Commit…, a link) dispatches `open` (its pill, shown, the workspace with it, `userHid` cleared). Pressing a pill shows it (the shown one stays: the toggle hides); × closes a
  pill (a browser's closes the browser, the Terminal's every shell: both asked first while something acts or runs there; Files asks by `mayClose`); the last one closed hides it and
  brings the launcher back. The Terminal opens like a tab; ⌘J on it dispatches `back` (the pill before it, else hide,
  not as the user); `terminal` gives it its pill when shells are found, and closes it with the last shell.
- What the agent opens (`newAgentItems`: a browser it opened, the first artifact) gets its pill, shown, and opens the
  workspace unless `userHid`. The session's browsers keep a pill each (`syncBrowsers`, identity order); a tab the
  session no longer has closes (`pruneAbsent`); a view no longer placed keeps its tab, saying so. A recording saved puts the Captures pill
  in the bar, not shown (`add`: the workspace stays as it is), to say where it went.
- Features' own tabs (`DynamicWorkspaceTabs`, read with `useDynamicWorkspaceTabs`) come and go: `subscribe` and
  `version` say when. An `unlisted` tab has a pill but no row in the launcher, the + menu or the palette; `onClosed`
  hears its ×. A feature opens them through the pills' `add`,
  `open`, `agentOpened` (several keys, the first shown) or `replace`. A feature makes a
  tab known before its pill: `pruneAbsent` closes a pill without one, reading the tabs as they are then.
- The pills are the chats' (`ChatTab`), on the same line, whether the workspace shows or not; hidden, none is selected.
  Each keeps a 16 px place for its ×, so none changes width: the × shows on the selected one and on hover; a middle
  click, Delete and Close in the right-click menu close any. Their scroller clips: focus rings are inset. No status
  dots on the bar.
- `WorkspacePills`: a `tablist` (←/→, ↵ shows, Delete closes, F2 renames a browser or view), dragged to reorder; browsers
  show the globe and, when chats share browsers, the driver's badge; Changes its count. The + opens `launchItems` (New
  browser's submenu, the tabs, the views, Terminal, Run with their keys). No tooltips on the bar.
- The row scrolls, All tabs and the + outside it. While it overflows, its sides with more fade over 24 px (`scroll-px`
  keeps a pill brought into view clear) and All tabs (`AllTabsMenu`) lists every open pill. `rowOverflow`
  (`row-overflow.ts`, tested) decides both, counting All tabs' width.
- `WorkspaceLauncher`: a card at the chat pane's right, a list titled "Workspace" until the conversation starts (`sessionStarted`, not `sessionMovable`) and a rail of icons after
  (named in tooltips), the chevron switching; ↑/↓, ↵. The transcript keeps clear of it
  (`launcherGap`): 48 px for the rail in a pane under 864 px, 192 px for the list under 1152 px.
- Site views (the browsers' `listedSiteViews`: their identity still exists) are rows of the + menu (`SiteViewMenuItem`),
  the launcher and the palette, never pills: each click opens a new browser on the view's identity at its page. Right-click
  or F2: Rename in place (beside the rail, a small field), Copy address, Remove view (Undo on the browser shown).
- `OpenInBrowserContext` (`open-in-browser.ts`) lets a `PageLink` (Captures, Downloads) open its URL in a new tab of
  the browser on screen or shown last, else a new Private browser.
- The fixed tabs, in launcher order: Artifacts, Captures, Downloads, Uploads, Test Cases, Test Results (only
  standing in for Testing), the apps' and site views (in the + menu's tabs), Files, Changes, Notes, Context; then the
  Terminal (`src/features/terminal/CLAUDE.md`). A feature's tab that cannot open in this session (`unavailable`: a view in
  "All projects" of an app made for Git, a project without Git) is only the palette's greyed row. The launcher and the + menu leave out a tab its `offered` holds back (Captures
  and Downloads until they hold one, Changes outside git: `unofferedWorkspaceTabs`); its shortcut, the palette and an
  open pill still reach it. Each tab's rules are in its feature's CLAUDE.md. A list hides from
  a button in its own header, never the bar (`list-tab/CLAUDE.md`).

## The new session page

A draft (`SessionMeta.draft`, ADR 0009) mounts the same `WorkspacePanel`, so Send remounts nothing.
`launchItems`' `draft` lists every row, the empty Captures, Downloads and Uploads too, but opens only New browser, the
views (not one that `needsSession`) and Files without a separate copy. The rest are greyed (`aria-disabled`, in the
keyboard order), why said once at the foot of the list and the + menu (`launchFooter`; the rail's to screen readers
only); `draftPillDisabled` refuses their pills however asked.

## The Context tab

`ContextPanel` shows what the chat's agent knows now (`chatsClient.context`, `docs/adr/0010-agents-are-told-what-changed.md`):
`pending` on top ("1 change goes with your next message", `context-text.ts`, tested), then the briefing, variables, skills
and files. It reads again on the chat's `context` event and on settings changes, keeping what it shows until the answer.
