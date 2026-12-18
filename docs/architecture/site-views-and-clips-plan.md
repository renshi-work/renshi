# Site views and page clips: the plan

Two features of the session's browsers. Investigated 2026-12-18 on `rc` at 292a8628.

1. **Add as a view**: save the page you are on, on its identity, as a view of the project. The view is listed in the
   workspace, and opening it opens a regular browser on that page.
2. **Add to Chat**: right-click an image, or a selection of text with or without pictures, and add it to the chat. The
   browser it came from goes to that chat with the message.

## Decisions (2026-12-18)

Agreed with Anouar over four design rounds. The design: https://claude.ai/artifact/L6d6CEV1wXrtV6A6LbdqQ8 (private).
The generator is kept in `~/renshi/design-sources/web-sites-clips/`.

### Add as a view

- The words are "Add as a view".
- It is a button at the end of the address bar. The same command is in the browser's ⋯ menu and in the palette.
  On a page that is already a view, the button shows that, and a click removes the view.
- One click adds the view to the session's project. Nothing is asked: no project choice, no name field. A row under
  the toolbar confirms it, with Undo.
- It is offered only on identity browsers and only on web pages. It is not offered on Private browsers, whose sign-ins
  do not last.
- A view is a saved shortcut: an identity, a URL and a name. It is listed with the apps' views in the workspace's
  + menu, in the launcher (list and rail) and in the palette. It shows its favicon and name, not its identity.
- Every click on a view opens a **new**, regular session browser on that identity at that URL. Clicking three times
  gives "Tidemail", "Tidemail 2" and "Tidemail 3", by the session's unique-name rule (counting what each tab
  shows: an unnamed browser's page title too, so no two tabs read the same). Nothing limits where the user
  browses from there.
- A view's row has a right-click menu: Rename, Copy address, Remove view.
- The agent and a browser opened from a view: the existing identity rule applies, unchanged.

### Add to Chat

- New items in the page's right-click menu (`page-menu.ts`):
  - "Add Image to Chat" on an image.
  - "Add Selection to Chat" on a selection of text, with or without pictures.
- ⌃⇧Q / Ctrl+Shift+Q (`keys('ctrl+shift+q', 'mod+shift+q')`) is "Add Selection to Chat" while a page has focus. There
  is no shortcut for images.
- The item goes straight to the message box of the chat on screen as a pill, and the user types the rest. There is no
  dialog and no comment step.
