# App items to chats

An item (`AppItemData`: title, key, kind, meta, text = its content as the app has it, url, path = its page in the app,
files and image = what is copied with it, `main/files/CLAUDE.md`)
is one shape for anything an app hands over. `toObject` adds the app's `source` and it becomes an app-item pill in the
message (the composer: `src/renderer/src/chat/CLAUDE.md`).

- Its pill in a message or the transcript opens the item in its app, a tab of that chat's session
  (`pages/CLAUDE.md`); an item without a path opens the app. Once the app is uninstalled: a tab saying so, with Install;
  an item with only a `url`, that page in the browser.
- `problems` (SDK 1.3: a batch's failed tests) gives its pill the red dot, as a core kind's problems do.
- `draggable(item)` sets only the drag type `APP_OBJECT_DRAG_TYPE`: a text/plain would be typed into the message box
  by its editor. Dropped, the pill lands at the drop point; Attach to chat puts it at the message's end.
- `AttachToChatMenuItem` (for a DropdownMenu): one item when a chat is on screen, else a submenu of the open chats.
- `startSession(item | null, { prompt, project, send })`: asks for the project, then opens its new session
  page with the pill then the app's words in the box, not sent; with `send` they go at once. Dismissed, it resolves
  to undefined.
- The picker ("Start session in", `StartSessionPicker`) opens at the button pressed or the menu's corner
  (`last-press.ts`, so any app's own button works); from an app's page (its iframe has the focus: its presses and
  keys never reach Renshi's window), across the page's top. The likely project comes first, highlighted (`likelyFirst`: where
  the items were worked on last, the session on screen's, the last pick for the same key prefix or app, the latest).
  From 8 projects a Find project field; one project = not asked; none = the ways to add one, the session then starting
  there; `options.project` = the user chose it in the app, not asked.
- Sessions linked to an item (`useLinkedSessions`) come from the app items attached or sent in each session, by key,
  per installation (`SessionMeta.appItems`). Main calls the app's server.ts `onSession` when a session starts on its
  item, from anywhere, or a message carrying one goes out.
