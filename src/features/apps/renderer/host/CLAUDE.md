# AppHost and Renshi's row

- `AppHost` = `AppFrame` (one per `appKey`): the page runs in its own frame (`frame/CLAUDE.md`), whose `page.tsx`
  runs the build in a memory router at the place's path, recreated on a new build at the page it was on; a page that
  throws, or "No page at …" for a path no route matches, shows `RouteError` there. Renshi's row stays outside the frame, shown with
  the page (`rendered`); `AppLocationContext` gives it the path and Back / Forward.
- History is a `ViewHistory` (`views/app-views.ts`) fed from `useLocation` / `useNavigationType` (a memory router cannot
  say if Back / Forward can go). A host with a `slot` (the view's id) keeps it
  there, and the next frame of the view starts its router on the same entries (objects keep their `key`,
  `initialIndex`), so a view shows where it was left while Renshi runs, Back / Forward included.
- The sidebar keeps its last views mounted in an `<Activity>` (`screens/AppViewScreen.tsx`): hiding runs the effects'
  cleanups, so nothing an effect tears down may be final. They stay in the order they were mounted (`mountOrder`): React
  moves a child that changes place, and a moved iframe loads again. A frame that loads again after it started (moved,
  reloaded) is connected and started again, on its build at the page it was on (`AppFrame`'s `reconnect`, from the
  first start on). The router is disposed when the next build's replaces it, `AppRuntime.start`
  hooks `useStored` up again (re-reading its values) and `useData` reads again.
- Deleting an `<Activity>` that is already hidden runs no cleanup (a view dropped from those kept): a hidden frame waits
  for its place to leave the document (`whenRemoved`), then is disposed, its port closed.
- `goTo` = a push on the live router (re-click, Home) or a fresh start. It remembers a page that sent on to another
  (`/` to `/issues`, `shows(path)`) so Home knows it is there: only a replace within 300 ms of a page opening counts.
- `MissingCover`: Renshi's words over the page's place while the page says its item is missing (`missing`): Try again (the
  row's Reload), and the browser when the host gives `webUrl`; the host hears `onMissing`. The place keeps its size but is
  `invisible` under it: no press, focus or overlay of the page gets through, even lifted.
- `AppBar` (Renshi's row, from the place's `AppHostBar`): leading (a full screen's sidebar toggle, then "Back to
  Marketplace" / "Back to Settings" when opened from there; Settings keeps its scroll per page for the return), logo,
  name (not in a session's tab, `named` off: its pill shows them), Back / Forward (also the mouse's, over the row, `side-buttons.ts`, or
  the page: `onStep`), Reload (remount +
  `runtime.refresh()`), Home (to the bar's `home`; off when there), the address as a read-only button that copies
  (dropped below 420 px), actions, ⋯. No background.
  `AppHostBar.hidden`: no row (an app's settings page inside Settings).
- Every app menu is `w-56` (shadcn's would take its trigger's width).
- `AppHostProps.result` (SDK 1.6, `AppResult`): a page in a chat, drawing the agent's words. `FrameResult` gives
  `useToolCall` its call (pushed on change), `chatWorking`, `chat.send` (one message a press in an
  installation's frame, else a draft; one every 3 s) and `chat.setContext`. No commands, none of Renshi's keys
  (`FramePlace.keysOff`); Escape focuses the section. What may act beyond the app's database needs the user's
  press (`chatPress`): server.ts (`call`), a tool not `readOnly`, a fetch but GET/HEAD. Reads run at once:
  `readOnly` tools, `db`, GET.
- The bar has two forms. Opened from Settings or the Marketplace (`from`): an "Add as view" button, and ⋯ holds App
  settings only. Elsewhere: a view's gear when its app has settings, and ⋯ = Use this page as homepage (in a view, while away), Create a new view from
  this page…, Rename / Remove from ‹place› (in a view), App settings (no Edit with agent).
- After a failed migration `AppUpdateNotice` ("The update failed…", Fix with the agent) shows over the last version
  that opened.
- Frames (`spare-frames.ts`): a spare per installed app with views is booted at idle and prepared: `apps.build` asked
  (compiling, migrating, server.ts's child), the frame connected and sent `prepare`,
  so it loads the kit, `app.js` and `app.css` before any click. Opening adopts it with `moveBefore` (no reload), started at once: the page renders in the same task. A spare made for another version is dropped. `frame-builds.ts`
  names each build the frame imports (`key@version`, `~n` for new code under the same version).
- `frame-place.ts` (`FramePlace`): the iframe on its place P (G1, `frame/geometry.ts`), lifted over the window while
  the page has overlays (clipped to them; whole window for a modal one), a press on Renshi relayed as an outside press,
  keys both ways (Renshi's when no Renshi overlay is open and focus is not in the page; the page's unprevented ones on the
  iframe, or a hidden field when typed in a field), focus asked of Renshi, `<html data-pointer>` shared. A page's popup
  holds `useOverlayHold`. In a Renshi scroller (`inScroller`, Settings' tab) P takes the page's height.
- `preview-look.ts`: `check_app`'s `width` and `theme`, for one picture (`withPreviewLook` in main). The page is laid out that wide and scaled into its place (`FramePlace.setWidth`,
  `sizedFrame`): its container queries see the width, `md:` / `lg:` still the window's, as in a real pane. The page paints
  its own background meanwhile (`FrameState.opaque`): Renshi's, behind it, is in the other theme.
- `user-acts.ts` (`UserActs`, fed by `FramePlace`): whether the user, not the page, acted in a frame. Renshi sees only
  traces: the frame took the focus (from the user, or asked by the page: `grantFocus`), the window's activation (5 s,
  a press on Renshi gives it too; Renshi's own presses and keys are timed). It gates a page's drag out, its keys to Renshi
  (the frame on screen the user focused), one `write` a press (`usePress`), its files (SDK 1.4; one still downloading: a `filePress` grant taken on the press), `startSession`'s `send`
  (`AppFrameHost`: an installed app's only; the words wait in the composer otherwise) and its lift: as the page says when the user's press (or a Renshi key relayed to it)
  opened its overlays, else never modal and beyond its box only a toast column's area.
- `drag-relay.ts`: a page's drag (`PageDragOut`) starts only on the user's press in that frame (`user-acts.ts`), lifts
  the frame (modal) for its length and fires its events on Renshi's element at each point, or relays it into another
  app's page; its item is the `AppObject` `AppFrameHost` made, set as the composer's `draggedAppObject`. Renshi's own
  drags (`relayRenshiDrags`) take the app iframes' pointer events away and go to the page under the pointer; a system
  drag (files) reaches a page natively.
- `frame-links.tsx`: the page's settings and preview link chips: their look, their opening.
- `frame-host.ts` (`AppFrameHost`): the parent's end of the port. It parses every op with `parseFrameOp` and runs it as
  its own `AppSource`, never one the page names; it relays `useStored` and `useViewState` to the app's other frames and
  keeps a page's session items to its own app's. `query-share.ts`: one keyed question at a time per app across its
  frames, the answers kept for the next page.
- `refreshApp(installationId)` (`frame-host.ts`): the kept answers go stale, the installation's frames get
  `refresh`. Run on `connectorUsed` with `wrote`, at most every 300 ms (an agent's calls in a row).
- `frame-session.ts`: the session a page of an app with `"session": true` reads (`useSession()`), as core's `SessionView`
  tells it (`noteAppSession`: place, branch, the Changes poll's git status moving `changed`). None in a draft. Its `openVariables` / `openEnvironments` (`frame-links.tsx`, from a press)
  open today's `VariablesDialog` on an environment of the session's project, and its environments in Settings.
- A page's server.ts calls carry the frame's id and the session of its tab (`AppPageCall`): main ends them when the frame
  goes (`pageClosed`).