- A selection with pictures is sent as its text plus each picture, not as one screenshot.
- "Comment on This Element", the toolbar's Comment button and ⇧⌘K stay exactly as they are today.
- While the agent acts in that browser there is no menu (today's rule) and the shortcut does nothing.

### The browser goes with the message

- The item carries its browser: the browser's name and identity, and the page's title and URL. The pill's hover card
  ends with "Sending gives the browser ‹name› to this chat."
- On **send**, the browser is given to that chat, as Give to chat does today (`SessionBrowsers.setDriver`). The agent
  can then use the same page for more context. A pill taken off before sending gives nothing.
- Edge cases:
  - Another chat drives the browser: the item and its page details go, the browser stays with that chat (one driver
    per browser), and the card says so.
  - The identity is not given to the project: sending still gives that one browser, as the user may do today. The
    card says so.
  - The chat already drives it: nothing changes, and no second note is written.
  - The browser was closed before sending: the item and its page details go, with no browser.
  - The chat runs with "No profile" (no browser tools; `setDriver` refuses it): the item goes, with no browser.

## How it fits the code

### Views

- New setting `ProjectSettings.siteViews?: SiteView[]` in `src/shared/core/projects.ts`. A `SiteView` has `id`,
  `identity` (a `BrowserIdentity` id), `url`, `name` and an optional `favicon` (a data URL under 64 KB, as the tab's).
  In code, "site view" keeps it apart from an app's `AppView` and Electron's `BrowserView`. The UI says "view".
- Settings actions `siteView.add`, `siteView.rename` and `siteView.remove`, through `applySettingsAction`. The URL is
  checked like a bookmark's (`checkBookmarkUrl`: a scheme, never a user name or password).
- `access.ts`: `{ userOnly }` for the first version, because these are the user's own shortcuts. Tools for the agent
  can come later. Add a `SettingRow` and a search row in Project settings → Browser, listing the project's views with
  Rename and Remove.
- Deleting an identity drops the views on it, in every project.
- Opening a view: `browsers.open` with `{ identity, url, name }`. Main gives the name a unique suffix in the session
  and moves the identity's "last used", as for any identity browser.
- Workspace: a "Views" section in `launchItems` (the + menu), the `WorkspaceLauncher` rows, the palette rows, and a
  right-click menu on a row. The browser opened is a normal browser pill (`syncBrowsers`). Nothing new in `pills.ts`.
- `BrowserPanel`: the address-bar button and its four states (not a view, already a view, Private: none, not a web
  page: none), the ⋯ item, and the confirmation row with Undo, placed like `RecordingSavedRow`. A view matches the
  page when the identity matches and the URL matches up to its hash.

### Clips

- A new capture kind, `Clip`, in `src/features/captures/` (same seams as the others). It is listed in the Captures tab
  and kept in `<session files folder>/clips/<time>-<id>/`. It holds:
  - `image` or `selection`;
  - the text (a selection's, as Markdown-ish plain text, capped and marked when cut);
  - the picture files;
  - `browser`: id, name and identity;
  - `page`: title and URL.
- From the page menu (main): `PageMenuActions` gains `addImage(point, srcURL)` and `addSelection()`. Like a recording
  (`SessionCaptures.keep`), main makes the clip and attaches it to the chat on screen. The composer rings the pill
  (`chat/composer/arrivals.ts`).
- Reading a selection: a script in an isolated world of the frame walks `getSelection()`. It returns the text and,
  in order, the pictures' absolute URLs (`img` `currentSrc`, CSS background images left out), at most 10 pictures.
- Reading a picture: from what the page itself loaded (CDP `Page.getResourceContent` through the tab's debugger
  lease), never a request of Renshi's: the page names the addresses, and a request with the identity's cookies to any
  of them (an intranet host) would be the page's to aim. A picture the page did not load is not read. `data:` URLs are
  decoded; `blob:` URLs are read in the page. Each is capped at 10 MB
  and must be an image type. When a picture cannot be read, the row under the toolbar offers a screenshot instead,
  which is the existing ⇧⌘S path.
- The shortcut: `SHORTCUTS.addSelectionToChat` becomes a menu accelerator. Its command reaches the browser on screen,
  which reads the selection of the focused frame. It does nothing while the agent acts, or when there is no selection.
- Prompt (`main/agent-text.ts`, `clipPrompt`): the page's words go fenced (`untrusted`), then the pictures, then
  "From the browser ‹name› (‹identity›), page ‹title› ‹url›." When the browser was given with the message, the given
  note says so.
- The renderer kind: the pill (a thumbnail, or the first words), and the hover card (`CaptureAttachmentDetails`) with
  the picture or text, the page, and the browser line or the reason there is none.

### Giving the browser on send

- In the captures slice's `beforeSend(chatId, attachables)`: for each clip whose browser is open in the session,
  call `setDriver(browser, chatId)` unless it is driven by another chat, already by this one, or the chat has no
  browser tools. `setDriver`'s `given()` writes the note the agent reads.
- Check that `beforeSend` runs before the notes are collected (`Chat.deliver`), so the note goes with this message,
  not the next one. Test it on the slice's fake host.

### Telemetry

`site_view_added`, `site_view_opened` and `capture_added` with `kind: 'clip'`, plus flags such as `pictures: n` and
`browserGiven`. Never a URL, a title or page text.

## Work, in waves

Wave 0 (the lead, on `feature/site-views-clips` from `rc`): the shared types (`SiteView`, `Clip`), the settings
actions' signatures, `access.ts`, the shortcut entry, the contract additions, the Attachable kind registered in the
three composition lists with stubs. Then `pnpm check`.

Wave 1, in parallel worktrees:
- **views-main**: the settings actions and their checks, identity deletion, opening a view (`browsers.open` with a
  name), and their tests.
- **views-ui**: the address-bar button and its states, the ⋯ and palette items, the confirmation row and Undo, the
  + menu, launcher and palette rows with their right-click menu, Project settings → Browser.
- **clips-main**: the page-menu items, the selection script, reading pictures, the clip's files and prompt, the
  shortcut, and the agent-acts guard, with tests on fakes.
- **clips-ui**: the renderer kind, the pill and hover card, the arrival, the error row.
- **give-on-send**: `beforeSend` and its five cases, with tests on the slice's fake host.

Wave 2 (the lead): merge, `pnpm check`, `pnpm build`, `pnpm smoke`, a `pnpm try` check that adds a view, opens it
twice, adds a selection with a picture and sends it (with the fake agents set first). Then the docs: browsers' and
captures' `CLAUDE.md`, `src/renderer/src/workspace/CLAUDE.md` and `GLOSSARY.md` ("site view", "clip").

## Not in this work

- On Windows and Linux, "Comment on an element" (`mod+shift+k`) and "Show or hide the bookmarks bar"
  (`keys('mod+alt+b', 'mod+shift+k')`) are both Ctrl+Shift+K (`src/shared/core/shortcuts.ts`). This is a separate fix.
- Tools for the agent to add or remove views.
