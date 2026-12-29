# Commands

A menu item, its shortcut, a notification's click (`AppCommand`, `shared/core/commands.ts`, main's `command` event) and a
palette entry (`PaletteCommand` = `AppCommand` | `PaletteOnly`) all run through `dispatch(command, origin, ports)` in
`commands/dispatch.ts` (ADR 0005): one switch, each menu / palette difference written on `origin` in its case and
listed as a row of `dispatch.test.ts` (the origin table; add a row with any new difference). An app page's command (`app-command`) and its keys' sheet (`app-shortcuts`) go by their place to features/apps (`runAppCommand`, `showAppShortcuts`). `CommandPorts` is what
dispatch reads and does; App builds it each render and gives the menu's subscription the latest through a ref.

App is the only subscriber to main's `command` event. The setup gate holds the menu's commands but Settings, zoom and
Edit › Undo / Redo; the palette is not gated. The dictate key is never gated: it goes to the message box on screen, the
new session page's too (`composerOnScreen`), else nowhere.
Edit › Undo / Redo goes to the find row, then the app page holding the focus (`appEditHistory`), then the focused
editor, else main.
Toggle Sidebar and Toggle Terminal from the menu go first to the app page whose editor claimed ⌘B / ⌘J (`appEditorKey`;
`src/main/shell/CLAUDE.md`).

What a command asks of the session's screen is a **Session request**
(`SessionRequest` in `lib/workspace.ts`), posted to the active session: `commands/session-channel.ts`
`post(sessionId, request)` / `subscribe(sessionId, target, handler)`, target `workspace` (WorkspacePanel) or
`chat-pane` (SessionView, `requestTarget`); synchronous to a mounted subscriber, else held per session and target and
delivered once when it subscribes, dropped when App leaves the session (`leave`, in `open` / `leaveSession`).

On the new session page (a draft) App's `post` lets through only what opens there (`draftTakes`, on the workspace's
`draftDisabled`: an app's view, a site view, Files while no separate copy is chosen, and every browser command and
request, Comment, Screenshot and Record included), the menu's and the palette's alike, to the draft's id; the rest
(Terminal, Run, Commit, the greyed tabs) comes with the first message.

The menu's session commands (`CHAT_COMMANDS`, `WORKSPACE_COMMANDS`) are posted as they are, ungated (`{ kind: 'chat' }`,
`{ kind: 'command' }`), and run there as they always did (the `forwardToFind` checks of ⌥⌘W and ⌥⌘L included);
SessionView posts its own (Commit…, a ⌘-clicked link, a clicked attachment), and "Edit with the agent" posts its
artifact after opening the session. Counters stay only inside a screen (Chat's `compose`, the workspace's
`commitFocus` / `focusAddress` / `toggleRequest`). A new `AppCommand` fails typecheck until dispatch has its case.
