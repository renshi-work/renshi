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

- The globe (with a dot: `warning` while its driver waits on an approval, else `agent` while the agent acts), the
  driver's badge only while several chats drive browsers, and its label (the name it was given, else its page's title,
  site or "New tab"). Double-click, F2 or Rename edit the name in place (`BrowserNameField`). × closes the browser,
  asked first only while the driver's agent runs; the context menu adds Identity settings… for an identity browser.
- New browser (the launcher's row, the + menu's submenu: `NewBrowserMenu`, `NewBrowserItems`): the project's
  identities ("n open"), then Private, then "New identity…" (`NewIdentityPopover`: a name field over the identities
  the project does not use yet; Enter takes the first row). A pick opens a browser of the user's own and shows it.

## The panel (`BrowserPanel`)

- While any overlay is open (core's `useOverlayOpen`, or a `useOverlayHold` such as the address bar's list), the panel
  swaps the native view for a still picture of the page, taken when the address field gets the focus so it is ready.
  The History view hides the view and draws over its area.
- The page tools (Comment, Screenshot, Record, DevTools) are icons named in their tooltips; their shortcuts and the
  palette reach the panel as a `browser-tool` `WorkspaceRequest` from App only, so a toggle fires once. Picking and
  recording show as a 2 px frame; the agent acting, a glowing one. Below 640 px the record button drops its count.
- Full screen (core's `workspace/full-screen.ts`): the button at the strip's end, the ⋯ menu, the Browser menu, the
  palette and ⌃⇧F / Shift+F11 (`full-screen` effect, through the hook's `onFullScreen`). The strip is then the window's
  top bar (44 px, dragged by its empty space, no tooltips); Esc leaves when `escapeLeavesFullScreen` agrees (in the page
  the page keeps Esc). `banner` is a row right under the toolbar.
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

## Settings

Settings → Browser (`browserSettingsPage`, page id `browser`; the old id `downloads` resolves to it): the app's
identities, each opening `IdentitySettings`, an identity's one editor (rename in place, its Description, its
Projects: a switch per project, `IdentityProjects`, hidden with no project; language, time zone, appearance,
bookmarks, Clear sign-ins, Clear history, Delete), and the Private browsers' bookmarks. Project settings → Browser
(`ProjectBrowserIdentities`): the identities given to the project, read only, each row opening its page, and "Manage
identities…". `NewIdentityForm` is the workspace menu's quick create (it gives the new identity to the project).
`ClearIdentityDialog` names every project a clear signs out.
