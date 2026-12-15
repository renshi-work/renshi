# Views

A view (`AppView`: name, `place` `sidebar` | `sessions` + `project` (unset = every session), `path`) is a page of an
installation placed somewhere. It IS its path (pathname + search), so the path carries everything the page needs.
Actions `app.view.save` / `app.view.remove` / `app.view.order` (main's `settings.ts`).

- Every view runs in `AppViewHost`: `AppHost` with the view's slot and path, title = its name, Home = its saved page,
  the page it opens on. With several installations of an app the installation's name follows the view's, quietly
  (`installationLabel`).
- Sidebar (`placedViews`): logos in the sidebar's views row after the bell (`AppViewBarButton`, the name in a tooltip under it;
  while the count the page sets (`setCount`, `useViewCount`) is above 0, a dot on the logo (`IconDot`) and the number
  in the button's name), in the user's order (`Settings.viewOrder`: view ids
  of every place, others after by installation); every one shows, the row wraps onto more lines, no menu. They drag
  among each other in the row (core's `SidebarViewsRow`, `movedViewOrder`, `APP_VIEW_DRAG_TYPE`), or ⌥← / ⌥→ with an
  `aria-live` "‹name›, 2 of 3"; a lone view does not drag. Rename on a logo opens the name field under it. It opens screen
  `app-view`, whose row is the window's title bar. A view saved with the old place `inbox` goes last in the sidebar.
- Sessions: a workspace view per placed view (`appViewTabs`), listed in the launcher and the + menu after the fixed
  tabs; once opened, a pill with the app's logo and the view's name (`AppViewPill.tsx`), renamed in place.
- A slot is a view's id or an app page's (`pages/CLAUDE.md`): `app-views.ts` keeps, per slot, its history
  (`viewHistory`, `viewPath`), its title and whether its item is missing; `onPageSaid` hears the last two, `forgetView`
  drops them all.
- Add view (`AddViewDialog`, scoped to the app's pane through `AppPaneContext`; open state per slot): Name (the page's
  title, else the installation's name, selected), Show in = Sidebar / Sessions (+ All sessions or a project's: the
  session's preselected, else the last place used). Places already showing this path are ticked and disabled. Nothing
  is saved before Add view (`onAdded` then hears the new view: an item's tab becomes it); then the new row lights for a moment (`markJustAdded`), or a toast says "Added to
  ‹place›".
- Renaming is always in place (`ViewNameInput`: ↵ / blur keep, Esc drops; double-click or F2 on a tab). A view's own
  menu (`AppViewPlaceMenuItems`): Rename, Remove from ‹place›, App settings.
