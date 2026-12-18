# Notifications

What installed apps report, on a full screen
(`Notifications`, the `notifications` screen kind, opened by the sidebar row under New session, the palette and a
banner's click). Apps only: a session that finished or needs the user never enters it (its banner and sound are core,
`SessionManager.notify`).

## Behaviour

- An app's `server.ts` exports `background` (`{ every: '1m', run }`, a minute at the fastest), `notificationKinds`,
  `notificationQuick`, `onNotification` (`read`, `delete`) and `notificationActions`, read by `main/background.ts`
  (`appBackground`, everything optional and checked: the agent writes it). Its check hands over the current list with
  `notifications.sync(list)` of `@renshi/server` (`send(one)` for one that no list holds).
- The center (`main/center.ts`) owns the rest: the list (`<userData>/notifications.json`), what is new / changed /
  gone, the checks, banners and sound. The list is the service's own (Linear: its latest 200, read ones too). At most
  200 kept per installation (the newest); one sent on its own leaves after 30 days, read or not. A check that brings
  the same list writes nothing and tells the screen nothing.
- Archive (`archive`): read (told as a read), then kept here as it was, 500 per installation, whatever the list says;
  newer activity re-keys it (`of`) beside a new live one. Unarchived (`kept`) ones stay too. Tabs: Inbox, All
  (marked), Archived (`NotificationFilter.archived`); E / Shift+E.
- Checks: started once per launch, not per window (on macOS they go on with the window closed); one at a time, 30 s at
  most; slower after 3 failures in a row (×2 each, 15 min at most), the app's own key check asked at the 1st and 3rd;
  stopped on a refused key until it changes; all again when the computer wakes.
- Banners: none for the first check after launch, nor for one over a day old or already read; at most 3 banners and
  one sound per check; no banner while Renshi is in front.
- Read / delete / actions apply at once, then in the service (5 at a time); what it refuses comes back and the screen
  offers Try again. An app that cannot delete in its service keeps the deletion here (`dismissed`) until something
  newer comes.
- Settings: `Settings.notifications` (`apps` = In the list / Banner / Sound per app and per kind, unset = listed and
  quiet (`APP_ALERTS`) or what the kind declares; `views` = saved filters; actions `notification.*`, `userOnly` for the
  agent), `soundOnFinish` / `soundOnApproval` / `notificationSound` beside `notifyOnFinish` / `notifyOnApproval` (core
  preferences, shown on this feature's page). The old `completionSound` stays in the file for older versions.
- Screen: no buttons on rows; a notification's options are its right-click menu (`NotificationMenuItems`, also the
  bar's ⋯), a saved view's too. Several are selected as in any list (⌘A, Shift or ⌘ with a click, Shift with the
  arrows, Home / End; `renderer/selection.ts`): the keys, the menu and the bar then act on them all, deleting asks
  first. Open a second with Renshi in front, one is read.
- The screen's body is `NotificationsPane` (list, open one, bar, menu, keys, delete dialog), shared with an app being
  built's tab; `Notifications` adds the title row, tabs, search, filters and trouble lines.
- Apps being built: a second center made with `preview:
  true` (`main/index.ts`), whose sources are the previews whose pane is up (each preview its own app, named by its
  holder id): lists in memory, no banner or sound from a check, a failed check is trouble at once with its `error`,
  `checking` in its state, `paused` while its tab is hidden. Everything is real, as on the screen; `showBanner` (Show
  as banner) is its own. `tryCheck` gives check_app its lines (the app's words fenced). Its Alerts are the preview's own (`AppPreviewState.alerts`).
- The right side is the app's own page in apps' `AppHost` with `onLeave` (one per installation, kept mounted;
  `useEmbedded()` is true in it: no `AppToolbar`, no window keys; a link elsewhere opens the app full window, "Back to
  Notifications"). Place and filter live in `renderer/list.ts`, kept while Renshi runs so "Back to Notifications" finds
  it as it was.
- Linear's: `resources/apps/vqa/linear/inbox.ts` (its notification types to rows, one per issue / update / document),
  `issue.ts`, `update.tsx` (`/updates/:id`); `?comment=` / `?activity=` on an issue outline what the notification is
  about. Jira's: `news.ts`.

## Seams

- `shared/`: the types, the alert rules (`effectiveAlerts`, `matchesFilter`…), `NotificationSettingsAction` (the
  `notification.*` members of core's `SettingsAction`) and the contract `notificationsContract`
  (`window.api.notifications`): `toOpen` gives the notification a banner opened the window on, once; `mark`, `delete`
  and `runAction` resolve with how many the service refused (the handlers send each id to the center that has it);
  `check` is "Try again"; `previewState`, `showBanner`; events `changed`, `previewChanged`, `previewOpened`. An item
  carried is a core `AppItemData` (`src/shared/core/app-items.ts`), so this feature never reads the apps' shared side.
- `main/createNotificationCenter(host)`: `NotificationCenterHost` gives the file, the settings and their changes, the
  wake-up, focus, the banner, the sound, `changed` (core emits the contract's event) and `open` (core shows the window
  and sends the `open-notification` command); `electronNotifications` (`main/electron.ts`) is the banner and the
  wake-up.
- The apps come only through `NotificationSourcesHost` (`host.sources`): the installations (with a `signature` that
  changes with the app's files and keys, and the refused key), their server.ts exports, whether their keys are set, and
  the app's key check. The apps implement it (`src/features/apps/main/notification-sources.ts`); this feature imports
  nothing of the apps.
- `center.serverNotifications(installationId)` is `notifications` of `@renshi/server`: the apps get it through
  their `setServerNotifications` (wired in `main/index.ts`: a preview's from the previews' center).
- `main/settings.ts`: the `notification.*` actions' rules, dispatched by core's `applySettingsAction`.
  `main/notificationsHandlers(center, toOpen)`: main's side of the contract.
- `renderer/`: `Notifications` (the screen; App routes the `notifications` screen kind to it, opened from the bell of
  the sidebar's views row), `NotificationsBarButton` (that bell: a dot while some are unread, the number in its name; a warning dot instead on a refused key),
  `openNotifications(selected?)`, Settings →
  Notifications through the settings registry. `useNotifications` is a `createStore` store (`state` on first use, then
  the `changed` events; an event heard first wins).
- The apps' parts on the screen (logos, the app's own page, Change key, a refused key's line, open in the app, start a
  session on items) come through `NotificationsAppsHost` (`renderer/apps.ts`), given once by core's main.tsx
  (`configureNotificationsApps(notificationsApps)` from features/apps): this feature imports nothing of the apps.
- Tests (Node): the center through a fake host (new / changed / gone, no banner on the first check, for one over a day
  old or read, 3 banners and one sound per check, none while focused, quiet apps, refusals put back, dismissed ones,
  the backoff, the refused-key stop, the 30 s timeout, the previews' center), the actions' rules, the selection, the list's
  filters, ages and names (`list.test.ts`).

## Still outside this folder

The sessions' own banners and sounds (`SessionManager.notify`, `src/main/shell/sound.ts`), the `open-notification` command and
the palette's "Notifications" entry.
