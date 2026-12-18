# Browsers in the renderer

Two pieces: the workspace's browsers (`useWorkspaceBrowsers`; core's `WorkspacePills` draws their pills) and
`BrowserPanel`, the browser shown. The feature's map, seams and rules are in `../CLAUDE.md`. No hover tooltips on the
pills (core's rule); the panel's toolbar buttons have theirs, opening upward because the page's native view would hide
them.

## The seam with the workspace

`WorkspacePanel` only places them: it calls the hook with the session, the active chat, the chats a browser can be
given to, the project and its environments, the browser its pills show (`shownId`) and its ways out (`onShow`, which
opens that browser's pill; `onShowChat`, `onSettings`), and renders `BrowserPanel` with the hook's `panel` (keyed by its
browser) while one shows; a capture goes where the chat targets (`chat/chat-targets`) send it. It stays the session
channel's subscriber: every request goes to the hook's `run` first, which takes the browser commands and says whether
it did. The hook is generic over the chat (`StripChat`, `StripSession`).

The hook lists the session's browsers in identity order (`inIdentityOrder`: the project's identities, then others,
Private last), the pills' first order. It holds, per session for the launch, the browser shown last; the dialogs it
asks (`WorkspaceBrowserDialogs`: Close while an agent acts, Clear sign-ins) stay inside the workspace while it shows;
requests wait for the shown browser's panel (find, a tool, History, the bookmark card, the address bar's focus). It
registers the shown browser as the `workspace` find host (features/find).

## Decisions (`strip.ts`, tested in Node: read it for each command's effect)

- Open browser (⌘⇧B) brings up the browser looked at last, else one the active chat drives, else the first; with none,
  ⌘⇧B, ⌘T and ⌥⌘I open a Private one. Showing a browser opens its pill, and the workspace with it.
- ⌘W, ⌥⌘←/→, ⌘P, ⌘Y, ⌘L and ⌘D act only on the browser on screen (print and bookmark only on a page).
- The palette's browser commands show the browser, then act. ⌘G steps through the page's search, or opens find when
  there is none.

## A browser's pill

- The globe, the driver's badge only while several chats drive browsers, and its label (`browserLabel`: the name it was
  given, else its page's title, site or "New tab"; with several pages, whose titles are in the row under it, its own
  name: "Private 2", "Admin"). Double-click, F2 or Rename edit the name in place (`BrowserNameField`). × closes the
  browser, asked first only while the driver's agent runs; the context menu adds Identity settings… for an identity
  browser.
- New browser (the launcher's row, the + menu's submenu: `NewBrowserMenu`, `NewBrowserItems`): the project's
  identities ("n open"), then Private, then "New identity…" (`NewIdentityPopover`: a name field over the identities
  the project does not use yet; Enter takes the first row). A pick opens a browser of the user's own and shows it.

## The panel (`BrowserPanel`)

- Its pages are a row of `SubTab`s (`BrowserTabStrip`: plain text, the shown one underlined) only from two on, New tab
  after the last; with one, New tab is in the toolbar. `toolbar.ts` (pure, tested) places the controls: below 640 px
  Comment (but while picking), the viewport and Full screen are in ⋯ only, Screenshot makes room for a pick or a
  recording, and the address keeps 96 px, but while recording. A control that goes away with the focus hands it on
  (`focusHeir`, by `data-focus-part`).
- While any overlay is open (core's `useOverlayOpen`, or a `useOverlayHold` such as the address bar's list), the panel
  swaps the native view for a still picture of the page, taken when the address field gets the focus so it is ready.
  The History view hides the view and draws over its area.
- The page tools (Comment, Screenshot, Record, DevTools) are icons named in their tooltips; their shortcuts and the
  palette reach the panel as a `browser-tool` `WorkspaceRequest` from App only, so a toggle fires once. Picking and
  recording show as a 2 px frame; the agent acting, a glowing one. Below 640 px the record button drops its step count.
- Full screen (core's `workspace/full-screen.ts`): the toolbar's button, the ⋯ menu, the Browser menu, the palette and
  ⌃⇧F / Shift+F11 (`full-screen` effect, through the hook's `onFullScreen`). The row of pages is then the window's top
  bar, with one page too (44 px, dragged by its empty space, Exit at its end, no tooltips); Esc leaves when
  `escapeLeavesFullScreen` agrees (in the page the page keeps Esc). `banner` is a row right under the toolbar.
- Find in page has its own row between toolbar and page (nothing floats over the native view); the field takes the
  caret only once no menu or dialog is open. The pick row takes its place. After Stop, captures' `RecordingSavedRow`
  sits above the error row while the recording waits in a message box (`recording-notice.ts`: kept per browser for the
  launch, so it is back when the browser shows again; `noticeChat`).
- The address bar shows the page's identity at rest and the full URL on focus. Its suggestions (`browser-suggestions.ts`,
  tested): what Enter does, then bookmarks, the project's environments (the session's first), then history pages
  (this project's first; typed ones count more, the agent's less). Pages are read once at focus and filtered per key;
  no inline completion after a deletion; ⇧⌫ forgets a history page.
- The bookmarks bar shows while `Settings.bookmarksBar` is on and the browser has bookmarks; the star or ⌘D adds the
  page and opens `BookmarkCard`, saved when it closes. A new tab with no page lists environments, bookmarks (when the
  bar is hidden) and the five pages this browser visited last in the project.
- History (⌘Y): this browser's history by day, scoped to the project or every project for an identity; "Clear all…"
  asks inside the workspace.

## Extensions in the panel (`extensions/`)

- `toolbar-extensions.ts` (pure, tested) says what shows: pinned icons, then the puzzle (`ExtensionsMenu`), on an
  identity browser with any; none on a Private one (⋯ says why). Narrow, the icons fold into the puzzle. While a chat
  drives the browser, what agents can't use is grey with a mark (its popover: Take back). A popup opens once no
  overlay is open, anchored to its icon; any overlay closes it.
- `ExtensionRows` (a row under the toolbar, per browser): adding, added, failed, and the Private browser's store row
  ("Open in" an identity). The hook asks the store's consent (`ExtensionConsentDialog`) and Remove inside the workspace.

## Settings

Settings → Browser (`browserSettingsPage`, page id `browser`; the old id `downloads` resolves to it): the app's
identities, each opening `IdentitySettings`, an identity's one editor (rename in place, its Description, its
Projects: a switch per project, `IdentityProjects`, hidden with no project; language, time zone, appearance,
bookmarks, Clear sign-ins, Clear history, Delete), where links open and the Private browsers' bookmarks.

An identity's Extensions (`extensions/settings/IdentityExtensions.tsx`, between Bookmarks and History; boards 4a–4k): main's
list with settings' switches over it (`extensions/settings/extension-rows.ts`, tested: a row's line, `switchIntent`), "Agents can use it"
asked first (`AgentAccessDialog`), adding rows from `progress`, Add extension (store, pasted link, folder) ending in
`ExtensionConsentDialog`, Remove in `RemoveExtensionDialog`; their words are `../shared/extension-copy.ts`. The store and
Options open in the session Settings came from (`SettingsPageProps.leaveForSession`).

`OpenLinksIn` is the row; `link-browsers.tsx` gives the links of a chat and of the workspace their browsers
(`LinkBrowsersContext`, `src/features/links/CLAUDE.md`).

Project settings → Browser
(`ProjectBrowserIdentities`): the identities given to the project, read only, each with its extensions and what agents
meet of each (6c), each row opening its page, and "Manage identities…". `NewIdentityForm` is the workspace menu's quick create (it gives the new identity to the project).
`ClearIdentityDialog` names every project a clear signs out.
