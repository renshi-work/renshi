# App items to chats

An item (`AppItemData`: title, key, kind, meta, text = its content as the app has it, url, path = its page in the app,
files and image = what is copied with it, `main/files/CLAUDE.md`)
is one shape for anything an app hands over. `toObject` adds the app's `source` and it becomes an app-item pill in the
message (the composer: `src/renderer/src/chat/CLAUDE.md`).

- Its pill in a message or the transcript opens the item in its app, a tab of that chat's session
  (`pages/CLAUDE.md`); an item without a path opens the app. Once the app is uninstalled: a tab saying so, with Install;
  an item with only a `url`, that page in the browser.
- `problems` (SDK 1.5: a batch's failed tests) gives its pill the red dot, as a core kind's problems do.
- `draggable(item)` sets only the drag type `APP_OBJECT_DRAG_TYPE`: a text/plain would be typed into the message box
  by its editor. Dropped, the pill lands at the drop point; Attach to chat puts it at the message's end. It also gives
  `data-renshi-item`, which the item highlight (Settings → Appearance, `../item-highlight/`) draws on: spread it whole,
  or first and then the element's own drag handlers (the boards' column moves).
- Attach to chat (`frame/runtime/AttachToChat.tsx`, on `FrameState.chats`: the chats in progress, the one on screen
  first, each with its dot and project): `AttachToChatButton` (SDK 1.3) and `AttachToChatMenuItem` (a DropdownMenu's)
  make the same choice. No chat in progress: their press starts a session with the item ("Start a session with this
  ‹kind›"); only the chat on screen: it goes there; else they list "New session" and the chats. `attachToChat` with no
  chat named and none on screen starts a session too (`attach` with `chat: 'new'`). Into a chat not on screen the page
  stays: the frame's toast "Attached" names it, its Open shows that chat (`openSession` with `chat`).
- The new session page on screen (a draft, `FrameChat.draft`) is the first chat in progress, its item a pill of the
  unsent message; not while that message is being sent. There the list leaves out its own "New session"
  (`offersNewSession`): that page is the only one; with no other chat in progress the press goes straight to it. Ask
  agent sends, so it never lists the page (its message is sent from its own box).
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
- An item that is a file (`AppItemData.file`, SDK 1.4: an email's attachment): attach, Start session and a drag hand
  its name, type and bytes (base64, 50 MB at most: `shared/files.ts`) to main's `attachItem`, which makes it an Upload
  of the session from the bytes alone (`appFileUpload` in `main/files/handed-files.ts`, the uploads' own limits): the chat gets
  the file, not an app-item pill. Never a path or a source from the page. Attach and Start session with a file need the
  user's press in the frame (`AppFrameHost`), as a drag out does.
- A selection or a search (`AppItemData.set`, SDK 1.6): its card lists when it was taken, the query, how many, the first
  five rows. The agent gets (main's `kind.ts`) a fenced set as of that time: its first rows, the ids inline up to 200
  (beyond, a file `ids.txt`), and the call of the app's tool that reads the rest, named as this chat sees the server, or
  a line saying that tool is not in this chat. Ask agent's item goes straight in its message, never the draft
  (`main/ask.ts`, `Chat.sendOwn`).
