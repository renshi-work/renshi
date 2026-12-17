# An app's files

What its pages show, read, open and reveal, and what its items bring to a chat.

- Two folders are the app's: `dataDir` (`<app data>/files`; the database beside it is never served) and, in a session, a
  folder of its own in the session's files, `apps/<installation id>` or `apps/preview-<artifact id>` (`appFolderIn`).
  `appSessionFilesDir(sessionId, source)` makes and returns it; server.ts writes there through a link (`AppSession.filesDir`,
  `../server/CLAUDE.md`). It goes with the session's files. Testing also reads the session's `test-batches`, the
  built-in tests' batches it shows (`AppFileRoots.session.kept`).
  A draft has none.
- `app-files.ts`: the rules, plain Node. A path is absolute (what server.ts handed over) or relative to `dataDir` (what
  to store: it survives a copy of the data); `showInFiles`'s is relative to the session's folder. Judged by where it really
  goes, at each use: the app's code and a session's agents can write links there. An address is no path.
- `fileUrl` = `/files/<token>/<path, encoded as one part>` in the page's own origin. An app's pages share one origin
  whatever the session, so the token says which frame asks: made by the window (`AppFrameHost`), known to main while the
  frame runs (`frameFiles`). So an address ends with its page and is never stored.
- `servePageFile` serves pictures, videos and sounds only (`servedMediaType`), by range (features/files `serveFile`),
  `nosniff` and sandboxed. HTML, SVG, PDF and text would render or run as the app's origin: text goes through `readFile`.
- `showInFiles` and `showInFolder` need the user's press in the frame (`AppFrameHost.needPress`). `sessionFile` refuses
  another session's files in the same folder.
- `item-files.ts`: an item's `files` and `image` are copied into its folder (`files/`) as it is attached, from the
  session its page showed in or the chat's; the item then names the copies, relative to its folder. One that cannot come
  (gone, too big, past the limits `ITEM_FILES`) is left out and said (`AppItem.leftOut`, to the user and the agent): the
  item itself always comes. The app's `onSession` hears the item without them.
- `handed-files.ts`: the files a page hands over, bytes and a name, never a path (SDK 1.4: `saveFile`, `saveFiles`,
  `openFile`, an item that is a file): `../../renderer/runtime/CLAUDE.md`.
