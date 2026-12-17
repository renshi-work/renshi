# App pages (items as tabs)

An app page is an item of an installed app (a ticket, a pull request) open in a tab beside a session's chat, for the
launch. `app-pages.ts` holds the open ones per session (tested); `tab.tsx` makes a pill of each (`app:page:<id>`).
Nothing of it is saved: to keep one, the user adds it as a view. The design: docs/architecture/app-pages-plan.md.

- `openAppPages(sessionId, requests, by)` is the one way in, for the user (a chat link, an app item's pill) and the
  agent (the `openPages` event). Several at once: a tab each, the first one shown.
- One tab per item: the same item is the same installation and the same `appPageIdentity` (the manifest's `pages`) of
  where a page is now. An item already open, in a tab that moved to it or in a view's pill, is shown instead.
- The page's id is its slot: where it is, what it says of itself (`pageTitle`, `pageMissing`) and its history are kept
  by `views/app-views.ts`, and go with `dropAppPage`. Home is the path it opened on.
- Its name (`appPageState`): the page's title; before that the words it was opened with, while it is on that item; the
  path's last parameter; the installation's name. A missing item's title is not its own, so it is left out.
- By the agent, the workspace stays hidden when the user hid it, and the browser's full screen stays: the pages join the
  pills.
- Add as view (`appPageAdded`): placed in this session, the view's pill takes the tab's place and opens on its saved
  page; placed elsewhere, the tab stays.
- A tab closes by its × or with its app; a deleted session's are forgotten.
- An item of an app not installed (any more) opens one too (`openAbsentAppPage`, `AbsentAppPage`): "‹App› is not
  installed", what the session keeps of it, Install (the usual dialog). It stays across uninstalls, and is the item's page
  once the app has one installation again (`pageInstallation`).
- `useShownAppPage` tells main which app page is on screen (`apps:pageShown`), so the agent knows what "this one" is;
  null for any other pill, a hidden workspace or a missing item.
- With it goes what the page says it shows (`ShownAppPage.screen`, from `screenFor`): a search, a selection or an item,
  so the agent hears "these".
